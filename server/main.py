"""Local API for the poster editor. Photos stay on this machine."""
import hmac
import json
import os
import re
import secrets
import shutil
import threading
from collections import OrderedDict
from pathlib import Path

import cv2
import numpy as np
from fastapi import FastAPI, File, Form, HTTPException, Request, UploadFile
from fastapi.responses import FileResponse, HTMLResponse, RedirectResponse, Response
from fastapi.staticfiles import StaticFiles
from PIL import Image
from pydantic import BaseModel

import advice
import brain
import segment
import vision

ROOT = Path(__file__).resolve().parent.parent
DATA, DIST = ROOT / 'data', ROOT / 'web' / 'dist'
WALLS = ROOT / 'web' / 'public' / 'walls'
MAX_BYTES, MAX_SIDE, KEEP = 20_000_000, 2400, 4
app = FastAPI(title='Poster editor')
jobs: 'OrderedDict[str, dict]' = OrderedDict()
lock = threading.Lock()


def job(jid):
    with lock:
        if jid not in jobs:
            raise HTTPException(404, 'This photo is no longer open. Please upload it again.')
        jobs.move_to_end(jid)
        return jobs[jid]


def save(j, name, img, q=93):
    cv2.imencode(Path(name).suffix, img, [cv2.IMWRITE_JPEG_QUALITY, q] if name.endswith('.jpg') else [])[1].tofile(str(j['dir'] / name))
    j['rev'] = j.get('rev', 0) + 1
    return f"/api/{j['id']}/file/{name}?v={j['rev']}"


@app.post('/api/photo')
def photo(file: UploadFile = File(...), hint: str = Form('')):
    raw = file.file.read(MAX_BYTES + 1)
    if len(raw) > MAX_BYTES:
        raise HTTPException(413, 'That photo is over 20 MB. Try a smaller one.')
    img = cv2.imdecode(np.frombuffer(raw, np.uint8), cv2.IMREAD_COLOR)
    if img is None:
        raise HTTPException(415, 'That file could not be read as a photo. Use a JPG, PNG or WebP.')
    if min(img.shape[:2]) < 120:
        raise HTTPException(422, 'That photo is too small to work with.')
    k = min(1, MAX_SIDE / max(img.shape[:2]))
    if k < 1:
        img = cv2.resize(img, None, fx=k, fy=k, interpolation=cv2.INTER_AREA)
    jid = secrets.token_hex(8)
    j = dict(id=jid, dir=DATA / jid, img=img)
    j['dir'].mkdir(parents=True)
    url = save(j, 'photo.jpg', img)
    q = None
    if hint:  # the live camera already outlined the poster, so skip the slow search
        try:
            q = np.float32(json.loads(hint)) * k
        except (ValueError, TypeError):
            q = None
        if q is not None and (q.shape != (4, 2) or not np.isfinite(q).all() or not cv2.isContourConvex(np.int32(q)) or cv2.contourArea(q) < 900):
            q = None
    guesses = [q.round(1).tolist()] if q is not None else [g.round(1).tolist() for g in vision.find(img)]
    with lock:
        jobs[jid] = j
        while len(jobs) > KEEP:
            _, old = jobs.popitem(last=False)
            shutil.rmtree(old['dir'], ignore_errors=True)
    return dict(id=jid, url=url, w=img.shape[1], h=img.shape[0], guesses=guesses)


class Quad(BaseModel):
    quad: list[list[float]]


def text_json(j, t):
    c = vision.cutout(j['flat'], t['area'], t['mask'])
    x, y, w, h = t['area']
    bx, by, bw, bh = t['box']
    return dict(id=t['id'], text=t['text'], conf=t['conf'], box=t['box'], area=t['area'], ink=t['ink'],
                cut=save(j, f"{t['id']}.png", c), mask=save(j, f"{t['id']}m.png", t['mask'][by - y:by - y + bh, bx - x:bx - x + bw]))


