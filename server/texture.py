"""Lettering printed over pictures: find the ink by its own colour, and refill the gap with matching texture."""
import cv2
import numpy as np


def busy(lab, rect):
    """How much the surface around a line of text varies: about 0 for plain paper, over 1 for photographs and patterns."""
    H, W = lab.shape[:2]
    x, y, w, h = rect
    p = max(6, int(h * .22))
    ring = np.zeros((H, W), bool)
    ring[max(0, y - p):min(H, y + h + p), max(0, x - p):min(W, x + w + p)] = True
    ring[max(0, y - 1):y + h + 1, max(0, x - 1):x + w + 1] = False
    if ring.sum() < 60:
        return 0.
    ys, xs = np.where(ring)
    px = lab[ys, xs]
    # A plain sheet under uneven light is a smooth ramp: take the ramp off first, then measure what is left.
    A = np.c_[np.ones(len(xs)), xs / W, ys / H, (xs / W) ** 2, (ys / H) ** 2, xs * ys / (W * H)]
    res = px - A @ np.linalg.lstsq(A, px, rcond=None)[0]
    d = np.linalg.norm(res, axis=1)
    # Two flat colours meeting (a stripe, a panel) is not a picture: those residuals sit in two tight groups.
    cv2.setRNGSeed(4)
    _, idx, c = cv2.kmeans(px[::max(1, len(px) // 3000)].astype(np.float32).copy(), 3, None, (cv2.TERM_CRITERIA_EPS + cv2.TERM_CRITERIA_MAX_ITER, 15, .5), 2, cv2.KMEANS_PP_CENTERS)
    tight = np.linalg.norm(px[:, None] - c[None], axis=2).min(1)
    return float(min(np.percentile(d, 75) / 9, np.percentile(tight, 75) / 6))


def spills(m, r):
    """Did splitting by "differs from the paper" take in parts of a picture? Then its pieces run well past the line of text."""
    x, y, w, h = r
    n, l, st, _ = cv2.connectedComponentsWithStats(m, connectivity=8)
    H, W = m.shape
    own = [st[i] for i in range(1, n) if st[i][4] > .004 * w * h and st[i][0] < x + w and st[i][0] + st[i][2] > x and st[i][1] < y + h and st[i][1] + st[i][3] > y]
    run = sum(a for bx, by, bw, bh, a in own if by < y - .16 * h or by + bh > y + 1.16 * h or bx < x - .16 * h or bx + bw > x + w + .16 * h)
    tot = sum(a for *_, a in own)
    fill = (m[max(0, y):y + h, max(0, x):x + w] > 0).mean()
    return tot == 0 or run > .06 * tot or fill > .62


def ink_mask(img, box, rect):
    """Letters are one flat colour and stand free inside their line; a picture runs off its edges. Returns (mask, ink) or None."""
    x, y, w, h = box
    c = img[y:y + h, x:x + w]
    lab = cv2.cvtColor(c, cv2.COLOR_BGR2LAB).astype(np.float32)
    rx, ry, rw, rh = rect[0] - x, rect[1] - y, rect[2], rect[3]
    core = lab[max(0, ry):ry + rh, max(0, rx):rx + rw].reshape(-1, 3)
    cv2.setRNGSeed(6)
    _, _, cen = cv2.kmeans(core[::max(1, len(core) // 6000)].copy(), 7, None, (cv2.TERM_CRITERIA_EPS + cv2.TERM_CRITERIA_MAX_ITER, 25, .5), 3, cv2.KMEANS_PP_CENTERS)
    mag = cv2.magnitude(*(cv2.Sobel(lab[..., 0], cv2.CV_32F, *d) for d in ((1, 0), (0, 1))))
    best = None
    for k in cen:
        d = np.linalg.norm((lab - k) * (.8, 1, 1), axis=2)
        for t in (13, 20, 30):
            m = (d < t).astype(np.uint8)
            n, l, st, _ = cv2.connectedComponentsWithStats(m, connectivity=8)
            good, cols = np.zeros(n, bool), np.zeros(w, bool)
            for i in range(1, n):
                bx, by, bw, bh, ar = st[i]
                free = bx > 0 and by > 0 and bx + bw < w and by + bh < h
                mid = by + bh / 2
                if free and ar >= max(8, .0012 * rw * rh) and bh <= rh * 1.3 and ry - .1 * rh < mid < ry + rh * 1.12:
                    good[i] = True
                    cols[bx:bx + bw] = True
            g = good[l]
            a = g.sum()
            if a < .03 * rw * rh or a > .75 * rw * rh:
                continue
            edge = (cv2.dilate(g.astype(np.uint8), np.ones((3, 3))) > 0) & ~(cv2.erode(g.astype(np.uint8), np.ones((3, 3))) > 0)
            tall = [st[i][3] for i in range(1, n) if good[i] and st[i][3] > .25 * rh]
            if not tall:
                continue
            even = len([v for v in tall if v > .5 * max(tall)]) / len(tall)
            # Share of this colour that stands free, how far it spreads along the line, how crisp its outline is, how alike its letters are.
            s = (a / max(m.sum(), 1)) ** .8 * (cols[max(0, rx):rx + rw].mean() + .05) * min(4.5, np.median(mag[edge]) / 60) * (.4 + .6 * even) * min(1, max(tall) / (.5 * rh)) / (1 + d[g].std() / 10)
            # Letters have body. A halo around someone else's letters is the same shape, but thin.
            dt = cv2.distanceTransform(g.astype(np.uint8), cv2.DIST_L2, 3)
            s *= min(1, 2 * np.percentile(dt[g], 85) / (.085 * max(tall))) ** 2
            if best is None or s > best[0]:
                best = s, g, k, d
    if best is None:
        return None
    _, g, k, d = best
    # Dots, accents and thin joins: the same colour, close to what was found.
    near = cv2.dilate(g.astype(np.uint8), np.ones((3, 3)), iterations=2) > 0
    m = g | ((d < 34) & near)
    # Shadows cross lettering: follow the ink's colour as it changes along the line, then keep what still stands free.
    s = max(6, rh * .28)
    for _ in range(4):
        wt = cv2.GaussianBlur(m.astype(np.float32), (0, 0), s)
        loc = cv2.GaussianBlur(lab * m[..., None], (0, 0), s) / np.maximum(wt, 1e-4)[..., None]
        dl = np.linalg.norm((lab - loc) * (.8, 1, 1), axis=2)
        # Try several tolerances and, where a letter touches a patch of its own colour, also cut it free by stroke width
        # (letters have broad strokes, picture outlines are thin). Of the versions that overlap, the crispest outline wins.
        sw = max(3, int(np.percentile(cv2.distanceTransform(g.astype(np.uint8), cv2.DIST_L2, 3)[g], 90) * 1.3))
        E = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (sw, sw))
        cand = []
        for t in (22, 16, 11, 8, -22, -14):
            c2 = ((dl < abs(t)) & (wt > .004)).astype(np.uint8)
            lo_ = c2 if t > 0 else cv2.morphologyEx(c2, cv2.MORPH_OPEN, E)
            n, l, st, _ = cv2.connectedComponentsWithStats(lo_, connectivity=4)
            for i in range(1, n):
                bx, by, bw, bh, ar = st[i]
                if bx > 0 and by > 0 and bx + bw < w and by + bh < h and ar >= (8 if t == 22 else .01 * rh * rh) and bh <= rh * 1.3 and by > ry - .16 * rh and by + bh < ry + rh * 1.3 and bx > rx - (1.2 if bh > .5 * rh else .12) * rh and bx + bw < rx + rw + (1.2 if bh > .5 * rh else .12) * rh:
                    b = (slice(max(0, by - 4), by + bh + 4), slice(max(0, bx - 4), bx + bw + 4))
                    pc = l[b] == i
                    if t != 22:  # give back the soft edge that the tighter cut shaved off
                        pc = (cv2.dilate(pc.astype(np.uint8), np.ones((3, 3) if t > 0 else (sw // 2 | 1, sw // 2 | 1))) > 0) & (dl[b] < (26 if t > 0 else abs(t)))
                    rim = pc & (cv2.erode(pc.astype(np.uint8), np.ones((3, 3))) == 0)
                    if rim.any():
                        cand.append((float(np.percentile(mag[b][rim], 30)) * (1 if t == 22 else .92), ar, b, pc))
        m2 = np.zeros_like(g)
        for _, _, b, pc in sorted(cand, key=lambda v: -v[0] * min(1, v[1] / (.02 * rh * rh)) ** .25):
            if (m2[b] & pc).sum() <= .25 * pc.sum():
                m2[b] |= pc
        n, l, st, _ = cv2.connectedComponentsWithStats(m2.astype(np.uint8), connectivity=8)
        rim = m2 & (cv2.erode(m2.astype(np.uint8), np.ones((3, 3))) == 0)
        tough = np.zeros(n)
        for i in range(1, n):
            bx, by, bw, bh, _ = st[i]
            b = (slice(by, by + bh), slice(bx, bx + bw))
            tough[i] = np.percentile(mag[b][(l[b] == i) & rim[b]], 40)
        big = [i for i in range(1, n) if st[i][3] > .45 * max(st[k][3] for k in range(1, n))]
        if not big:
            return None
        ref = np.median(tough[big])
        # Everything belongs to one line: nothing sits above its tallest letters or below its deepest.
        hi = min(st[i][1] for i in big if tough[i] > .45 * ref)
        lo = max(st[i][1] + st[i][3] for i in big if tough[i] > .45 * ref)
        x1 = max(st[i][0] + st[i][2] for i in big if tough[i] > .45 * ref) + .6 * rh
        keep = np.array([i > 0 and tough[i] > .45 * ref and hi - .12 * rh < st[i][1] + st[i][3] / 2 < lo and st[i][0] < x1 and st[i][4] > .02 * np.median([st[k][4] for k in big]) for i in range(n)])
        m = keep[l]
    g = m
    m = m.astype(np.uint8) * 255
    solid = cv2.erode(g.astype(np.uint8), np.ones((3, 3))) > 0
    return m, np.median(c[solid if solid.sum() > 20 else g], 0)


def refill(img, hole, avoid=None, guide=None):
    """Fill `hole` with patches taken from around it (a small vectorised PatchMatch), following the colours in `guide`."""
    H, W = hole.shape
    s = min(1, 210 / max(H, W))
    sm = cv2.resize(guide if guide is not None else img, None, fx=s, fy=s, interpolation=cv2.INTER_AREA).astype(np.float32)
    h, w = sm.shape[:2]
    hl = cv2.resize(hole.astype(np.uint8) * 255, (w, h), interpolation=cv2.INTER_AREA) > 20
    bad = hl.copy()
    if avoid is not None:
        bad |= cv2.resize(avoid.astype(np.uint8) * 255, (w, h), interpolation=cv2.INTER_AREA) > 20
    P = 3
    src = cv2.dilate(bad.astype(np.uint8), np.ones((2 * P + 1, 2 * P + 1))) == 0
    src[:P], src[-P:], src[:, :P], src[:, -P:] = False, False, False, False
    sy, sx = np.where(src)
    if len(sy) < 80:
        return guide if guide is not None else img
    rng = np.random.default_rng(2)
    py, px = np.where(hl)
    idx = -np.ones((h, w), int)
    idx[py, px] = np.arange(len(py))
    o = rng.integers(0, len(sy), len(py))
    ny, nx = sy[o], sx[o]
    oy, ox = [v.ravel() for v in np.mgrid[-P:P + 1:2, -P:P + 1:2]]
    pad = lambda im: np.pad(im, ((P, P), (P, P), (0, 0)), 'reflect')  # noqa: E731
    cur = sm.copy()
    for _ in range(5):
        big = pad(cur)
        T = big[py[:, None] + oy + P, px[:, None] + ox + P]
        cost = lambda yy, xx: ((big[yy[:, None] + oy + P, xx[:, None] + ox + P] - T) ** 2).sum((1, 2)) + .02 * ((yy - py) ** 2 + (xx - px) ** 2)  # noqa: E731
        best = cost(ny, nx)

        def tryit(yy, xx):
            nonlocal best
            yy, xx = np.clip(yy, 0, h - 1), np.clip(xx, 0, w - 1)
            c = np.where(src[yy, xx], cost(yy, xx), np.inf)
            b = c < best
            ny[b], nx[b], best = yy[b], xx[b], np.where(b, c, best)
        for step in (8, 4, 2, 1, 1):  # neighbours first, then a shrinking random search
            for dy, dx in ((step, 0), (-step, 0), (0, step), (0, -step)):
                qy, qx = py + dy, px + dx
                ins = (qy >= 0) & (qy < h) & (qx >= 0) & (qx < w)
                j = np.where(ins, idx[np.clip(qy, 0, h - 1), np.clip(qx, 0, w - 1)], -1)
                tryit(np.where(j >= 0, ny[j] - dy, ny), np.where(j >= 0, nx[j] - dx, nx))
            r = max(2, int(step * 9))
            tryit(ny + rng.integers(-r, r + 1, len(py)), nx + rng.integers(-r, r + 1, len(py)))
            o = rng.integers(0, len(sy), len(py))
            tryit(sy[o], sx[o])
        acc, cnt = np.zeros((h + 2 * P, w + 2 * P, 3), np.float32), np.zeros((h + 2 * P, w + 2 * P, 1), np.float32)
        wt = 1 / (1 + best / 900)[:, None]
        for a, b in zip(oy, ox):  # every patch votes for the pixels it covers
            np.add.at(acc, (py + a + P, px + b + P), big[ny + a + P, nx + b + P] * wt)
            np.add.at(cnt, (py + a + P, px + b + P), wt)
        v = (acc / np.maximum(cnt, 1e-6))[P:-P, P:-P]
        cur = np.where((hl & (cnt[P:-P, P:-P, 0] > 0))[..., None], v, cur)
    # Copy real pixels at full size along the offsets found, then match their overall light to the small result.
    fy, fx = np.zeros((h, w), np.float32), np.zeros((h, w), np.float32)
    fy[py, px], fx[py, px] = ny - py, nx - px
    Y, X = np.where(hole)
    out, low = img.astype(np.float32).copy(), cv2.resize(cur, (W, H), interpolation=cv2.INTER_CUBIC)
    acc = np.zeros((len(Y), 3), np.float32)
    for jy, jx in ((0, 0), (.34, .34), (-.34, .34), (.34, -.34), (-.34, -.34)):
        qy, qx = np.clip((Y * s + jy).astype(int), 0, h - 1), np.clip((X * s + jx).astype(int), 0, w - 1)
        ty, tx = np.clip(Y + fy[qy, qx] / s, 0, H - 1).astype(int), np.clip(X + fx[qy, qx] / s, 0, W - 1).astype(int)
        acc += np.where(hole[ty, tx][:, None], low[Y, X], img[ty, tx].astype(np.float32))
    out[Y, X] = acc / 5
    k = max(1.2, 1.4 / s)
    out[Y, X] += (cv2.GaussianBlur(low, (0, 0), k) - cv2.GaussianBlur(np.where(hole[..., None], out, low), (0, 0), k))[Y, X] * .8
    soft = cv2.GaussianBlur(hole.astype(np.float32), (0, 0), 1.1)[..., None]
    return np.clip(img * (1 - soft) + out * soft, 0, 255).astype(np.uint8)
