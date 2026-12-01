"""Computer vision for the poster editor: find, straighten, read, split into layers, and put back. CPU only."""
import threading

import cv2
import numpy as np

import texture
from rapidocr import LangDet, LangRec, ModelType, OCRVersion, RapidOCR

_lock, _engine = threading.Lock(), None


def engine():
    global _engine
    if _engine is None:
        v, m = OCRVersion.PPOCRV6, ModelType.SMALL
        _engine = RapidOCR(params={'Det.ocr_version': v, 'Det.model_type': m, 'Det.lang_type': LangDet.CH,
                                   'Rec.ocr_version': v, 'Rec.model_type': m, 'Rec.lang_type': LangRec.CH, 'Global.log_level': 'error'})
    return _engine


def _rect(b):
    x, y, w, h = cv2.boundingRect(np.int32(b))
    return [x, y, w, h]


def _overlap(a, b):
    w = min(a[0] + a[2], b[0] + b[2]) - max(a[0], b[0])
    h = min(a[1] + a[3], b[1] + b[3]) - max(a[1], b[1])
    return w * h / min(a[2] * a[3], b[2] * b[3]) if w > 0 and h > 0 else 0.0


def read(img, scales=(1.0, 0.4), unmerge=True):
    """OCR at two scales: full size for small print, reduced for headlines too big for the detector."""
    found = []
    with _lock:
        for s in scales:
            r = engine()(img if s == 1 else cv2.resize(img, None, fx=s, fy=s, interpolation=cv2.INTER_AREA))
            for b, t, c in zip(r.boxes if r.boxes is not None else [], r.txts or [], r.scores or []):
                q = np.float32(b) / s
                found.append(dict(quad=q, rect=_rect(q), text=t, conf=float(c)))
    # Two separate lines sometimes get boxed as one. Drop such a box when better lines sit inside it.
    def merged(f):
        inner = [g for g in found if g is not f and g['rect'][2] * g['rect'][3] < .6 * f['rect'][2] * f['rect'][3]
                 and g['conf'] > max(.8, f['conf']) and _overlap(f['rect'], g['rect']) > .7]
        return f['conf'] < .9 and len({g['text'] for g in inner}) >= 2
    found = [f for f in found if f['conf'] > .5 and not (unmerge and merged(f))]
    # A line seen at both scales is kept once; a confident full reading beats a fragment of it.
    keep = []
    for f in sorted(found, key=lambda f: -f['conf'] * np.sqrt(f['rect'][2] * f['rect'][3])):
        if f['rect'][2] >= 4 and f['rect'][3] >= 4 and all(_overlap(f['rect'], k['rect']) < 0.35 for k in keep):
            keep.append(f)
    return keep


# ---------- find the poster ----------

def order(q):
    q = np.asarray(q, np.float32)
    c = q.mean(0)
    q = q[np.argsort(np.arctan2(q[:, 1] - c[1], q[:, 0] - c[0]))]
    return np.roll(q, -int(np.argmin(q.sum(1))), axis=0)


def _fit_quad(cnt):
    hull = cv2.convexHull(cnt)
    lo, hi, rough = 0.005, 0.3, None
    for _ in range(40):
        m = (lo + hi) / 2
        ap = cv2.approxPolyDP(hull, m * cv2.arcLength(hull, True), True)
        if len(ap) == 4:
            rough = ap[:, 0]
            break
        lo, hi = (m, hi) if len(ap) > 4 else (lo, m)
    q = order(cv2.boxPoints(cv2.minAreaRect(hull)) if rough is None else rough)
    pts = cnt[:, 0].astype(np.float32)
    for _ in range(4):
        lines = []
        for i in range(4):
            a, b = q[i], q[(i + 1) % 4]
            d = b - a
            L = max(np.linalg.norm(d), 1e-3)
            n = np.array([-d[1], d[0]]) / L
            t, dist = ((pts - a) @ d) / L ** 2, np.abs((pts - a) @ n)
            s = pts[(t > .06) & (t < .94) & (dist < L * .06)]
            if len(s) < 8:
                s = np.stack([a, b])
            vx, vy, x, y = cv2.fitLine(s.reshape(-1, 1, 2), cv2.DIST_HUBER, 0, .01, .01).ravel()
            lines.append(np.cross([x, y, 1], [x + vx, y + vy, 1]))
        new = []
        for i in range(4):
            p = np.cross(lines[i - 1], lines[i])
            new.append(p[:2] / p[2] if abs(p[2]) > 1e-9 else q[i])
        q = np.array(new, np.float32)
    return order(q)


def _groups(quads, k):
    """Cluster text lines whose gap is under k text-heights, so neighbouring signs stay apart."""
    r = [_rect(b) for b in quads]
    hs = [min(np.linalg.norm(b[0] - b[3]), np.linalg.norm(b[0] - b[1])) for b in quads]
    par = list(range(len(r)))

    def root(i):
        while par[i] != i:
            i = par[i]
        return i
    for i in range(len(r)):
        for j in range(i):
            x = max(r[i][0], r[j][0]) - min(r[i][0] + r[i][2], r[j][0] + r[j][2])
            y = max(r[i][1], r[j][1]) - min(r[i][1] + r[i][3], r[j][1] + r[j][3])
            if np.hypot(max(x, 0), max(y, 0)) < k * max(hs[i], hs[j]):
                par[root(i)] = root(j)
    out = {}
    for i in range(len(r)):
        out.setdefault(root(i), []).append(i)
    return list(out.values())


