"""Design recommendations for posters and outdoor advertising: measured from the pixels and from the attention network, each with a fix."""
import re

import cv2
import numpy as np

import segment

SWATCHES = ['#ffffff', '#15121d', '#e9e0ff', '#2b0f3a', '#ffd9ea']


def rgb(h):
    h = str(h).lstrip('#')
    return np.array([int(h[i:i + 2], 16) for i in (0, 2, 4)], float) if re.fullmatch('[0-9a-fA-F]{6}', h) else np.zeros(3)


def lum(c):
    c = np.asarray(c, float) / 255
    c = np.where(c <= .03928, c / 12.92, ((c + .055) / 1.055) ** 2.4)
    return float(c @ (.2126, .7152, .0722))


def contrast(a, b):
    x, y = sorted((lum(a), lum(b)))
    return (y + .05) / (x + .05)


def advise(base, items, height_ft=3.0):
    """`base` is the poster without lettering; `items` are the live text lines. Returns advice, most useful first."""
    H, W = base.shape[:2]
    live = [i for i in items if i['text'].strip()]
    out = []
    if not live:
        return [dict(kind='empty', title='There is no text on it', why='A poster needs at least one line people can read.', ops=[])]
    for i in live:
        x, y, w, h = i['box']
        x0, y0, x1, y1 = int(max(0, x)), int(max(0, y)), int(min(W, x + w)), int(min(H, y + h))
        px = base[y0:max(y0 + 1, y1), x0:max(x0 + 1, x1)].reshape(-1, 3)[:, ::-1].astype(float)
        i['bg'] = np.median(px, 0) if len(px) else np.array([128., 128, 128])
        outline = rgb(i['stroke']) if i.get('stroke') else None
        i['cr'] = max(contrast(rgb(i['color']), i['bg']), min(contrast(rgb(i['color']), outline), contrast(outline, i['bg']) * 1.6) if outline is not None else 0)
    name = lambda i: f'"{i["text"][:26]}"'  # noqa: E731

    for i in sorted(live, key=lambda i: i['cr']):  # readable colours
        if i['cr'] < 3:
            best = max(SWATCHES, key=lambda s: contrast(rgb(s), i['bg']))
            out.append(dict(kind='contrast', rank=10 - i['cr'], title=f'{name(i)} is hard to see', why=f'Its contrast with the background is {i["cr"]:.1f} to 1. Outdoors it should be 3 or more.', ops=[dict(id=i['id'], color=best)]))
    # Reading distance: one inch of letter height is readable from about ten feet.
    for i in live:
        lines_h = i['box'][3] * (.55 if re.search('[؀-ۿ]', i['text']) else 1)
        inch = lines_h / H * height_ft * 12
        i['feet'] = inch * 10
        if i['feet'] < 12 and len(i['text']) > 2:
            x, y, w, h = i['box']
            k = min(12.5 / max(i['feet'], .5), 1.8, (W * .97) / w)
            nw, nh = w * k, h * k
            out.append(dict(kind='distance', rank=6 - i['feet'] / 4, title=f'{name(i)} is too small to read from a distance', why=f'On a {height_ft:g} ft tall poster its letters are {inch:.1f} in high, readable from about {i["feet"]:.0f} ft.', ops=[dict(id=i['id'], box=[min(max(x - (nw - w) / 2, W * .015), W * .985 - nw), min(max(y - (nh - h) / 2, 0), H - nh), nw, nh])] if k > 1.05 else []))
    # One clear headline.
    top = sorted(live, key=lambda i: -i['box'][3])
    if len(top) > 2 and not str(top[0]['id']).startswith('head') and top[0]['box'][3] < 1.2 * top[1]['box'][3]:
        out.append(dict(kind='hierarchy', rank=3.5, title='Two lines are shouting at once', why=f'{name(top[0])} and {name(top[1])} are nearly the same height, so neither wins. Make the second smaller.', ops=[dict(id=top[1]['id'], scale=.78)]))
    # Margins: frames and trims eat the edge of a poster.
    for i in live:
        x, y, w, h = i['box']
        mx, my = W * .015, H * .025
        nx, ny = min(max(x, mx), max(W - mx - w, 0)), min(max(y, my), max(H - my - h, 0))
        if abs(nx - x) > W * .006 or abs(ny - y) > H * .01:
            out.append(dict(kind='margin', rank=4.5, title=f'{name(i)} is too near the edge', why='Frames, trims and folds hide the outer strip of a poster.', ops=[dict(id=i['id'], box=[nx, ny, w, h])]))
    # Overlaps.
    for n, a in enumerate(live):
        for b in live[n + 1:]:
            ax, ay, aw, ah = a['box']
            bx, by, bw, bh = b['box']
            ox, oy = min(ax + aw, bx + bw) - max(ax, bx), min(ay + ah, by + bh) - max(ay, by)
            if ox > 0 and oy > 0 and ox * oy > .3 * min(aw * ah, bw * bh):
                s = a if aw * ah < bw * bh else b
                out.append(dict(kind='overlap', rank=7, title=f'{name(a)} and {name(b)} overlap', why='One of them covers the other. Make the smaller one shrink, or drag it clear.', ops=[dict(id=s['id'], scale=.72)]))
    words = sum(len(i['text'].split()) for i in live)
    if words > 24:
        out.append(dict(kind='crowded', rank=3, title=f'{words} words is a lot for a poster', why='People pass in a few seconds and read about seven words. Hide the lines that matter least.', ops=[]))
    fonts = {}
    for i in live:
        if i.get('font') and not re.search('[؀-ۿ]', i['text']):
            fonts.setdefault(i['font'], []).append(i)
    if len(fonts) > 3:
        keep = max(fonts, key=lambda f: sum(i['box'][2] * i['box'][3] for i in fonts[f]))
        odd = min(fonts, key=lambda f: sum(i['box'][2] * i['box'][3] for i in fonts[f]))
        out.append(dict(kind='fonts', rank=2, title=f'{len(fonts)} different fonts', why='Two or three look deliberate. More look like an accident.', ops=[dict(id=i['id'], font=keep) for i in fonts[odd]]))
    # Where does the eye go? Ask the attention network to look at the poster as it stands.
    page = base.copy()
    for i in live:
        x, y, w, h = [int(v) for v in i['box']]
        k = max(2, int(h * .16))
        for r in range(max(0, y), min(H, y + h), k * 2):  # stand-in for letter strokes, in the line's own colour
            cv2.rectangle(page, (max(0, x), r), (min(W, x + w), min(H, r + k)), tuple(float(v) for v in rgb(i['color'])[::-1]), -1)
    s = segment.saliency(page)
    for i in live:
        x, y, w, h = [int(max(0, v)) for v in i['box']]
        i['sal'] = float(s[y:y + h, x:x + w].mean()) if s[y:y + h, x:x + w].size else 0
    first = max(live, key=lambda i: i['sal'])
    key = next((i for i in live if re.search(r'\brs\b|\d\s*%|\boff\b|sale|offer|deal', i['text'], re.I)), top[0])
    if key is not first and key['sal'] < .45 * first['sal']:
        out.append(dict(kind='attention', rank=5, title=f'The eye skips {name(key)}', why=f'The attention network looks at {name(first)} first. Your offer should win.', ops=[dict(id=key['id'], scale=1.18)]))
    if not any(re.search(r'\d{3}[\s-]?\d{4}|\.[a-z]{2,6}\b|@|\d{1,2}\s?(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)|(?:mon|tues|wednes|thurs|fri|satur|sun)day', i['text'], re.I) for i in live):
        out.append(dict(kind='contact', rank=1, title='No way to get in touch', why='There is no date, web address or phone number. Add one if people need to act.', ops=[], add='phone'))
    return [{k: v for k, v in o.items() if k != 'rank'} for o in sorted(out, key=lambda o: -o.get('rank', 0))][:8]