@app.post('/api/{jid}/open')
def open_poster(jid: str, body: Quad):
    j = job(jid)
    q = np.float32(body.quad)
    if q.shape != (4, 2) or not np.isfinite(q).all() or not cv2.isContourConvex(np.int32(q)) or cv2.contourArea(q) < 900:
        raise HTTPException(422, 'Those corners do not form a poster shape. Drag them to the four corners.')
    flat, M = vision.flatten(j['img'], q)
    texts, shapes, no_text, clean = vision.split(flat)
    j.update(flat=flat, M=M, quad=q, texts=texts, shapes=shapes, no_text=no_text, clean=clean)
    j['backing'] = None
    return dict(w=flat.shape[1], h=flat.shape[0], quad=q.tolist(), flat=save(j, 'flat.jpg', flat), base=save(j, 'base.jpg', clean),
                light=save(j, 'light.png', np.clip(vision.light_map(clean)[..., 0] * 255 / 1.2, 0, 255).astype(np.uint8)),
                wall=save(j, 'wall.jpg', vision.wall(j['img'], q), 88), texts=[text_json(j, t) for t in texts],
                shapes=[dict(id=g['id'], area=g['area'], cut=save(j, f"{g['id']}.png", vision.cutout(flat, g['area'], g['mask']))) for g in shapes])


class Box(BaseModel):
    box: list[float]


@app.post('/api/{jid}/mark')
def mark(jid: str, body: Box):
    """The user boxed text the reader missed."""
    j = job(jid)
    if 'flat' not in j or len(body.box) != 4:
        raise HTTPException(422, 'Open the poster first.')
    H, W = j['flat'].shape[:2]
    x, y, w, h = [int(v) for v in body.box]
    x, y = max(0, min(x, W - 12)), max(0, min(y, H - 12))
    w, h = min(w, W - x), min(h, H - y)
    if w < 12 or h < 12:
        raise HTTPException(422, 'Draw a larger box around the text.')
    got = vision.read(j['flat'][y:y + h, x:x + w].copy(), (1.0,))
    before = j['clean'].copy(), j['no_text'].copy()
    t = vision.text_layer(j['flat'], j['clean'], [x, y, w, h], [], pad=0)
    x0, y0, w0, h0 = t['area']
    j['no_text'][y0:y0 + h0, x0:x0 + w0] = vision.heal(j['no_text'][y0:y0 + h0, x0:x0 + w0], t['hole'], t['other'])
    best = max(got, key=lambda g: g['conf'], default=None)
    t.update(id=f"t{j['rev']}", text=best['text'] if best else '', conf=round(best['conf'], 3) if best else 0)
    x, y, w, h = t['area']
    t['before'] = [p[y:y + h, x:x + w].copy() for p in before]
    # Pieces of this text may have been taken for shapes: they now belong to the text.
    def inside(g):
        a, b = g['area'], t['area']
        ov = max(0, min(a[0] + a[2], b[0] + b[2]) - max(a[0], b[0])) * max(0, min(a[1] + a[3], b[1] + b[3]) - max(a[1], b[1]))
        return ov > .6 * a[2] * a[3]
    t['took'] = [g for g in j['shapes'] if inside(g)]
    j['shapes'] = [g for g in j['shapes'] if not inside(g)]
    j['texts'].append(t)
    return dict(item=text_json(j, t), took=[g['id'] for g in t['took']], base=save(j, 'base.jpg', j['clean']))


@app.post('/api/preview')
def preview(file: UploadFile = File(...)):
    """One camera frame in, the poster's outline out. Nothing is stored."""
    img = cv2.imdecode(np.frombuffer(file.file.read(2_000_000), np.uint8), cv2.IMREAD_COLOR)
    if img is None:
        raise HTTPException(415, 'That frame could not be read.')
    q, score = vision.quick(img)
    return dict(quad=None if q is None or score < .62 else q.round(1).tolist(), score=round(score, 3), w=img.shape[1], h=img.shape[0])


@app.post('/api/cutout')
def cutout(file: UploadFile = File(...)):
    """Remove the background from a picture with the segmentation network."""
    img = cv2.imdecode(np.frombuffer(file.file.read(MAX_BYTES), np.uint8), cv2.IMREAD_COLOR)
    if img is None:
        raise HTTPException(415, 'That file could not be read as a picture. Use a JPG, PNG or WebP.')
    k = min(1, 1200 / max(img.shape[:2]))
    img = cv2.resize(img, None, fx=k, fy=k, interpolation=cv2.INTER_AREA) if k < 1 else img
    a = segment.matte(img)
    ys, xs = np.where(a > .5)
    if len(xs) < .004 * a.size:
        raise HTTPException(422, 'No clear subject was found in that picture.')
    x0, y0, x1, y1 = max(0, xs.min() - 4), max(0, ys.min() - 4), xs.max() + 5, ys.max() + 5
    out = np.dstack([img, (a * 255).astype(np.uint8)])[y0:y1, x0:x1]
    return Response(cv2.imencode('.png', out)[1].tobytes(), media_type='image/png')


