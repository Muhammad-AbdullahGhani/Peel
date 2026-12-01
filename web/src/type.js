// Real type: font loading, font matching against the original lettering, and setting text (Urdu included).
const files = import.meta.glob(
  '/node_modules/@fontsource/{alfa-slab-one,bebas-neue,anton,oswald,roboto-slab,zilla-slab,archivo-black,montserrat,league-gothic,rokkitt,bree-serif,roboto-condensed,arvo,bevan,ultra,graduate,barlow-condensed,poppins,teko,fjalla-one,passion-one,squada-one,bungee,syne,unbounded,space-grotesk,dm-serif-display,playfair-display,big-shoulders-display,outfit,noto-nastaliq-urdu,gulzar,noto-naskh-arabic,lalezar,cairo,noto-kufi-arabic}/files/*-{latin,arabic}-{300,400,600,700,800,900}-normal.woff2',
  { query: '?url', import: 'default' },
);
import balooLatin from '@fontsource-variable/baloo-bhaijaan-2/files/baloo-bhaijaan-2-latin-wght-normal.woff2?url';
import balooArabic from '@fontsource-variable/baloo-bhaijaan-2/files/baloo-bhaijaan-2-arabic-wght-normal.woff2?url';
const LIST = [
  ['outfit', 300], ['outfit', 400], ['outfit', 600], ['syne', 800], ['unbounded', 700], ['space-grotesk', 700], ['dm-serif-display', 400], ['playfair-display', 700], ['big-shoulders-display', 800],
  ['alfa-slab-one', 400], ['bebas-neue', 400], ['anton', 400], ['oswald', 700], ['roboto-slab', 700], ['roboto-slab', 900], ['zilla-slab', 700], ['archivo-black', 400], ['montserrat', 700], ['montserrat', 900],
  ['league-gothic', 400], ['rokkitt', 700], ['rokkitt', 900], ['bree-serif', 400], ['roboto-condensed', 700], ['roboto-condensed', 900], ['arvo', 700], ['bevan', 400], ['ultra', 400], ['graduate', 400],
  ['barlow-condensed', 700], ['barlow-condensed', 900], ['poppins', 700], ['teko', 700], ['fjalla-one', 400], ['passion-one', 700], ['squada-one', 400], ['bungee', 400],
];
const URDU = [['noto-nastaliq-urdu', 700, 'Nastaliq style'], ['gulzar', 400, 'Gulzar'], ['noto-naskh-arabic', 700, 'Naskh style'], ['lalezar', 400, 'Lalezar'], ['cairo', 900, 'Cairo black'], ['noto-kufi-arabic', 900, 'Kufi black']];
const title = (s) => s.replace(/(^|-)(\w)/g, (_, a, b) => (a ? ' ' : '') + b.toUpperCase());

export const FONTS = LIST.map(([f, w]) => ({ id: `${f}-${w}`, label: `${title(f)}${w === 900 ? ' black' : w === 800 ? ' heavy' : w === 700 ? ' bold' : w === 600 ? ' semibold' : w === 300 ? ' light' : ''}` }));
FONTS.unshift({ id: 'baloo-800', label: 'Baloo heavy' });
const baloo = async () => {
  for (const [u, unicodeRange] of [[balooLatin, 'U+0020-00FF'], [balooArabic, 'U+0600-06FF, U+FB50-FDFF, U+FE70-FEFF']]) document.fonts.add(await new FontFace('baloo-800', `url(${u})`, { weight: '400 800', unicodeRange }).load());
  return 'baloo-800';
};
export const URDU_FONTS = URDU.map(([f, w, label]) => ({ id: `${f}-${w}`, label }));
const pending = new Map();

