// Poster layouts: one strong image, one clear headline, quiet details. Every word stays live text.
import { PALETTES } from './brief.js';
import { face, loadFont } from '../type.js';

const svgs = import.meta.glob('/node_modules/@phosphor-icons/core/assets/fill/{bowl-food,hamburger,pizza,coffee,scissors,t-shirt,device-mobile,wrench,first-aid-kit,barbell,book-open,graduation-cap,car,bicycle,house-line,storefront,cake,drop,paint-brush-broad,eyeglasses,flower,shopping-cart,dress,camera,plug,plant,tree-palm,music-notes,moon-stars,sun,heart,star,lightning,airplane-tilt,map-pin,phone,globe,instagram-logo,headphones,microphone-stage,film-slate,ticket,sparkle,arrow-right,qr-code,calendar-blank}-fill.svg', { query: '?raw', import: 'default', eager: true });
export const ICON_PATHS = Object.fromEntries(Object.entries(svgs).map(([k, v]) => [k.match(/fill\/(.+)-fill/)[1], [...v.matchAll(/ d="([^"]+)"/g)].map((m) => m[1]).join(' ')]));
export const ICONS = Object.keys(ICON_PATHS);

const arts = new Map(), art = {};
export function loadArt(name) {
  if (!arts.has(name)) arts.set(name, new Promise((ok, no) => { const im = new Image(); im.onload = () => { art[name] = im; ok(im); }; im.onerror = () => { arts.delete(name); no(new Error('The artwork could not be loaded.')); }; im.src = `/art/${name}.jpg`; }));
  return arts.get(name);
}
const UI = 'outfit-600', LIGHT = 'outfit-400', WIDE = 'unbounded-700', SYNE = 'syne-800', SERIF = 'dm-serif-display-400', TALLF = 'big-shoulders-display-800';
// Layouts measure their type, so fonts and artwork must be in place first.
export const prep = (name) => Promise.all([...[UI, LIGHT, WIDE, SYNE, SERIF, TALLF].map(loadFont), name && loadArt(name)]);

const mg = new OffscreenCanvas(8, 8).getContext('2d');
const width = (t, f, px, track = 0) => { mg.font = face(px, f); return mg.measureText(t).width + track * px * Math.max(0, t.length - 1); };
const capH = (f) => { mg.font = face(200, f); return mg.measureText('H').actualBoundingBoxAscent / 200; };
function wrap(text, n) {
  const w = text.split(' '); if (n < 2 || w.length < 2) return [text];
  let best = null; const go = (i, left, acc) => { if (left === 1) { const all = [...acc, w.slice(i).join(' ')], m = Math.max(...all.map((l) => l.length)); if (!best || m < best.m) best = { m, all }; return; } for (let j = i + 1; j <= w.length - left + 1; j++) go(j, left - 1, [...acc, w.slice(i, j).join(' ')]); };
  go(0, Math.min(n, w.length), []); return best.all;
}
// A block of headline lines at one size, as large as the space allows. y is the top of the first capital.
function block(id, text, { x, y, w, h, font, color, lead = 1.34, lines = [1, 2, 3], align = 'left', track = 0, fromBottom }) {
  const k = capH(font); let best = null;
  for (const n of lines) { const L = wrap(text, n); const px = Math.min(...L.map((l) => (w / width(l, font, 100, track)) * 100), h / (k * (1 + (L.length - 1) * lead))); if (!best || px > best.px * 1.02) best = { px, L }; }
  const cap = best.px * k, tall = cap * (1 + (best.L.length - 1) * lead), top = fromBottom ? y + h - tall : y;
  return { items: best.L.map((l, i) => ({ id: `${id}${i || ''}`, text: l, box: [x, top + i * cap * lead, w, cap], font, color, align, cap: true, track })), top, bottom: top + tall, cap };
}
const line = (id, text, x, y, w, cap, o) => ({ id, text, box: [x, y, w, cap], font: LIGHT, color: '#fff', align: 'left', cap: true, track: 0, ...o });
function cover(g, im, x, y, w, h, fx = 0.5, fy = 0.5, zoom = 1) { const s = Math.max(w / im.width, h / im.height) * zoom, sw = w / s, sh = h / s; g.drawImage(im, Math.max(0, Math.min(im.width - sw, im.width * fx - sw / 2)), Math.max(0, Math.min(im.height - sh, im.height * fy - sh / 2)), sw, sh, x, y, w, h); }
const round = (g, x, y, w, h, r, fn) => { g.save(); g.beginPath(); g.roundRect(x, y, w, h, r); g.clip(); fn(); g.restore(); };
const fade = (g, x0, y0, x1, y1, c, a, b, box) => { const k = g.createLinearGradient(x0, y0, x1, y1), hex = (v) => c + Math.round(v * 255).toString(16).padStart(2, '0'); for (let i = 0; i <= 6; i++) { const t = i / 6, e = t * t * (3 - 2 * t); k.addColorStop(t, hex(a + (b - a) * e)); } g.fillStyle = k; g.fillRect(...box); };
const meta = (b) => [b.date, b.price, b.link].filter(Boolean);
const shape = (id, x, y, w, h, draw) => ({ id, area: [Math.round(x), Math.round(y), Math.round(w), Math.round(h)], draw });

// ---------- landscape ----------
function wideCover(b, p, W, H) {
  const m = W * 0.052, B = block('head', b.headline, { x: m, y: H * 0.26, w: W * 0.58, h: H * 0.52, font: UI, color: p.on, track: -0.03, lead: 1.42, fromBottom: true }), c = H * 0.03, t = meta(b);
  return { bg: (g) => { cover(g, art[b.art], 0, 0, W, H, 0.5, 0.5); fade(g, 0, H, 0, H * 0.52, p.deep, 0.88, 0, [0, 0, W, H]); fade(g, 0, 0, W * 0.7, 0, p.deep, 0.74, 0, [0, 0, W, H]); if (b.link) fade(g, W, 0, W * 0.72, H * 0.3, p.deep, 0.55, 0, [0, 0, W, H]); }, shapes: [], texts: [line('name', b.name, m, H * 0.1, W * 0.5, c * 1.1, { font: UI, color: p.on }), ...B.items, ...(b.sub ? [line('sub', b.sub, m, H * 0.873, W * 0.48, c, { color: p.on })] : []), ...t.slice(0, 2).map((v, i, a) => line(['date', 'price'][i], v, W * 0.6, H * (a.length > 1 ? 0.806 : 0.873) + i * H * 0.067, W * 0.348, c, { color: p.on, align: 'right', font: i ? UI : LIGHT })), ...(t[2] ? [line('link', t[2], W * 0.6, H * 0.1, W * 0.348, c, { color: p.on, align: 'right' })] : [])] };
}
function wideSplit(b, p, W, H) {
  const s = W * 0.5, m = W * 0.052, B = block('head', b.headline, { x: m, y: H * 0.26, w: s - m * 1.7, h: H * 0.4, font: SERIF, color: p.ink, lead: 1.5 }), t = meta(b);
  return { bg: (g) => { g.fillStyle = p.soft; g.fillRect(0, 0, W, H); cover(g, art[b.art], s, 0, W - s, H, 0.5, 0.5); }, shapes: [], texts: [line('name', b.name, m, H * 0.1, s - m * 2, H * 0.033, { font: UI, color: p.ink }), ...B.items, ...(b.sub ? [line('sub', b.sub, m, Math.min(B.bottom + H * 0.1, H * 0.75), s - m * 1.7, H * 0.031, { color: p.ink })] : []), ...(b.price ? [line('price', b.price, m, H * 0.825, s * 0.4, H * 0.078, { font: UI, color: p.ink, track: -0.02 })] : []), ...t.filter((v) => v !== b.price).slice(0, 2).map((v, i, a) => line(['date', 'link'][i], v, b.price ? s * 0.46 : m, H * (a.length > 1 ? 0.82 : 0.873) + i * H * 0.06, s * (b.price ? 0.45 : 0.8), H * 0.03, { color: p.ink }))] };
}
function wideWord(b, p, W, H) {
  const m = W * 0.045, D = H * 0.84, cx = W * 0.72, cy = H * 0.46, B = block('head', b.headline, { x: m, y: H * 0.36, w: W - m * 2, h: H * 0.44, font: SYNE, color: p.on, lead: 1.36, track: -0.035, lines: [1, 2], fromBottom: true }), t = meta(b);
  return { bg: (g) => { const k = g.createLinearGradient(0, 0, W, H); k.addColorStop(0, p.deep); k.addColorStop(1, p.mid); g.fillStyle = k; g.fillRect(0, 0, W, H); const q = g.createRadialGradient(cx, cy, 0, cx, cy, D); q.addColorStop(0, `${p.pop}55`); q.addColorStop(1, `${p.pop}00`); g.fillStyle = q; g.fillRect(0, 0, W, H); },
    shapes: [shape('art', cx - D / 2, cy - D / 2, D, D, (g) => { g.save(); g.beginPath(); g.arc(cx, cy, D / 2, 0, 7); g.clip(); cover(g, art[b.art], cx - D / 2, cy - D / 2, D, D); fade(g, 0, cy + D / 2, 0, cy - D * 0.2, p.deep, 0.6, 0, [cx - D / 2, cy - D / 2, D, D]); g.restore(); })], texts: [line('name', b.name, m, H * 0.1, W * 0.4, H * 0.034, { font: UI, color: p.on }), ...(b.sub ? [line('sub', b.sub, m, H * 0.17, W * 0.34, H * 0.028, { color: p.on })] : []), ...B.items, ...t.map((v, i) => line(['date', 'price', 'link'][i], v, m + i * W * 0.23, H * 0.885, W * 0.22, H * 0.03, { color: p.on, font: i === 1 ? UI : LIGHT }))] };
}
function wideFrame(b, p, W, H) {
  const m = H * 0.06, aw = W * 0.5, x = aw + m * 2.2, w = W - x - m, B = block('head', b.headline, { x, y: H * 0.21, w, h: H * 0.4, font: WIDE, color: p.on, lead: 1.5, lines: [1, 2, 3, 4], track: -0.03 }), t = meta(b);
  return { bg: (g) => { const q = g.createRadialGradient(W, H, 0, W, H, W * 0.75); q.addColorStop(0, p.mid); q.addColorStop(1, p.deep); g.fillStyle = q; g.fillRect(0, 0, W, H); round(g, m, m, aw, H - 2 * m, H * 0.045, () => cover(g, art[b.art], m, m, aw, H - 2 * m)); }, shapes: [], texts: [line('name', b.name, x, H * 0.1, w, H * 0.03, { font: UI, color: p.pop }), ...B.items, ...(b.sub ? [line('sub', b.sub, x, Math.min(B.bottom + H * 0.09, H * 0.73), w, H * 0.029, { color: p.on })] : []), ...t.map((v, i) => line(['date', 'price', 'link'][i], v, x, H * (0.91 - (t.length - 1 - i) * 0.062), w, H * 0.03, { color: p.on, font: v === b.price ? UI : LIGHT }))] };
}
// ---------- portrait ----------
function tallCover(b, p, W, H) {
  const m = W * 0.075, t = meta(b), B = block('head', b.headline, { x: m, y: H * 0.4, w: W - 2 * m, h: H * 0.4, font: UI, color: p.on, track: -0.03, lead: 1.4, lines: [1, 2, 3, 4], fromBottom: true });
  return { bg: (g) => { cover(g, art[b.art], 0, 0, W, H, 0.5, 0.4); fade(g, 0, H, 0, H * 0.18, p.deep, 0.97, 0, [0, 0, W, H]); }, shapes: [], texts: [line('name', b.name, m, H * 0.055, W * 0.8, H * 0.02, { font: UI, color: p.on }), ...B.items, ...(b.sub ? [line('sub', b.sub, m, H * 0.856, W * 0.8, H * 0.0225, { color: p.on })] : []), ...t.slice(0, 2).map((v, i) => line(['date', 'price'][i], v, i ? W * 0.5 : m, H * 0.925, W * 0.5 - m, H * 0.019, { color: p.on, align: i ? 'right' : 'left', font: i ? UI : LIGHT }))] };
}
function tallFrame(b, p, W, H) {
  const m = W * 0.06, ah = H * 0.56, t = meta(b), B = block('head', b.headline, { x: m, y: m + ah + H * 0.052, w: W - 2 * m, h: H * 0.185, font: SERIF, color: p.ink, lead: 1.5, lines: [1, 2] });
  return { bg: (g) => { g.fillStyle = p.soft; g.fillRect(0, 0, W, H); round(g, m, m, W - 2 * m, ah, W * 0.04, () => cover(g, art[b.art], m, m, W - 2 * m, ah)); }, shapes: [], texts: [...B.items, ...(b.sub ? [line('sub', b.sub, m, Math.min(B.bottom + B.cap * 0.62 + H * 0.012, H * 0.885), W - 2 * m, H * 0.02, { color: p.ink })] : []), line('name', b.name, m, H * 0.94, W * 0.5, H * 0.02, { font: UI, color: p.ink }), ...(t[0] ? [line('date', t[0], W * 0.5, H * 0.94, W * 0.5 - m, H * 0.02, { color: p.ink, align: 'right', font: UI })] : [])] };
}
function tallWord(b, p, W, H) {
  const m = W * 0.07, t = meta(b), B = block('head', b.headline, { x: m, y: H * 0.12, w: W - 2 * m, h: H * 0.46, font: TALLF, color: p.on, lead: 1.16, lines: [2, 3, 4] });
  return { bg: (g) => { g.fillStyle = p.deep; g.fillRect(0, 0, W, H); cover(g, art[b.art], 0, H * 0.36, W, H * 0.64, 0.5, 0.5); fade(g, 0, H * 0.36, 0, H * 0.74, p.deep, 1, 0, [0, H * 0.35, W, H * 0.4]); fade(g, 0, H, 0, H * 0.84, p.deep, 0.75, 0, [0, H * 0.8, W, H * 0.2]); }, shapes: [], texts: [line('name', b.name, m, H * 0.055, W * 0.8, H * 0.02, { font: UI, color: p.pop }), ...B.items, ...t.slice(0, 2).map((v, i) => line(['date', 'price'][i], v, i ? W * 0.5 : m, H * 0.945, W * 0.5 - m, H * 0.021, { color: p.on, align: i ? 'right' : 'left', font: UI }))] };
}

const WIDES = { cover: wideCover, split: wideSplit, word: wideWord, frame: wideFrame }, TALLS = { tcover: tallCover, tframe: tallFrame, tword: tallWord };
export const layoutsFor = (b, ratio) => (ratio < 1 ? ['tcover', 'tframe', 'tword'] : ['cover', 'split', 'word', 'frame']);
export function compose(id, b, ratio, size = 1600) {
  const W = ratio >= 1 ? size : Math.round(size * ratio), H = ratio >= 1 ? Math.round(size / ratio) : size;
  return { id, w: W, h: H, art: b.art, ...(WIDES[id] || TALLS[id] || wideCover)(b, PALETTES[b.art] || PALETTES.planet, W, H) };
}