@app.post('/api/{jid}/subject')
def subject(jid: str):
    """Segment the main picture on the poster and lift it off as its own layer."""
    j = job(jid)
    if 'flat' not in j:
        raise HTTPException(422, 'Open the poster first.')
    a = segment.matte(j['no_text'])
    m = cv2.morphologyEx((a > .5).astype(np.uint8) * 255, cv2.MORPH_OPEN, np.ones((7, 7)))
    n, lab, st, _ = cv2.connectedComponentsWithStats(m)
    keep = [i for i in range(1, n) if st[i, 4] > .004 * m.size]
    m = np.isin(lab, keep).astype(np.uint8) * 255
    share = (m > 0).mean()
    if share < .004:
        raise HTTPException(422, 'The network found no picture to lift on this poster.')
    if share > .8:
        raise HTTPException(422, 'The network sees the whole poster as one picture, so there is nothing to separate.')
    x, y, w, h = cv2.boundingRect(m)
    before = j['clean'].copy()
    g = dict(id=f"s{j['rev']}", area=[x, y, w, h], mask=m[y:y + h, x:x + w])
    g['hole'] = cv2.dilate(g['mask'], np.ones((15, 15))) > 0

    def inside(o):
        ox, oy, ow, oh = o['area']
        return (m[oy:oy + oh, ox:ox + ow][o['mask'] > 0] > 0).mean() > .6 if (o['mask'] > 0).any() else False
    g['took'] = [o for o in j['shapes'] if inside(o)]
    j['shapes'] = [o for o in j['shapes'] if all(o is not t for t in g['took'])]
    hole = np.zeros(m.shape, bool)
    hole[y:y + h, x:x + w] = g['hole']
    j['clean'] = vision.heal(j['clean'], hole)
    g['before'] = before
    j['shapes'].append(g)
    return dict(item=dict(id=g['id'], area=g['area'], cut=save(j, f"{g['id']}.png", vision.cutout(j['flat'], g['area'], g['mask']))), took=[o['id'] for o in g['took']], base=save(j, 'base.jpg', j['clean']), share=round(float(share), 3))


class AdviceAsk(BaseModel):
    items: list[dict]
    feet: float = 3


@app.post('/api/{jid}/advice')
def get_advice(jid: str, body: AdviceAsk):
    j = job(jid)
    if 'flat' not in j:
        raise HTTPException(422, 'Open the poster first.')
    items = []
    for i in body.items[:40]:
        box = [float(v) for v in i.get('box', [])][:4]
        if len(box) == 4 and all(np.isfinite(box)) and box[2] > 1 and box[3] > 1:
            items.append(dict(id=str(i.get('id'))[:24], text=str(i.get('text', ''))[:120], box=box, color=str(i.get('color', '#000000'))[:7], stroke=str(i.get('stroke') or '')[:7] or None, font=str(i.get('font') or '')[:40]))
    base = j['no_text']
    if j.get('backing') is not None:
        base = j['backing']
    return dict(advice=advice.advise(base, items, min(max(body.feet, .5), 60)))


@app.post('/api/{jid}/backing')
def set_backing(jid: str, file: UploadFile | None = File(None)):
    """Remember the poster's new background (or none), so advice judges what is really there."""
    j = job(jid)
    if 'flat' not in j:
        raise HTTPException(422, 'Open the poster first.')
    if file is None:
        j['backing'] = None
        return dict(ok=True)
    img = cv2.imdecode(np.frombuffer(file.file.read(MAX_BYTES), np.uint8), cv2.IMREAD_COLOR)
    if img is None or img.shape[:2] != j['flat'].shape[:2]:
        raise HTTPException(422, 'That background did not match the poster.')
    j['backing'] = img
    return dict(ok=True)


class Item(BaseModel):
    id: str