export function loadFont(id) {
  if (id === 'baloo-800') { if (!pending.has(id)) pending.set(id, baloo()); return pending.get(id); }
  if (!pending.has(id)) {
    const weight = id.match(/\d+$/)[0], f = id.slice(0, -weight.length - 1);
    const sub = URDU.some((u) => u[0] === f) ? 'arabic' : 'latin';
    const get = files[`/node_modules/@fontsource/${f}/files/${f}-${sub}-${weight}-normal.woff2`];
    const add = async (g) => document.fonts.add(await new FontFace(id, `url(${await g()})`).load());
    // Urdu families also load their Latin letters, so "Rs 999" inside an Urdu line still has a font.
    const latin = sub === 'arabic' && files[`/node_modules/@fontsource/${f}/files/${f}-latin-${weight}-normal.woff2`];
    pending.set(id, (get ? add(get) : Promise.reject(new Error(`Missing font ${id}`))).then(() => latin && addRange(id, latin)).then(() => id));
  }
  return pending.get(id);
}
async function addRange(id, get) {
  document.fonts.add(await new FontFace(id, `url(${await get()})`, { unicodeRange: 'U+0020-007E, U+00A0-00FF' }).load());
}

export const isUrdu = (s) => /[؀-ۿ]/.test(s);

export const face = (px, f) => `${f === 'baloo-800' ? '800 ' : ''}${px}px "${f}"`;
const CW = 1200, CH = 220, cache = new Map();
function tight(text, font) {
  const key = `${font}|${text}`;
  if (cache.has(key)) return cache.get(key);
  const c = new OffscreenCanvas(CW, CH), g = c.getContext('2d', { willReadFrequently: true });
  let size = 100; g.font = face(size, font);
  const w = g.measureText(text).width; if (w > CW - 40) { size *= (CW - 40) / w; g.font = face(size, font); }
  g.fillText(text, 20, 150);
  const d = g.getImageData(0, 0, CW, CH).data; let x0 = CW, x1 = 0, y0 = CH, y1 = 0;
  for (let y = 0; y < CH; y++) for (let x = 0; x < CW; x++) if (d[(y * CW + x) * 4 + 3] > 120) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  const t = { c, size, x0, y0, w: Math.max(1, x1 - x0 + 1), h: Math.max(1, y1 - y0 + 1) };
  if (cache.size > 400) cache.clear();
  cache.set(key, t);
  return t;
}
function grid(img, x, y, w, h, ch) {
  const c = new OffscreenCanvas(320, 64), g = c.getContext('2d'); g.drawImage(img, x, y, w, h, 0, 0, 320, 64);
  const d = g.getImageData(0, 0, 320, 64).data, o = new Uint8Array(320 * 64);
  for (let i = 0; i < o.length; i++) o[i] = d[i * 4 + ch] > 127 ? 1 : 0;
  return o;
}

// Compare letter shapes only: the original's ink and each candidate font are stretched onto one small grid.
export async function matchFont(text, maskUrl) {
  const im = new Image(); im.src = maskUrl; await im.decode();
  const slant = readSlant(im), ref = grid(slant ? unslant(im, slant) : im, 0, 0, im.width, im.height, 0);
  let best = { font: 'oswald-700', score: -1, stretch: 1 };
  for (const { id } of FONTS) {
    try { await loadFont(id); } catch { continue; }
    const t = tight(text, id), b = grid(t.c, t.x0, t.y0, t.w, t.h, 3); let i = 0, u = 0;
    for (let k = 0; k < b.length; k++) { i += b[k] & ref[k]; u += b[k] | ref[k]; }
    const stretch = im.width / im.height / (t.w / t.h), score = i / u - Math.abs(Math.log(stretch)) * 0.06;
    if (score > best.score) best = { font: id, score, stretch };
  }
  return { ...best, italic: slant > 0 };
}
// Upright letters line up into tall columns. Lean the mask back step by step: the lean that gives the sharpest columns is the slant.
function unslant(im, k) { const c = new OffscreenCanvas(im.width, im.height), g = c.getContext('2d'); g.fillStyle = '#000'; g.fillRect(0, 0, c.width, c.height); g.setTransform(1, 0, k, 1, -k * im.height / 2, 0); g.drawImage(im, 0, 0); return c; }
export function readSlant(im) {
  const h = 60, w = Math.max(20, Math.min(900, Math.round((im.width / im.height) * h))), s = new OffscreenCanvas(w, h); s.getContext('2d').drawImage(im, 0, 0, w, h);
  const sharp = (k) => { const d = unslant(s, k).getContext('2d').getImageData(0, 0, w, h).data, col = new Float32Array(w); for (let i = 0; i < w * h; i++) if (d[i * 4] > 127) col[i % w]++; let e = 0; for (let x = 1; x < w; x++) e += (col[x] - col[x - 1]) ** 2; return e; };
  const base = sharp(0); let best = 0, top = base; for (let k = 0.1; k <= 0.36; k += 0.02) { const e = sharp(k); if (e > top) { top = e; best = k; } }
  return best >= 0.12 && top > base * 1.22 ? best : 0;
}