def _segment(sm, pts):
    hull = cv2.convexHull(pts)[:, 0]
    c = hull.mean(0)

    def grow(k):
        return cv2.convexHull((c + (hull - c) * k).astype(np.int32))
    m = np.full(sm.shape[:2], cv2.GC_BGD, np.uint8)
    cv2.fillConvexPoly(m, grow(1.9), cv2.GC_PR_BGD)
    cv2.fillConvexPoly(m, grow(1.25), cv2.GC_PR_FGD)
    cv2.fillConvexPoly(m, grow(.96), cv2.GC_FGD)
    if not np.isin(m, (0, 2)).any() or not np.isin(m, (1, 3)).any():
        return None
    try:
        cv2.grabCut(sm, m, None, np.zeros((1, 65)), np.zeros((1, 65)), 4, cv2.GC_INIT_WITH_MASK)
    except cv2.error:
        return None
    f, k = np.isin(m, (1, 3)).astype(np.uint8) * 255, np.ones((7, 7), np.uint8)
    f = cv2.morphologyEx(cv2.morphologyEx(f, cv2.MORPH_CLOSE, k), cv2.MORPH_OPEN, k)
    cs, _ = cv2.findContours(f, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)
    return max(cs, key=cv2.contourArea) if cs else None


def _edge_quads(sm):
    """Four-sided outlines suggested by edges alone, from several colour channels and thresholds."""
    H, W = sm.shape[:2]
    lab, hsv = cv2.cvtColor(sm, cv2.COLOR_BGR2LAB), cv2.cvtColor(sm, cv2.COLOR_BGR2HSV)
    for ch in (lab[..., 0], lab[..., 1], lab[..., 2], hsv[..., 1]):
        ch = cv2.bilateralFilter(cv2.normalize(ch, None, 0, 255, cv2.NORM_MINMAX), 7, 40, 7)
        maps = [cv2.dilate(cv2.Canny(ch, t, t * 2.5), np.ones((3, 3))) for t in (15, 35, 70)]
        maps += [cv2.threshold(ch, 0, 255, cv2.THRESH_BINARY + cv2.THRESH_OTSU)[1]]
        maps += [cv2.threshold(ch, t, 255, cv2.THRESH_BINARY)[1] for t in (60, 100, 140, 180, 215)]
        for m in maps + [255 - m for m in maps]:
            for c in cv2.findContours(m, cv2.RETR_LIST, cv2.CHAIN_APPROX_NONE)[0]:
                if cv2.contourArea(c) > .012 * W * H and len(c) > 60:
                    h = cv2.convexHull(c)
                    if cv2.contourArea(c) / cv2.contourArea(h) > .72 and len(cv2.approxPolyDP(h, .03 * cv2.arcLength(h, True), True)) in (4, 5):
                        yield _fit_quad(c)


def _line_quads(sm, centre, mag, most=9):
    """Outlines made from long straight lines above, below, left and right of the text."""
    H, W = mag.shape
    cx, cy = centre
    e = ((mag > .16) & (cv2.dilate(mag, np.ones((3, 3))) <= mag * 1.35)).astype(np.uint8) * 255
    ls = cv2.HoughLines(e, 1, np.pi / 240, 42)
    if ls is None:
        return
    sides = {k: [] for k in 'tblr'}
    for rho, th in ls[:1500, 0]:
        a, b = np.cos(th), np.sin(th)
        flat = abs(b) > abs(a)
        at = (rho - a * cx) / b if flat else (rho - b * cy) / a  # where the line crosses the text centre's axis
        off = at - (cy if flat else cx)
        if abs(off) < 10 or not -5 < at < (H if flat else W) + 5:
            continue
        k = ('t' if off < 0 else 'b') if flat else ('l' if off < 0 else 'r')
        ang = np.arctan2(-a, b) if flat else np.arctan2(b, a)
        if len(sides[k]) < most and all(abs(at - p) > 7 or abs(ang - g) > .12 for p, g, _ in sides[k]):
            sides[k].append((at, ang, np.array([a, b, -rho])))
    def meet(p, q):
        c = np.cross(p, q)
        return c[:2] / c[2] if abs(c[2]) > 1e-6 else np.array([1e6, 1e6])
    for t in sides['t']:
        for r in sides['r']:
            tr = meet(t[2], r[2])
            for b in sides['b']:
                br = meet(b[2], r[2])
                if br[1] - tr[1] < 20:
                    continue
                for le in sides['l']:
                    yield np.array([meet(t[2], le[2]), tr, br, meet(b[2], le[2])], np.float32)


def _support(q, lab, memo=None):
    """How poster-like the four sides are: a steady colour step across the line, all the way along it."""
    H, W = lab.shape[:2]
    s = []
    for i in range(4):
        a, b = q[i], q[(i + 1) % 4]
        key = (round(float(a[0])), round(float(a[1])), round(float(b[0])), round(float(b[1])))
        if memo is not None and key in memo:  # outlines share sides, so most are already measured
            s.append(memo[key])
            continue
        d = b - a
        L = float(np.linalg.norm(d))
        n = np.array([d[1], -d[0]]) / max(L, 1e-3)  # points outwards for a clockwise outline
        t = np.linspace(.03, .97, max(16, int(L / 4)))[:, None]
        base = a + t * d
        def at(o):
            pt = np.round(base + n * o).astype(int)
            return lab[np.clip(pt[:, 1], 0, H - 1), np.clip(pt[:, 0], 0, W - 1)]
        near = np.linalg.norm(at(2.5) - at(-2.5), axis=1)          # step across the line
        along_out = np.linalg.norm(at(2.5) - at(5.5), axis=1)      # texture just outside
        along_in = np.linalg.norm(at(-2.5) - at(-5.5), axis=1)     # texture just inside
        hit = (near > 9) & (near > 1.25 * np.minimum(along_out, along_in))
        s.append(float(hit.mean() * np.clip(np.median(near) / 22, .35, 1)))
        if memo is not None:
            memo[key] = s[-1]
    s.sort()
    return .5 * s[0] + .3 * s[1] + .12 * s[2] + .08 * s[3]


