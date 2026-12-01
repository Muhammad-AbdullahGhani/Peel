"""Checks the vision features directly, without the web server."""
import sys, time; from pathlib import Path
R = Path(__file__).resolve().parent.parent; sys.path.insert(0, str(R / 'server')); sys.stdout.reconfigure(encoding='utf-8')
import cv2, numpy as np, advice, segment, vision
T = {'used-cars': [[152,215],[812,159],[802,531],[152,446]], 'gym-price': [[553,231],[801,133],[815,378],[561,414]], 'urdu-flex': [[354,548],[1326,548],[1359,2054],[309,2055]]}
def iou(a, b, sh):
    x, y = np.zeros(sh, np.uint8), np.zeros(sh, np.uint8); cv2.fillPoly(x, [np.int32(a)], 1); cv2.fillPoly(y, [np.int32(b)], 1); return (x & y).sum() / max(1, (x | y).sum())
print('live camera detector:')
for p in [R.parent / f'poster-test/photos/{n}.jpg' for n in T] + [R / f'web/public/samples/{n}.jpg' for n in ('biryani', 'tailor')]:
    img = cv2.imread(str(p)); k = min(1, 2400 / max(img.shape[:2])); img = cv2.resize(img, None, fx=k, fy=k); fr = cv2.resize(img, None, fx=640 / max(img.shape[:2]), fy=640 / max(img.shape[:2]), interpolation=cv2.INTER_AREA)
    t = time.time(); q, s = vision.quick(fr); ms = (time.time() - t) * 1000; tr = T.get(p.stem) or {'biryani': [[151,213],[813,157],[803,533],[151,448]], 'tailor': [[226,356],[889,356],[908,1372],[204,1373]]}[p.stem]
    print(f'  {p.stem:10s} {ms:4.0f} ms  confidence {s:.2f}  overlap', 'none' if q is None else round(float(iou(q / (fr.shape[1] / img.shape[1]), tr, img.shape[:2])), 3))