// Outlined lettering, the flex painter's favourite: stroke first, fill on top.
function draw(g, it, x, y, h) {
  if (it.italic) g.transform(1, 0, -0.21, 1, 0.21 * y, 0);
  if (it.stroke) { g.strokeStyle = it.stroke; g.lineWidth = h * (it.sw || 0.1) * 2; g.lineJoin = 'round'; g.strokeText(it.text, x, y); }
  if (it.bold) { g.strokeStyle = it.color; g.lineWidth = h * 0.055; g.lineJoin = 'round'; g.strokeText(it.text, x, y); }
  g.fillText(it.text, x, y);
}

// Draws one item into its own box. Latin keeps the original's cap height and stretch; Urdu fits its natural shape.
export function setType(g, it) {
  const [x, y, w, h] = it.box;
  if (!it.text.trim()) return;
  g.save(); g.fillStyle = it.color;
  if (isUrdu(it.text)) {
    g.direction = 'rtl'; g.textAlign = 'center'; g.font = face(200, it.font);
    const m = g.measureText(it.text), th = m.actualBoundingBoxAscent + m.actualBoundingBoxDescent;
    const tw = m.actualBoundingBoxLeft + m.actualBoundingBoxRight;
    const s = Math.min(w / tw, h / th);
    g.font = face(200 * s, it.font);
    const n = g.measureText(it.text), nw = n.actualBoundingBoxLeft + n.actualBoundingBoxRight;
    const left = it.align === 'left' ? x : it.align === 'right' ? x + w - nw : x + (w - nw) / 2;
    draw(g, it, left + n.actualBoundingBoxLeft, y + (h + n.actualBoundingBoxAscent - n.actualBoundingBoxDescent) / 2, h);
  } else if (it.cap) {
    // Optical setting: the box is the height of the capitals, so every line of a headline keeps one size.
    g.direction = 'ltr'; g.font = face(200, it.font); const k = g.measureText('H').actualBoundingBoxAscent / 200; let px = h / k;
    const set = (v) => { g.font = face(v, it.font); g.letterSpacing = `${((it.track || 0) * v).toFixed(2)}px`; return g.measureText(it.text).width - (it.track || 0) * v; };
    const tw = set(px); if (tw > w * 1.04) { px *= (w * 1.04) / tw; set(px); }
    const nw = set(px), dx = it.align === 'center' ? (w - nw) / 2 : it.align === 'right' ? w - nw : 0;
    draw(g, it, x + dx, y + h, px * k);
  } else {
    g.direction = 'ltr';
    const t = tight(it.text, it.font), sy = h / t.h;
    let sx = sy * Math.min(1.3, Math.max(0.7, it.stretch || 1)), k = 1;
    if (t.w * sx > w) { const fit = w / (t.w * sx); sx *= fit; if (fit < 0.7) k = Math.max(fit / 0.7, 0.05); } // squeeze a little, then shrink
    const dx = it.align === 'center' ? (w - t.w * sx) / 2 : it.align === 'right' ? w - t.w * sx : 0;
    g.translate(x + dx, y + (h - h * k) / 2); g.scale((sx * t.size) / 100, (sy * k * t.size) / 100);
    g.font = face(100, it.font); draw(g, it, ((20 - t.x0) * 100) / t.size, ((150 - t.y0) * 100) / t.size, (t.h * 100) / t.size);
  }
  g.restore();
}