def find(img):
    """Return up to three poster outlines, most likely first. Always returns at least one."""
    h, w = img.shape[:2]
    fallback = np.float32([[.15 * w, .15 * h], [.85 * w, .15 * h], [.85 * w, .85 * h], [.15 * w, .85 * h]])
    k1 = min(1, 1600 / max(h, w))
    lines = read(cv2.resize(img, None, fx=k1, fy=k1, interpolation=cv2.INTER_AREA) if k1 < 1 else img, unmerge=False)
    s = 600 / max(h, w)
    sm = cv2.resize(img, None, fx=s, fy=s, interpolation=cv2.INTER_AREA)
    H, W = sm.shape[:2]
    quads = [ln['quad'] / k1 * s for ln in lines]
    conf = [ln['conf'] for ln in lines]
    # Garbled readings get little say, however large their box is.
    areas = np.array([np.sqrt(max(cv2.contourArea(b), 1)) * max(c - .45, .02) ** 2 for b, c in zip(quads, conf)] or [1.])
    mids = np.array([b.mean(0) for b in quads] or [[W / 2, H / 2]], np.float32)
    g = [cv2.GaussianBlur(c.astype(np.float32), (0, 0), 1) for c in cv2.split(cv2.cvtColor(sm, cv2.COLOR_BGR2LAB))]
    mag = np.sqrt(sum(cv2.Sobel(c, cv2.CV_32F, 1, 0) ** 2 + cv2.Sobel(c, cv2.CV_32F, 0, 1) ** 2 for c in g))
    mag = np.clip(mag / max(np.percentile(mag, 98), 1), 0, 1)
    soft = cv2.GaussianBlur(cv2.cvtColor(sm, cv2.COLOR_BGR2LAB), (0, 0), .8).astype(np.float32)
    raw = list(_edge_quads(sm))
    for c in {tuple(np.average(mids, axis=0, weights=areas)), tuple(mids[int(np.argmax(areas))]), (W / 2, H / 2)}:
        raw += [q for q in _line_quads(sm, c, mag)]
    tried = set()
    for k in (0.6, 1.2, 2.2, 4, 8) if quads else ():
        for grp in sorted(_groups(quads, k), key=lambda g: -sum(areas[i] for i in g))[:3]:
            key = tuple(sorted(grp))
            if key in tried or len(tried) > 8 or sum(areas[i] for i in grp) < .1 * areas.sum():
                continue
            tried.add(key)
            cnt = _segment(sm, np.concatenate([quads[i] for i in grp]))
            if cnt is not None:
                raw.append(_fit_quad(cnt))
    cands, memo = [], {}
    raw = np.array([q for q in raw if np.isfinite(q).all()], np.float32).reshape(-1, 4, 2)
    if len(raw):  # drop the hopeless in bulk, and near-identical outlines, before the careful scoring
        x, y = raw[..., 0], raw[..., 1]
        sides = np.linalg.norm(raw - np.roll(raw, -1, 1), axis=2)
        ar = .5 * np.abs((x * np.roll(y, -1, 1) - np.roll(x, -1, 1) * y).sum(1))
        e = np.roll(raw, -1, 1) - raw
        turn = e[..., 0] * np.roll(e[..., 1], -1, 1) - e[..., 1] * np.roll(e[..., 0], -1, 1)
        tall = np.minimum(sides[:, 0], sides[:, 2]) / np.maximum(sides[:, 0], sides[:, 2]) * np.minimum(sides[:, 1], sides[:, 3]) / np.maximum(sides[:, 1], sides[:, 3])
        ok = (raw > -10).all((1, 2)) & (x < W + 10).all(1) & (y < H + 10).all(1) & (turn > 0).all(1) & (ar > .012 * W * H) & (ar < .97 * W * H) & (sides.min(1) > 18) & (tall > .2)
        raw, ar, tall = raw[ok], ar[ok], tall[ok]
        _, u = np.unique(np.round(raw.reshape(len(raw), -1) / 2), axis=0, return_index=True)
        raw, ar, tall = raw[u], ar[u], tall[u]
        rim = ((raw < 3) | (raw > np.array([W - 4, H - 4]))).any(2).sum(1)
        tot = areas.sum()

        def within(pts):  # (outlines, points): is each point on the inner side of all four edges?
            r = np.ones((len(raw), len(pts)), bool)
            for i in range(4):
                a, d = raw[:, i], raw[:, (i + 1) % 4] - raw[:, i]
                r &= (d[:, :1] * (pts[None, :, 1] - a[:, 1:]) - d[:, 1:] * (pts[None, :, 0] - a[:, :1])) >= 0
            return r
        inside = within(mids)
        frac = (inside * areas).sum(1) / tot
        cut = np.zeros(len(raw))
        for i, b in enumerate(quads):  # a line of text cut by the outline means the outline is wrong
            if conf[i] > .7:
                cut += areas[i] * (inside[:, i] & ~within(b.mean(0) + (b - b.mean(0)) * .85).all(1))
        prior = (.12 + frac) ** .6 * (ar / (W * H)) ** .25 * np.sqrt(np.maximum(tall, .05)) * (1 - np.minimum(cut / tot, 1)) ** 2 * .6 ** rim
        if quads:
            prior[frac < .04] = 0
        top = 0
        for i in np.argsort(-prior):  # best prior first; stop once even perfect edges could not win a place
            if prior[i] <= 0 or prior[i] < top * .3:
                break
            sc = prior[i] * _support(raw[i], soft, memo) ** 3
            top = max(top, sc)
            cands.append((sc, raw[i]))
    out = []
    for sc, q in sorted(cands, key=lambda c: -c[0])[:400]:
        m = np.zeros((H, W), np.uint8)
        cv2.fillConvexPoly(m, np.int32(q), 1)
        if all((m & o).sum() / max(1, (m | o).sum()) < .82 for _, o in out):
            out.append((np.clip(q / s, 0, [w - 1, h - 1]).astype(np.float32), m))
            if len(out) == 3:
                break
    return [q for q, _ in out] or [fallback]


# ---------- straighten ----------