@app.post('/api/{jid}/unmark')
def unmark(jid: str, body: Item):
    """Undo a mark: put the background back as it was."""
    j = job(jid)
    g = next((g for g in j.get('shapes', []) if g['id'] == body.id and 'before' in g), None)
    if g:
        j['clean'] = g['before']
        j['shapes'] = [o for o in j['shapes'] if o is not g] + g['took']
        return dict(base=save(j, 'base.jpg', j['clean']))
    t = next((t for t in j.get('texts', []) if t['id'] == body.id and 'before' in t), None)
    if not t:
        raise HTTPException(404, 'That text is no longer on the poster.')
    x, y, w, h = t['area']
    j['clean'][y:y + h, x:x + w], j['no_text'][y:y + h, x:x + w] = t['before']
    j['texts'] = [k for k in j['texts'] if k is not t]
    j['shapes'] += t['took']
    return dict(base=save(j, 'base.jpg', j['clean']))


@app.post('/api/{jid}/compose')
def compose(jid: str, gone: str = Form(...), type: UploadFile = File(...), backing: UploadFile | None = File(None)):
    j = job(jid)
    if 'flat' not in j:
        raise HTTPException(422, 'Open the poster first.')
    layer = cv2.imdecode(np.frombuffer(type.file.read(MAX_BYTES), np.uint8), cv2.IMREAD_UNCHANGED)
    if layer is None or layer.shape[2:] != (4,) or layer.shape[:2] != j['flat'].shape[:2]:
        raise HTTPException(422, 'The new text layer did not match the poster.')
    ids = {str(i) for i in json.loads(gone)}
    back = None
    if backing is not None:
        back = cv2.imdecode(np.frombuffer(backing.file.read(MAX_BYTES), np.uint8), cv2.IMREAD_COLOR)
        if back is None or back.shape[:2] != j['flat'].shape[:2]:
            raise HTTPException(422, 'The new background did not match the poster.')
    after, flat = vision.compose(j['img'], j['flat'], j['M'], j['texts'], j['shapes'], j['no_text'], j['clean'], ids, layer, light=j.get('light'), backing=back)
    Image.fromarray(flat[..., ::-1]).save(j['dir'] / 'poster.pdf', resolution=150)
    return dict(after=save(j, 'after.jpg', after, 95), flat=save(j, 'poster.png', flat), pdf=f"/api/{j['id']}/file/poster.pdf?v={j['rev']}")


class Order(BaseModel):
    text: str
    lines: list[dict[str, str]] = []


@app.get('/api/brain')
def brain_state():
    return dict(claude=brain.available())


def order_text(o):
    t = o.text.strip()
    if not 2 <= len(t) <= 600:
        raise HTTPException(422, 'Write one or two lines, up to 600 characters.')
    if not brain.available():
        raise HTTPException(503, 'No Claude key is connected.')
    return t


@app.post('/api/brief')
def brief(o: Order):
    t = order_text(o)
    try:
        return brain.brief(t)
    except brain.Unavailable as e:
        raise HTTPException(503, str(e))


@app.post('/api/change')
def change(o: Order):
    t = order_text(o)
    lines = [dict(id=str(x.get('id', ''))[:20], text=str(x.get('text', ''))[:120]) for x in o.lines[:40]]
    try:
        return brain.change(t, lines)
    except brain.Unavailable as e:
        raise HTTPException(503, str(e))


def over(a, b):
    k = b[..., 3:] / 255.
    return a * (1 - k) + b[..., :3] * k


