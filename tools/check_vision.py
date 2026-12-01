"""Runs the vision pipeline on test photos and saves what it found: outline, background, lifted layers."""
import sys, time; from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent.parent / 'server')); sys.stdout.reconfigure(encoding='utf-8')
import cv2, numpy as np, vision
TRUE = {'used-cars': [[152,215],[812,159],[802,531],[152,446]], 'gym-price': [[553,231],[801,133],[815,378],[561,414]], 'urdu-flex': [[354,548],[1326,548],[1359,2054],[309,2055]]}
def iou(a, b, sh):
    x, y = np.zeros(sh, np.uint8), np.zeros(sh, np.uint8); cv2.fillPoly(x, [np.int32(a)], 1); cv2.fillPoly(y, [np.int32(b)], 1); return (x & y).sum() / max(1, (x | y).sum())
out = Path(sys.argv[1]); out.mkdir(parents=True, exist_ok=True); rows = []
for p in sys.argv[2:]:
    img = cv2.imread(p); k = 2400 / max(img.shape[:2]); img = cv2.resize(img, None, fx=k, fy=k, interpolation=cv2.INTER_AREA) if k < 1 else img
    t = time.time(); g = vision.find(img); t1 = time.time() - t
    st = Path(p).stem
    if st in TRUE: print(st, 'overlap with hand-marked corners, per guess:', [round(float(iou(q, TRUE[st], img.shape[:2])), 3) for q in g])
    o = img.copy(); lw = max(3, img.shape[1] // 250)
    for q, c in list(zip(g, [(60, 255, 60), (0, 190, 255), (255, 90, 255)]))[::-1]: cv2.polylines(o, [np.int32(q)], True, c, lw)
    t = time.time(); flat, M = vision.flatten(img, g[0]); tx, sh, nt, cl = vision.split(flat); t2 = time.time() - t
    v = flat.copy()
    for x in tx: a = x['box']; cv2.rectangle(v, (a[0], a[1]), (a[0] + a[2], a[1] + a[3]), (0, 200, 0), 4)
    for x in sh: a = x['area']; cv2.rectangle(v, (a[0], a[1]), (a[0] + a[2], a[1] + a[3]), (255, 0, 200), 4)
    lay = np.full_like(flat, 60).astype(np.float32)
    for x in tx + sh: c = vision.cutout(flat, x['area'], x['mask']); X, Y, w, h = x['area']; al = c[..., 3:] / 255.; lay[Y:Y + h, X:X + w] = lay[Y:Y + h, X:X + w] * (1 - al) + c[..., :3] * al
    print(f"{Path(p).stem}: find {t1:.1f}s ({len(g)} guesses), split {t2:.1f}s, flat {flat.shape[1]}x{flat.shape[0]}, {len(tx)} texts, {len(sh)} shapes")
    for x in tx: print(f"   {x['conf']:.2f} {x['ink']} {x['text']}")
    def fit(a, W=640, H=460):
        s = min(W / a.shape[1], H / a.shape[0]); a = cv2.resize(a.astype(np.uint8), None, fx=s, fy=s, interpolation=cv2.INTER_AREA); c = np.zeros((H, W, 3), np.uint8); c[:a.shape[0], :a.shape[1]] = a; return c
    rows.append(np.hstack([fit(o), fit(v), fit(cl), fit(lay)]))
cv2.imwrite(str(out / 'vision.jpg'), np.vstack(rows))