def aspect(q, w, h):
    """True width/height of a rectangle seen in perspective (Zhang & He), assuming a centred optical axis."""
    c = np.array([w / 2, h / 2])
    m1, m2, m4, m3 = [np.array([*(p - c), 1.0]) for p in np.asarray(q, float)]  # tl, tr, br, bl
    plain = (np.linalg.norm(q[0] - q[1]) + np.linalg.norm(q[3] - q[2])) / (np.linalg.norm(q[0] - q[3]) + np.linalg.norm(q[1] - q[2]))
    try:
        k2 = np.dot(np.cross(m1, m4), m3) / np.dot(np.cross(m2, m4), m3)
        k3 = np.dot(np.cross(m1, m4), m2) / np.dot(np.cross(m3, m4), m2)
        n2, n3 = k2 * m2 - m1, k3 * m3 - m1
        D, f2 = max(w, h), None
        if abs(n2[2] * n3[2]) > 1e-4:
            f2 = -(n2[0] * n3[0] + n2[1] * n3[1]) / (n2[2] * n3[2])
        f2 = f2 if f2 and (.5 * D) ** 2 < f2 < (4 * D) ** 2 else (1.1 * D) ** 2
        r = np.sqrt(((n2[0] ** 2 + n2[1] ** 2) / f2 + n2[2] ** 2) / ((n3[0] ** 2 + n3[1] ** 2) / f2 + n3[2] ** 2))
        r = np.sqrt(r * plain)  # the estimate overshoots on real photos: meet the visible shape halfway
        return float(np.clip(r, plain / 2.2, plain * 2.2)) if np.isfinite(r) else float(plain)
    except (ZeroDivisionError, FloatingPointError):
        return float(plain)


def flatten(img, quad):
    q = np.float32(quad)
    h, w = img.shape[:2]
    r = aspect(q, w, h)
    W, H = (1600, int(1600 / r)) if r >= 1 else (int(1600 * r), 1600)
    W, H = max(W, 200), max(H, 200)
    M = cv2.getPerspectiveTransform(q, np.float32([[0, 0], [W, 0], [W, H], [0, H]]))
    return cv2.warpPerspective(img, M, (W, H), flags=cv2.INTER_CUBIC, borderMode=cv2.BORDER_REPLICATE), M


# ---------- split into layers ----------