@app.post('/api/design')
def design(wall: str = Form(...), spec: str = Form(...), base: UploadFile = File(...), shapes: UploadFile = File(...), texts: UploadFile = File(...)):
    """Open a new design as layers hanging on one of the walls, lit by that wall's own light."""
    meta = json.loads((WALLS / 'walls.json').read_text())
    if wall not in meta:
        raise HTTPException(422, 'That wall does not exist.')
    items = json.loads(spec)
    im = [cv2.imdecode(np.frombuffer(f.file.read(MAX_BYTES), np.uint8), cv2.IMREAD_UNCHANGED) for f in (base, shapes, texts)]
    if any(i is None or i.shape[2:] != (4,) or i.shape != im[0].shape or max(i.shape) > 2000 for i in im) or len(items) > 60:
        raise HTTPException(422, 'The design could not be opened.')
    H, W = im[0].shape[:2]
    light = cv2.resize(cv2.imread(str(WALLS / f'{wall}-light.png'), 0), (W, H)).astype(np.float32)[..., None] / 255 * 1.6

    def lit(a, k=light):
        return np.clip((a * .9 + 14) * k, 0, 255).astype(np.uint8)
    paper = im[0][..., :3].astype(np.float32)
    mid = over(paper, im[1])
    flat, no_text, clean = lit(over(mid, im[2])), lit(mid), lit(paper)
    out = dict(texts=[], shapes=[])
    for it in items:
        src = im[2] if it['kind'] == 'text' else im[1]
        x, y, w, h = [int(round(v)) for v in it['area']]
        x, y = max(0, min(x, W - 2)), max(0, min(y, H - 2))
        w, h = max(1, min(w, W - x)), max(1, min(h, H - y))
        m = (src[y:y + h, x:x + w, 3] > 90).astype(np.uint8) * 255
        o = dict(id=str(it['id'])[:12], area=[x, y, w, h], mask=m, hole=cv2.dilate(m, np.ones((7, 7))) > 0, other=None)
        if it['kind'] == 'text':
            o.update(box=[float(v) for v in it['box']], text=str(it['text'])[:120], conf=1.0, ink=str(it['color'])[:9])
        out['texts' if it['kind'] == 'text' else 'shapes'].append(o)
    img = cv2.imread(str(WALLS / f'{wall}.jpg'))
    q = np.float32(meta[wall]['quad'])
    M = cv2.getPerspectiveTransform(q, np.float32([[0, 0], [W, 0], [W, H], [0, H]]))
    jid = secrets.token_hex(8)
    j = dict(id=jid, dir=DATA / jid, flat=flat, M=M, quad=q, no_text=no_text, clean=clean, light=light, **out)
    j['dir'].mkdir(parents=True)
    j['img'] = vision.compose(img, flat, M, [], [], no_text, clean, set(), np.zeros((H, W, 4), np.uint8), whole=True)[0]
    with lock:
        jobs[jid] = j
        while len(jobs) > KEEP:
            _, old = jobs.popitem(last=False)
            shutil.rmtree(old['dir'], ignore_errors=True)

    def cut(t, src):
        x, y, w, h = t['area']
        c = src[y:y + h, x:x + w].copy()
        c[..., :3] = lit(c[..., :3].astype(np.float32), light[y:y + h, x:x + w])
        return save(j, f"{t['id']}.png", c)
    photo = dict(id=jid, url=save(j, 'photo.jpg', j['img']), w=img.shape[1], h=img.shape[0], guesses=[q.tolist()])
    j['backing'] = None
    poster = dict(w=W, h=H, quad=q.tolist(), light=save(j, 'light.png', np.clip(light[..., 0] * 255 / 1.2, 0, 255).astype(np.uint8)), flat=save(j, 'flat.jpg', flat), base=save(j, 'base.jpg', clean), wall=save(j, 'wall.jpg', img, 88),
                  texts=[dict(id=t['id'], text=t['text'], conf=1, box=t['box'], area=t['area'], ink=t['ink'], cut=cut(t, im[2]), mask='') for t in j['texts']],
                  shapes=[dict(id=g['id'], area=g['area'], cut=cut(g, im[1])) for g in j['shapes']])
    return dict(photo=photo, poster=poster)


@app.get('/api/{jid}/file/{name}')
def get_file(jid: str, name: str):
    if not re.fullmatch(r'[0-9a-f]{16}', jid) or not re.fullmatch(r'[a-z0-9]+\.(jpg|png|pdf)', name):
        raise HTTPException(404)
    p = DATA / jid / name
    if not p.is_file():
        raise HTTPException(404)
    return FileResponse(p)


KEY = os.environ.get('PEEL_KEY', '')


@app.middleware('http')
async def gate(request: Request, call_next):
    """When opened to other devices (run-phone.ps1), every request needs the one-time key from this computer's screen."""
    if not KEY:
        return await call_next(request)
    given = request.query_params.get('key', '')
    if given and hmac.compare_digest(given.encode(), KEY.encode()):
        r = RedirectResponse(request.url.path or '/', status_code=303)
        r.set_cookie('peel', KEY, httponly=True, secure=True, samesite='strict', max_age=86400)
        return r
    if hmac.compare_digest(request.cookies.get('peel', '').encode(), KEY.encode()):
        return await call_next(request)
    return HTMLResponse('<meta name=viewport content="width=device-width"><p style="font:18px sans-serif;margin:40px">Open the full link shown on the computer, including the key.</p>', status_code=401)


shutil.rmtree(DATA, ignore_errors=True)
DATA.mkdir(parents=True, exist_ok=True)
threading.Thread(target=vision.engine, daemon=True).start()
if DIST.is_dir():
    app.mount('/', StaticFiles(directory=DIST, html=True))