def _paper(lab, inner):
    """Which of the two main colours inside a text box is the paper? Ask each side of the box separately,
    so one neighbouring stripe in the ink's colour cannot outvote the rest."""
    x, y, w, h = inner
    core = lab[y:y + h, x:x + w].reshape(-1, 3)
    cv2.setRNGSeed(5)
    _, idx, c = cv2.kmeans(core[::max(1, len(core) // 4000)].copy(), 2, None, (cv2.TERM_CRITERIA_EPS + cv2.TERM_CRITERIA_MAX_ITER, 20, .5), 3, cv2.KMEANS_PP_CENTERS)
    H, W = lab.shape[:2]
    t = max(2, int(h * .06))
    sides = [lab[max(0, y - t):y + t, x:x + w], lab[y + h - t:min(H, y + h + t), x:x + w], lab[y:y + h, max(0, x - t):x + t], lab[y:y + h, x + w - t:min(W, x + w + t)]]
    vote = 0.
    for sd in sides:
        d = np.linalg.norm(sd.reshape(-1, 1, 3) - c[None], axis=2)
        near = d.min(1) < 30
        if near.sum() > 5:
            vote += (d[near].argmin(1) == 0).mean() - .5
    k = 0 if vote > 0 else 1
    return np.median(core[np.linalg.norm(core[:, None] - c[None], axis=2).argmin(1) == k], 0)


def lift(img, box, inner):
    """Split a box into ink and paper by colour. `inner` is the text's own rectangle. Returns mask and ink (BGR)."""
    x, y, w, h = box
    c = img[y:y + h, x:x + w]
    lab = cv2.cvtColor(c, cv2.COLOR_BGR2LAB).astype(np.float32)
    i = [inner[0] - x, inner[1] - y, inner[2], inner[3]]
    d = np.linalg.norm(lab - _paper(lab, i), axis=2)
    # Choose the threshold from the text's own rectangle only, then apply it to the padded box.
    d8 = np.clip(d * 1.6, 0, 255).astype(np.uint8)
    th, _ = cv2.threshold(d8[i[1]:i[1] + i[3], i[0]:i[0] + i[2]], 0, 255, cv2.THRESH_BINARY + cv2.THRESH_OTSU)
    m = (d8 > th).astype(np.uint8) * 255
    if not (m > 0).any():
        return m, np.array([40., 40., 40.])
    own = np.zeros_like(m, bool)
    own[i[1]:i[1] + i[3], i[0]:i[0] + i[2]] = True
    sel = (m > 0) & own if ((m > 0) & own).any() else m > 0
    return m, np.median(c[sel & (d >= np.percentile(d[sel], 60))], 0)


def heal(img, hole, avoid=None):
    """Fill holes from what surrounds them, smoothly, then add matching grain. Shadows and folds carry through."""
    # `avoid` marks pixels that are kept but must not lend their colour, such as a neighbouring stripe.
    src = ~hole if avoid is None or (~hole & ~avoid).sum() < 40 else ~hole & ~avoid
    f, ok = img.astype(np.float32), src.astype(np.float32)
    fill, got = np.zeros_like(f), np.zeros(hole.shape, np.float32)
    for s in (4, 8, 16, 32, 64, 128):
        wb = cv2.GaussianBlur(ok, (0, 0), s)
        v = cv2.GaussianBlur(f * ok[..., None], (0, 0), s) / np.maximum(wb, 1e-4)[..., None]
        a = np.clip(wb * 6, 0, 1) * (1 - got)
        fill += v * a[..., None]
        got += a
    u = np.where(hole[..., None], fill / np.maximum(got, 1e-4)[..., None], f)
    live = (hole | src).astype(np.float32)
    for _ in range(40):  # smooth inside the hole, again without letting avoided pixels in
        b = cv2.blur(u * live[..., None], (9, 9)) / np.maximum(cv2.blur(live, (9, 9)), 1e-3)[..., None]
        u = np.where(hole[..., None], b, f)
    if src.sum() > 50:
        hi = (f - cv2.GaussianBlur(f, (0, 0), 1.5))[src]
        n = cv2.GaussianBlur(np.random.default_rng(1).normal(0, 1, hole.shape).astype(np.float32), (0, 0), .9)
        u = u + (n / max(n.std(), 1e-3) * min(hi.std(), 2.2) * hole)[..., None]
    soft = cv2.GaussianBlur(hole.astype(np.float32), (0, 0), 1.2)[..., None]
    return np.clip(f * (1 - soft) + u * soft, 0, 255).astype(np.uint8)


def _pad(r, k, W, H):
    x, y, w, h = r
    p = int(max(4, h * k))
    x0, y0, x1, y1 = max(0, x - p), max(0, y - p), min(W, x + w + p), min(H, y + h + p)
    return [x0, y0, x1 - x0, y1 - y0]


def text_layer(flat, clean, rect, others, pad=.2):
    """Lift one text box off `flat`, heal it in `clean` (in place) and describe it."""
    H, W = flat.shape[:2]
    x, y, w, h = _pad(rect, pad, W, H)
    rich = texture.busy(cv2.cvtColor(flat, cv2.COLOR_BGR2LAB).astype(np.float32), rect) > 1
    m, ink = lift(flat, [x, y, w, h], rect)
    found = texture.ink_mask(flat, [x, y, w, h], rect) if rich and texture.spills(m, [rect[0] - x, rect[1] - y, rect[2], rect[3]]) else None
    rich = found is not None
    m, ink = found or (m, ink)
    # Padding may reach into a neighbour's letters: those are not ours to lift.
    rx, ry, rw, rh = rect
    for ox, oy, ow, oh in others:
        m[max(0, oy - y):max(0, oy + oh - y), max(0, ox - x):max(0, ox + ow - x)] *= 0 if _overlap(rect, [ox, oy, ow, oh]) < .2 else 1
    if rich:  # same ink, next line: drop whole letters that sit in a neighbour's rectangle rather than in ours
        n, lab, st, cen = cv2.connectedComponentsWithStats(m, connectivity=8)
        for i in range(1, n):
            cy, bot = cen[i][1] + y, st[i][1] + st[i][3] + y
            cx = cen[i][0] + x
            if any(ox <= cx <= ox + ow and oy <= cy <= oy + oh and (cy < ry + .12 * rh and bot < ry + .45 * rh or cy > ry + .95 * rh) for ox, oy, ow, oh in others):
                m[lab == i] = 0
    m2 = np.zeros((h, w), np.uint8)
    g = int(1.2 * rh) if rich else 2  # crisp letters just past the reader's rectangle still belong to the line
    cv2.rectangle(m2, (rx - x - g, ry - y - 2), (rx - x + rw + g, ry - y + rh + 2), 255, -1)
    n, lab, stats, _ = cv2.connectedComponentsWithStats(m, connectivity=8)
    keep = np.zeros_like(m)
    for i in range(1, n):  # keep only pieces that really belong to this line
        piece = lab == i
        if stats[i, cv2.CC_STAT_AREA] >= 6 and (m2[piece] > 0).mean() > .5:
            keep[piece] = 255
    other = cv2.dilate(cv2.bitwise_and(m, cv2.bitwise_not(keep)), np.ones((9, 9))) > 0 if keep.any() else None
    m = keep if keep.any() else m
    e = int(np.clip(rect[3] * .16, 9, 29)) | 1  # bigger letters have wider blurred edges to clear
    if rich:  # letters over a picture: a closer cut, refilled with texture from a wider surround
        e = int(np.clip(rect[3] * .07, 7, 19)) | 1
    hole = cv2.dilate(m, np.ones((e, e))) > 0
    clean[y:y + h, x:x + w] = heal(clean[y:y + h, x:x + w], hole, other)
    if rich:
        X, Y, BW, BH = _pad(rect, 1.1, W, H)
        big, off = np.zeros((BH, BW), bool), (slice(y - Y, y - Y + h), slice(x - X, x - X + w))
        big[off] = hole
        near = np.zeros((BH, BW), bool)  # other lettering must not be copied in
        for ox, oy, ow, oh in others:
            near[max(0, oy - Y):max(0, oy + oh - Y), max(0, ox - X):max(0, ox + ow - X)] = True
        clean[Y:Y + BH, X:X + BW] = texture.refill(flat[Y:Y + BH, X:X + BW], big, near, clean[Y:Y + BH, X:X + BW]) if not near.any() else np.where(big[..., None], texture.refill(flat[Y:Y + BH, X:X + BW], big, near, clean[Y:Y + BH, X:X + BW]), clean[Y:Y + BH, X:X + BW])
    core = cv2.morphologyEx(m, cv2.MORPH_OPEN, np.ones((3, 3)))
    ys, xs = np.where((core if core.any() else m) > 0)
    tight = [int(x + xs.min()), int(y + ys.min()), int(np.ptp(xs)) + 1, int(np.ptp(ys)) + 1] if len(xs) else [int(v) for v in rect]
    return dict(box=tight, rich=rich, area=[x, y, w, h], mask=m, hole=hole, other=other, ink='#%02x%02x%02x' % tuple(int(v) for v in ink[::-1]))


def graphics(clean):
    """Logos, icons and shapes: colour regions that float inside the poster without touching its edge."""
    H, W = clean.shape[:2]
    s = 480 / max(H, W)
    sm = cv2.bilateralFilter(cv2.resize(clean, None, fx=s, fy=s, interpolation=cv2.INTER_AREA), 7, 28, 7)
    h, w = sm.shape[:2]
    lab = cv2.cvtColor(sm, cv2.COLOR_BGR2LAB).astype(np.float32)
    lab[..., 0] *= .6  # shadows should not look like shapes
    cv2.setRNGSeed(3)
    _, idx, _ = cv2.kmeans(lab.reshape(-1, 3), 6, None, (cv2.TERM_CRITERIA_EPS + cv2.TERM_CRITERIA_MAX_ITER, 24, .6), 2, cv2.KMEANS_PP_CENTERS)
    idx, mask = idx.reshape(h, w), np.zeros((h, w), np.uint8)
    for c in range(6):
        n, l2, st, _ = cv2.connectedComponentsWithStats((idx == c).astype(np.uint8), connectivity=4)
        for i in range(1, n):
            x, y, bw, bh, ar = st[i]
            if ar >= 14 and bw * bh < .22 * w * h and x > 4 and y > 4 and x + bw < w - 4 and y + bh < h - 4:
                piece = l2 == i
                ring = (cv2.dilate(piece.astype(np.uint8), np.ones((5, 5))) > 0) & ~piece
                if np.linalg.norm(lab[piece].mean(0) - np.median(lab[ring], 0)) > 14:
                    mask[piece] = 255
    grp = cv2.morphologyEx(mask, cv2.MORPH_CLOSE, np.ones((9, 9)))
    n, l2, st, _ = cv2.connectedComponentsWithStats(grp, connectivity=8)
    out = []
    for i in sorted(range(1, n), key=lambda i: -st[i][4])[:14]:
        x, y, bw, bh, ar = st[i]
        if bw * bh < .0012 * w * h or bw * bh > .3 * w * h:
            continue
        p = 3
        x0, y0, x1, y1 = max(0, x - p), max(0, y - p), min(w, x + bw + p), min(h, y + bh + p)
        X0, Y0, X1, Y1 = int(x0 / s), int(y0 / s), min(W, int(x1 / s)), min(H, int(y1 / s))
        m = cv2.resize((((l2 == i) & (grp > 0))[y0:y1, x0:x1] * 255).astype(np.uint8), (X1 - X0, Y1 - Y0), interpolation=cv2.INTER_CUBIC)
        out.append(dict(area=[X0, Y0, X1 - X0, Y1 - Y0], mask=cv2.threshold(cv2.GaussianBlur(m, (0, 0), 1.2), 110, 255, cv2.THRESH_BINARY)[1]))
    return out


def pictorial(clean):
    """Is the whole sheet one picture? Then its colour patches are not separate graphics."""
    H, W = clean.shape[:2]
    s = 240 / max(H, W)
    lab = cv2.GaussianBlur(cv2.cvtColor(cv2.resize(clean, None, fx=s, fy=s, interpolation=cv2.INTER_AREA), cv2.COLOR_BGR2LAB), (0, 0), 1).astype(np.float32)
    g = sum(cv2.Sobel(lab[..., c], cv2.CV_32F, 1, 0) ** 2 + cv2.Sobel(lab[..., c], cv2.CV_32F, 0, 1) ** 2 for c in range(3)) ** .5
    return float((g > 14).mean()) > .5


def cutout(flat, area, mask):
    x, y, w, h = area
    a = cv2.GaussianBlur(cv2.dilate(mask, np.ones((3, 3))), (0, 0), .9)
    return np.dstack([flat[y:y + h, x:x + w], a])


def split(flat):
    """Read the poster and separate it into text, graphics and background."""
    H, W = flat.shape[:2]
    lines = sorted(read(flat), key=lambda f: (f['rect'][1], f['rect'][0]))
    rects = []
    for f in lines:
        x, y, w, h = f['rect']
        x, y = max(0, x), max(0, y)
        rects.append([x, y, min(w, W - x), min(h, H - y)])
    clean, texts = flat.copy(), []
    for i, (f, r) in enumerate(zip(lines, rects)):
        if r[2] < 8 or r[3] < 8:
            continue
        t = text_layer(flat, clean, r, [o for j, o in enumerate(rects) if j != i])
        texts.append(dict(t, id=f't{len(texts)}', text=f['text'], conf=round(f['conf'], 3)))
    no_text, shapes = clean.copy(), []
    for g in graphics(no_text) if not pictorial(no_text) else ():
        x, y, w, h = g['area']
        hole = cv2.dilate(g['mask'], np.ones((15, 15))) > 0
        # Heal with a margin around the shape so there is real background to borrow from.
        x0, y0, x1, y1 = max(0, x - 40), max(0, y - 40), min(W, x + w + 40), min(H, y + h + 40)
        big = np.zeros((y1 - y0, x1 - x0), bool)
        big[y - y0:y - y0 + h, x - x0:x - x0 + w] = hole
        clean[y0:y1, x0:x1] = heal(clean[y0:y1, x0:x1], big)
        shapes.append(dict(g, id=f'g{len(shapes)}', hole=hole))
    return texts, shapes, no_text, clean


def wall(img, quad):
    """The photo with the poster gone: shown dimmed behind the peeled poster."""
    h, w = img.shape[:2]
    s = min(1, 700 / max(h, w))
    sm = cv2.resize(img, None, fx=s, fy=s, interpolation=cv2.INTER_AREA)
    q = np.float32(quad) * s
    c = q.mean(0)
    m = np.zeros(sm.shape[:2], np.uint8)
    cv2.fillConvexPoly(m, np.int32(c + (q - c) * 1.05), 255)
    if m.mean() > 250:
        return cv2.resize(cv2.GaussianBlur(sm, (0, 0), 20), (w, h))
    filled = heal(sm, m > 0)
    soft = cv2.resize(cv2.GaussianBlur(m, (0, 0), 2), (w, h))[..., None] / 255.
    return (img * (1 - soft) + cv2.resize(filled, (w, h), interpolation=cv2.INTER_CUBIC) * soft).astype(np.uint8)


def quick(img):
    """One camera frame: the most poster-like outline, fast enough to run live. Returns (quad or None, confidence 0..1)."""
    import segment
    h, w = img.shape[:2]
    s = 288 / max(h, w)
    sm = cv2.resize(img, None, fx=s, fy=s, interpolation=cv2.INTER_AREA)
    H, W = sm.shape[:2]
    lab = cv2.cvtColor(sm, cv2.COLOR_BGR2LAB)
    soft = cv2.GaussianBlur(lab, (0, 0), .8).astype(np.float32)
    # The segmentation network sees a poster as one object, whatever colours are printed on it.
    sal = segment.saliency(sm)
    raw, maps = [], [(sal > t).astype(np.uint8) * 255 for t in (.35, .6, .85)]
    for ch in (lab[..., 0], lab[..., 1], lab[..., 2]):
        ch = cv2.GaussianBlur(cv2.normalize(ch, None, 0, 255, cv2.NORM_MINMAX), (0, 0), 1)
        _, otsu = cv2.threshold(ch, 0, 255, cv2.THRESH_BINARY + cv2.THRESH_OTSU)
        maps += [cv2.dilate(cv2.Canny(ch, k, k * 2.5), np.ones((3, 3))) for k in (20, 55)] + [otsu, 255 - otsu]
    for n, m in enumerate(maps):
        for c in cv2.findContours(m, cv2.RETR_LIST, cv2.CHAIN_APPROX_NONE)[0]:
            a = cv2.contourArea(c)
            hull = cv2.convexHull(c)
            if a < .03 * W * H or a > .96 * W * H or len(c) < 50 or a / max(cv2.contourArea(hull), 1) < .7:
                continue
            if n < 3 or len(cv2.approxPolyDP(hull, .035 * cv2.arcLength(hull, True), True)) in (4, 5):
                raw.append(_fit_quad(c))
    if (sal > .5).any():
        ys, xs = np.where(sal > .5)
        g = [cv2.GaussianBlur(c.astype(np.float32), (0, 0), .8) for c in cv2.split(lab)]
        mag = np.sqrt(sum(cv2.Sobel(c, cv2.CV_32F, 1, 0) ** 2 + cv2.Sobel(c, cv2.CV_32F, 0, 1) ** 2 for c in g))
        raw += list(_line_quads(sm, (float(np.median(xs)), float(np.median(ys))), np.clip(mag / max(np.percentile(mag, 98), 1), 0, 1), 6))
    raw = np.array([q for q in raw if np.isfinite(q).all()], np.float32).reshape(-1, 4, 2)
    if not len(raw):
        return None, 0.
    x, y = raw[..., 0], raw[..., 1]
    e = np.roll(raw, -1, 1) - raw
    turn = e[..., 0] * np.roll(e[..., 1], -1, 1) - e[..., 1] * np.roll(e[..., 0], -1, 1)
    ar = .5 * np.abs((x * np.roll(y, -1, 1) - np.roll(x, -1, 1) * y).sum(1))
    ok = (raw > -6).all((1, 2)) & (x < W + 6).all(1) & (y < H + 6).all(1) & (turn > 0).all(1) & (ar > .03 * W * H) & (ar < .95 * W * H) & (np.linalg.norm(e, axis=2).min(1) > 14)
    raw, ar = raw[ok], ar[ok]
    off = np.linalg.norm(raw.mean(1) / (W, H) - .5, axis=1) if len(raw) else []
    prior, total, best, score, memo, box = [], float(sal.sum()) + 1, None, 0., {}, np.zeros((H, W), np.uint8)
    for q, a, o in zip(raw, ar, off):
        box[:] = 0
        cv2.fillConvexPoly(box, np.int32(q), 1)
        inn = float((sal * box).sum())
        f = inn / total, inn / max(a, 1)  # how much of the subject it holds, and how much of it is subject
        fit = 2 * f[0] * f[1] / max(f[0] + f[1], 1e-6)
        rim = ((q < 2) | (q > [W - 3, H - 3])).any(1).sum()
        # A flat rectangle seen by a camera keeps its opposite sides similar and its corners fairly square.
        d = np.roll(q, -1, 0) - q
        n = np.linalg.norm(d, axis=1)
        even = min(n[0], n[2]) / max(n[0], n[2]) * min(n[1], n[3]) / max(n[1], n[3])
        lean = max(abs(float(d[i] @ d[(i + 1) % 4])) / (n[i] * n[(i + 1) % 4]) for i in range(4))
        prior.append((.25 + fit) * (1 - .35 * o) * .75 ** rim * (a / (W * H)) ** .12 * min(1, .35 + even) * (1 if lean < .5 else max(.15, 1 - 2.4 * (lean - .5))))
    for i in np.argsort(-np.array(prior))[:260] if prior else ():
        if prior[i] < score:
            break
        v = prior[i] * _support(raw[i], soft, memo)
        if v > score:
            best, score = raw[i], v
    return (None if best is None else np.clip(best / s, 0, [w - 1, h - 1]).astype(np.float32)), float(score)


def light_map(clean):
    """Light on a photographed poster: each main colour is measured against itself, so colours do not pass for shadow."""
    H, W = clean.shape[:2]
    k = 320 / max(H, W)
    sm = cv2.resize(clean, None, fx=k, fy=k, interpolation=cv2.INTER_AREA)
    lab = cv2.cvtColor(sm, cv2.COLOR_BGR2LAB).astype(np.float32)
    cv2.setRNGSeed(9)
    _, idx, _ = cv2.kmeans((lab * (.45, 1, 1)).reshape(-1, 3).astype(np.float32), 4, None, (cv2.TERM_CRITERIA_EPS + cv2.TERM_CRITERIA_MAX_ITER, 20, .6), 2, cv2.KMEANS_PP_CENTERS)
    idx, g = idx.reshape(sm.shape[:2]), cv2.cvtColor(sm, cv2.COLOR_BGR2GRAY).astype(np.float32)
    num, den = np.zeros_like(g), np.zeros_like(g)
    for c in range(4):
        m = (idx == c).astype(np.uint8)
        if m.sum() < 60:
            continue
        m = cv2.erode(m, np.ones((3, 3)))
        ref = np.median(g[idx == c])
        if ref > 18:
            num += np.where(m > 0, g / ref, 0)
            den += m
    L = cv2.GaussianBlur(num, (0, 0), 4) / np.maximum(cv2.GaussianBlur(den, (0, 0), 4), 1e-3)
    L = np.where(cv2.GaussianBlur(den, (0, 0), 4) < .02, 1, L)
    # Light falls smoothly. If what is left after a smooth fit still varies a lot, it is artwork, not light.
    yy, xx = np.mgrid[0:L.shape[0], 0:L.shape[1]]
    u, v = (xx / L.shape[1] - .5).ravel(), (yy / L.shape[0] - .5).ravel()
    A = np.c_[np.ones(u.size), u, v, u * u, v * v, u * v]
    f = np.clip(L, .5, 1.6).ravel()
    for _ in range(3):
        fit = A @ np.linalg.lstsq(A, f, rcond=None)[0]
        f = np.clip(f, fit - .12, fit + .12)
    rest = np.abs(L.ravel() - fit)
    if np.percentile(rest, 70) > .075 or np.percentile(rest, 85) > .08:
        L = np.clip((fit / max(np.median(fit), .1)).reshape(L.shape), .72, 1.2).astype(np.float32)
    return cv2.resize(np.clip(L, .5, 1.35).astype(np.float32), (W, H), interpolation=cv2.INTER_CUBIC)[..., None]


# ---------- put it back ----------

def shading(flat, clean, texts):
    """Relative light on the vinyl. Paper and old ink are each normalised, so a fold shows through both."""
    L = cv2.cvtColor(flat, cv2.COLOR_BGR2GRAY).astype(np.float32)
    P = cv2.GaussianBlur(cv2.cvtColor(clean, cv2.COLOR_BGR2GRAY).astype(np.float32), (0, 0), 2)
    out = np.ones_like(L)
    for t in texts:
        x, y, w, h = t['area']
        s = (slice(y, y + h), slice(x, x + w))
        ref = np.median(P[s])
        base = P[s] / max(ref, 1)
        ink = cv2.erode(t['mask'], np.ones((5, 5))) > 0
        if ink.sum() > 80 and np.median(L[s][ink]) > 24:
            r = np.clip(L[s] / np.median(L[s][ink]), .5, 1.6)
            wt = cv2.GaussianBlur(ink.astype(np.float32), (0, 0), 3)
            fine = cv2.GaussianBlur(np.where(ink, r, 0).astype(np.float32), (0, 0), 3) / np.maximum(wt, 1e-3)
            k = np.clip(wt * 1.5, 0, .85)
            base = base * (1 - k) + fine * k
        out[s] = np.clip(base, .5, 1.6)
    return cv2.GaussianBlur(out, (0, 0), 1.2)


def compose(img, flat, M, texts, shapes, no_text, clean, gone, type_layer, light=None, whole=False, backing=None):
    """Remove the changed items, lay the new type on top with the vinyl's own light, and warp it into the photo."""
    H, W = flat.shape[:2]
    out, changed = flat.astype(np.float32), np.zeros((H, W), np.float32)
    for items, plate in ((texts, no_text), (shapes, clean)):
        for t in items:
            if t['id'] in gone:
                x, y, w, h = t['area']
                k = cv2.GaussianBlur(cv2.dilate(t['hole'].astype(np.uint8), np.ones((3, 3))).astype(np.float32), (0, 0), 1)[..., None]
                out[y:y + h, x:x + w] = out[y:y + h, x:x + w] * (1 - k) + plate[y:y + h, x:x + w] * k
                changed[y:y + h, x:x + w] = np.maximum(changed[y:y + h, x:x + w], k[..., 0])
    if backing is not None:  # a new background: everything kept is laid over it again
        whole, L = True, light if light is not None else light_map(clean)
        out = np.clip((backing[..., :3].astype(np.float32) * .94 + 8) * L, 0, 255)
        for items, solid in ((shapes, False), (texts, light is None)):
            for t in items:
                if t['id'] in gone:
                    continue
                x, y, w, h = t['area']
                m = t['mask'] if solid else cv2.erode(t['mask'], np.ones((3, 3)))
                k = cv2.GaussianBlur(m, (0, 0), .8).astype(np.float32)[..., None] / 255
                src = flat[y:y + h, x:x + w].astype(np.float32)
                if solid:  # lettering is re-inked in its own colour so no fringe of the old background shows
                    src = np.array([int(t['ink'][i:i + 2], 16) for i in (5, 3, 1)], np.float32) * L[y:y + h, x:x + w]
                out[y:y + h, x:x + w] = out[y:y + h, x:x + w] * (1 - k) + src * k
    a = type_layer[..., 3:].astype(np.float32) / 255
    # New designs know their wall's light exactly; photographed posters have it measured off the vinyl.
    ink = type_layer[..., :3].astype(np.float32)
    lit = (ink * .9 + 14) * light if light is not None else ink * shading(flat, no_text, texts)[..., None]
    out = np.clip(out * (1 - a) + lit * a, 0, 255)
    changed = np.clip(cv2.GaussianBlur(np.maximum(changed, (a[..., 0] > 0).astype(np.float32)), (0, 0), 2) * 1.6, 0, 1)
    if whole:
        changed[:] = 1
        changed[[0, 1, -2, -1]] = 0
        changed[:, [0, 1, -2, -1]] = 0
    h, w = img.shape[:2]
    ss = 2 if max(h, w) <= 1700 else 1
    T = np.diag([ss, ss, 1.0]) @ np.linalg.inv(M)

    def warp(im):
        big = cv2.warpPerspective(im.astype(np.float32), T, (w * ss, h * ss), flags=cv2.INTER_LINEAR)
        big = cv2.resize(big, (w, h), interpolation=cv2.INTER_AREA) if ss > 1 else big
        return cv2.GaussianBlur(big, (0, 0), .45)
    k = warp(changed).reshape(h, w, 1)
    photo = np.clip(img * (1 - k) + warp(out * changed[..., None]), 0, 255)
    return photo.astype(np.uint8), out.astype(np.uint8)
