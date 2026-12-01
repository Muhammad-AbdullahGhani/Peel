import '@fontsource-variable/outfit';
import './style.css';
import { Camera } from './camera.js';
import { Corners } from './corners.js';
import { fill, icon } from './icons.js';
import { ICONS, SHAPES, drawItem, paintBack } from './objects.js';
import { Stage } from './stage.js';
import { FONTS, URDU_FONTS, isUrdu, loadFont, matchFont, readSlant } from './type.js';
import WALLS from '../public/walls/walls.json';
import { ARTS, readChanges, tidy } from './design/brief.js';
import { compose, loadArt, prep } from './design/layouts.js';
import { ready, toCanvas } from './design/render.js';

const $ = (s) => document.querySelector(s), $$ = (s) => [...document.querySelectorAll(s)];
fill();
const stage = new Stage($('#stage')), corners = new Corners($('#corners'));
const freshBack = () => ({ type: 'original', a: '#4a2a86', b: '#ff7fb4', angle: 135, img: null, art: null });
const S = { photo: null, guess: 0, poster: null, items: [], sel: null, tool: null, undo: [], redo: [], result: null, busy: false, back: freshBack() };

// ---------- plumbing ----------
async function api(path, body, json) {
  let r;
  try { r = await fetch(path, { method: 'POST', body: json ? JSON.stringify(body) : body, headers: json ? { 'Content-Type': 'application/json' } : undefined }); } catch { throw new Error('The editor’s local server is not running. Start it and try again.'); }
  const d = await r.json().catch(() => null);
  if (!r.ok) throw new Error(typeof d?.detail === 'string' ? d.detail : 'Something went wrong on the server. Try again.');
  return d;
}
function show(step) { document.body.dataset.step = step; if (step !== 'start') requestAnimationFrame(() => { corners.draw(); stage.size(); }); }
let sayT;
function say(msg, bad) { const t = $('#toast'); t.textContent = msg; t.className = bad ? 'on bad' : 'on'; clearTimeout(sayT); sayT = setTimeout(() => { t.className = ''; }, bad ? 7000 : 3500); }
async function working(msg, fn) {
  if (S.busy) return;
  S.busy = true; $('#busy span').textContent = msg; document.body.classList.add('busy');
  try { return await fn(); } catch (e) { console.warn(e); say(e.message, true); } finally { S.busy = false; document.body.classList.remove('busy'); }
}
async function moving(fn) { document.body.classList.remove('busy'); document.body.classList.add('moving'); try { await fn(); } finally { document.body.classList.remove('moving'); } }
const frames = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const ic = (n) => el('i', { innerHTML: icon(n) });

// ---------- photo ----------
const openFile = (f, hint) => f && working('Looking for the poster', async () => {
  const fd = new FormData(); fd.append('file', f); if (hint) fd.append('hint', JSON.stringify(hint));
  S.photo = await api('/api/photo', fd); S.guess = 0; show('corners'); corners.set(S.photo, S.photo.guesses[0]);
  $('#next-guess').hidden = S.photo.guesses.length < 2;
});
for (const id of ['#file', '#camera']) $(id).addEventListener('change', (e) => { openFile(e.target.files[0]); e.target.value = ''; });
const camera = new Camera($('#cam'), (f, q) => openFile(f, q));
$('#live').addEventListener('click', async () => { if (!camera.can) return $('#camera').click(); try { await camera.open(); } catch (e) { say(e.message, true); } });
addEventListener('dragover', (e) => { e.preventDefault(); document.body.classList.add('dropping'); });
addEventListener('dragleave', (e) => { if (!e.relatedTarget) document.body.classList.remove('dropping'); });
addEventListener('drop', (e) => { e.preventDefault(); document.body.classList.remove('dropping'); openFile(e.dataTransfer.files[0]); });
addEventListener('paste', (e) => { const f = [...(e.clipboardData?.files || [])].find((x) => x.type.startsWith('image/')); if (f) openFile(f); });
$$('[data-sample]').forEach((b) => b.addEventListener('click', async () => { const r = await fetch(b.dataset.sample).catch(() => null); if (!r?.ok) return say('That sample could not be loaded.', true); openFile(new File([await r.blob()], 'sample.jpg', { type: 'image/jpeg' })); }));
$('.restart').addEventListener('click', () => { if (S.busy) return; stage.live = false; stage.dispose(); S.items = []; S.poster = null; show('start'); });

// ---------- frame ----------
corners.onchange = (ok) => { $('#peel').disabled = !ok; $('#corner-help').textContent = ok ? 'Drag the corners, the sides, or the whole frame.' : 'The corners cross over. Drag them back into a four-sided shape.'; };
$('#next-guess').addEventListener('click', () => { S.guess = (S.guess + 1) % S.photo.guesses.length; corners.set(S.photo, S.photo.guesses[S.guess]); });
$('#peel').addEventListener('click', () => working('Reading the poster and separating its layers', async () => {
  S.spec = null; S.poster = await api(`/api/${S.photo.id}/open`, { quad: corners.q }, true);
  S.items = [...S.poster.texts.map(textItem), ...S.poster.shapes.map((s) => ({ ...s, kind: 'shape', hidden: false, changed: false }))];
  begin(); show('edit'); await frames(); await stage.load(S.photo, S.poster, S.items); autoStyle(); list(); await moving(() => stage.peelOff()); stage.settle();
}));

// ---------- items ----------
function textItem(t) { const sure = t.conf >= 0.8; return { ...t, kind: 'text', text: sure ? t.text : '', read: t.text, sure, box: [...t.box], home: [...t.box], color: t.ink, font: null, stretch: 1, align: 'left', hidden: false, changed: false, isNew: false }; }
function begin() { S.undo = []; S.redo = []; S.sel = null; S.result = null; S.back = freshBack(); $('#told').textContent = 'What should change?'; setTool(null); tray('style'); }
// Automatic style: match every confident line's font, weight and slant quietly in the background.
const match = (it) => (it.matching ||= matchFont(it.read, it.mask).then((m) => { it.match = m; if (!it.changed) it.italic = m.italic; }, () => {}));
async function autoStyle() { const poster = S.poster; for (const it of S.items.filter((i) => i.kind === 'text' && i.sure && i.mask)) { if (S.poster !== poster) return; await match(it); if (S.sel === it.id) inspect(); } }
const byId = (id) => S.items.find((i) => i.id === id);
const snap = () => ({ back: { ...S.back }, items: S.items.map(({ id, text, box, color, font, align, hidden, changed, stretch, bold, italic, dead, front }) => ({ id, text, box: box && [...box], color, font, align, hidden, changed, stretch, bold: !!bold, italic: !!italic, dead: !!dead, front: !!front })) });
let lastSnap = 0;
const arrows = () => { $('#undo').disabled = !S.undo.length; $('#redo').disabled = !S.redo.length; };
function remember(force) { const t = Date.now(); if (force || t - lastSnap > 900) { S.undo.push(snap()); if (S.undo.length > 60) S.undo.shift(); S.redo = []; } lastSnap = t; arrows(); }
function restore({ items: was, back }) {
  if (JSON.stringify({ ...back, img: 0 }) !== JSON.stringify({ ...S.back, img: 0 }) || back.img !== S.back.img) { S.back = back; showBack(); }
  for (const it of S.items.filter((i) => i.marked && !was.some((w) => w.id === i.id)).reverse()) { drop(it); working('Undoing', async () => { const r = await api(`/api/${S.photo.id}/unmark`, { id: it.id }, true); await stage.setBase(r.base); for (const g of it.took || []) { S.items.push(g); await stage.addLayer(g); } list(); }); }
  for (const it of S.items) { const o = was.find((w) => w.id === it.id); if (o) Object.assign(it, o); else if (it.isNew) it.dead = it.hidden = true; paint(it); }
  lastSnap = 0; if (S.sel && (!byId(S.sel) || byId(S.sel).dead)) select(null); list(); inspect(); arrows();
}
$('#undo').addEventListener('click', () => { if (!S.undo.length) return; const now = snap(), to = S.undo.pop(), server = S.items.some((i) => i.marked && !to.items.some((w) => w.id === i.id)); if (!server) S.redo.push(now); restore(to); });
$('#redo').addEventListener('click', () => { if (!S.redo.length) return; S.undo.push(snap()); restore(S.redo.pop()); });
function drop(it) { stage.removeLayer(it.id); S.items = S.items.filter((x) => x !== it); if (S.sel === it.id) select(null); }
const kill = (it) => { it.dead = it.hidden = true; paint(it); if (S.sel === it.id) select(null); list(); };

async function ensureFont(it) {
  // Matching takes a moment and the text may change meanwhile, so decide the font only afterwards.
  const rtl = (f) => URDU_FONTS.some((x) => x.id === f);
  if (it.sure && it.mask) match(it);
  if (!isUrdu(it.text)) await it.matching;
  if (isUrdu(it.text)) { if (!rtl(it.font)) { it.latinFont = it.font; it.font = URDU_FONTS[2].id; } } else if (!it.font || rtl(it.font)) { it.font = it.latinFont && !rtl(it.latinFont) ? it.latinFont : it.match?.font || 'outfit-600'; it.stretch = it.match && it.font === it.match.font ? it.match.stretch : 1; }
  await loadFont(it.font);
}
async function paint(it) {
  if (it.kind === 'text' && it.changed && it.text.trim()) { try { await ensureFont(it); } catch (e) { say(e.message, true); } }
  stage.refresh(it, drawItem);
  const row = $(`#items [data-id="${it.id}"]`); if (row) mark(row, it);
}
function change(it, patch, force) { remember(force); Object.assign(it, patch); it.changed = true; return paint(it); }

// ---------- layers panel ----------
function select(id, focus, keep) {
  S.sel = stage.selected = id;
  $$('#items li').forEach((li) => { const on = li.dataset.id === id; li.classList.toggle('on', on); if (on) { li.scrollIntoView({ block: 'nearest' }); if (focus) li.querySelector('textarea')?.focus({ preventScroll: true }); } });
  if (id && !keep) tray('style'); inspect();
}
const grow = (t) => { t.style.height = 'auto'; t.style.height = `${t.scrollHeight}px`; };
function mark(li, it) {
  li.classList.toggle('changed', !!it.changed); li.classList.toggle('hidden', it.hidden);
  const n = li.querySelector('.note'); if (n) n.textContent = it.isNew ? '' : !it.sure && !it.text.trim() ? 'Could not read this. Type it.' : it.kind === 'text' && it.conf < 0.93 && !it.changed ? 'Check this reading.' : '';
  const b = li.querySelector('.eye'); if (b) { b.innerHTML = icon(it.hidden ? 'eye-slash' : 'eye'); b.setAttribute('aria-label', it.hidden ? 'Show layer' : 'Hide layer'); }
}
function thumb(draw, w, h) { const c = el('canvas', { width: w * 2, height: h * 2 }), g = c.getContext('2d'); g.scale(2, 2); draw(g); c.style.cssText = `width:${w}px;height:${h}px`; return c; }
const fitBox = ([, , w, h], W, H) => { const k = Math.min((W * 0.74) / w, (H * 0.74) / h); return [(W - w * k) / 2, (H - h * k) / 2, w * k, h * k]; };
function list() {
  const live = S.items.filter((i) => !i.dead), texts = live.filter((i) => i.kind === 'text').sort((a, b) => a.home[1] - b.home[1]), shapes = live.filter((i) => i.kind === 'shape'), objects = live.filter((i) => i.kind === 'object');
  const row = (it, i) => {
    const li = el('li'); li.dataset.id = it.id; const chip = el('span', { className: 'chip' }); li.append(chip);
    if (it.kind === 'text') {
      chip.append(ic('text-t')); const t = el('textarea', { value: it.text, rows: 1, spellcheck: false, placeholder: it.isNew ? 'Type your text' : it.sure ? 'Removed' : 'Type the text' }); t.setAttribute('aria-label', it.read ? `Text: ${it.read}` : 'Text');
      t.addEventListener('focus', () => select(it.id)); t.addEventListener('input', () => { t.value = t.value.replace(/\n/g, ' '); grow(t); const rtl = isUrdu(it.text); change(it, { text: t.value }).then(() => { if (rtl !== isUrdu(it.text)) inspect(); }); });
      li.append(el('div', {}, t, el('span', { className: 'note' })));
    } else { chip.append(it.kind === 'object' ? thumb((g) => drawItem(g, { ...it, box: fitBox(it.box, 36, 36) }), 36, 36) : el('img', { src: it.cut, alt: '' })); li.append(el('button', { className: 'name', onclick: () => select(it.id) }, it.kind === 'object' ? it.label : it.subject ? 'Main picture' : `Shape ${i + 1}`)); }
    li.append(el('button', { className: 'eye', onclick: async () => { remember(true); it.hidden = !it.hidden; await paint(it); } })); mark(li, it);
    return li;
  };
  $('#items').replaceChildren(...texts.map(row), ...(objects.length ? [el('li', { className: 'head', textContent: 'Added' })] : []), ...objects.map(row), ...(shapes.length ? [el('li', { className: 'head', textContent: 'Artwork' })] : []), ...shapes.map(row));
  $$('#items textarea').forEach(grow); $('#empty').hidden = texts.length > 0; arrows();
  $$('#items li').forEach((li) => li.classList.toggle('on', li.dataset.id === S.sel));
}

// ---------- inspector ----------
const INKS = ['#ffffff', '#15121d', '#9b7bff', '#ff7fb4', '#7fe0d6', '#ffb28c', '#4f7dff'];
function fonts(sel, it) { const F = isUrdu(it.text) ? URDU_FONTS : FONTS; sel.replaceChildren(...F.map((f) => el('option', { value: f.id, textContent: f.label + (it.match?.font === f.id ? ' (matched)' : '') }))); sel.value = it.font || ''; }
const scaled = (it, a, b = a) => { const [x, y, w, h] = it.box; return [x + (w * (1 - a)) / 2, y + (h * (1 - b)) / 2, w * a, h * b]; };
function inspect() {
  const it = S.sel && byId(S.sel), box = $('#style'); $('#nosel').hidden = !!it && it.kind !== 'shape'; if (!it || it.kind === 'shape') { box.replaceChildren(); $('#nosel').textContent = it ? 'This is part of the original artwork. Hide it with the eye in Layers.' : 'Select a layer to change its type, colour and size.'; return; }
  const colour = el('input', { type: 'color', value: it.color }); colour.setAttribute('aria-label', 'Colour'); colour.addEventListener('input', () => change(it, { color: colour.value })); colour.addEventListener('change', list);
  const sw = el('div', { className: 'swatches full' }, ...INKS.map((c) => { const b = el('button', { onclick: () => { change(it, { color: c }, true); colour.value = c; list(); } }); b.style.background = c; b.setAttribute('aria-label', `Colour ${c}`); return b; })), col = el('label', { className: 'field full' }, 'Colour', colour);
  const size = el('input', { type: 'number', min: 6, max: 2000, value: Math.round(it.box[3]) }); size.setAttribute('aria-label', 'Size'); size.addEventListener('change', () => { const k = Math.min(Math.max(+size.value || it.box[3], 6), 2000) / it.box[3]; change(it, { box: scaled(it, k) }, true); });
  const steps = el('div', { className: 'seg full' }, ...[['Smaller', 1 / 1.1], ['Larger', 1.1]].map(([t, k]) => el('button', { textContent: t, onclick: () => { change(it, { box: scaled(it, k) }); size.value = Math.round(it.box[3]); } })));
  if (it.kind === 'text') {
    const f = el('select', { className: 'full' }); f.setAttribute('aria-label', 'Font'); fonts(f, it); if (!it.font) ensureFont(it).then(() => { if (S.sel === it.id) fonts(f, it); }).catch(() => {});
    f.addEventListener('change', () => change(it, { font: f.value, stretch: it.match?.font === f.value ? it.match.stretch : 1 }, true));
    const tog = (k, label, i) => { const b = el('button', { onclick: () => { change(it, { [k]: !it[k] }, true); b.setAttribute('aria-pressed', String(!!it[k])); } }, ic(i)); b.setAttribute('aria-pressed', String(!!it[k])); b.setAttribute('aria-label', label); return b; };
    const al = el('div', { className: 'seg' }, ...['left', 'center', 'right'].map((k) => { const b = el('button', { onclick: () => { change(it, { align: k }, true); [...al.children].forEach((x) => x.setAttribute('aria-pressed', String(x === b))); } }, ic(`text-align-${k}`)); b.setAttribute('aria-pressed', String(it.align === k)); b.setAttribute('aria-label', `Align ${k}`); return b; }));
    const reset = el('button', { className: 'wide full', onclick: () => { remember(true); if (it.isNew) return kill(it); Object.assign(it, { text: it.sure ? it.read : '', box: [...it.home], color: it.ink, align: 'left', hidden: false, changed: false, font: it.match?.font ?? null, stretch: it.match?.stretch ?? 1, bold: false, italic: !!it.match?.italic, ...it.base }); paint(it); list(); inspect(); } }, ic(it.isNew ? 'trash' : 'arrow-counter-clockwise'), it.isNew ? 'Delete' : 'Reset');
    box.replaceChildren(el('div', { className: 'ctl' }, f, el('div', { className: 'seg' }, tog('bold', 'Bold', 'text-b'), tog('italic', 'Italic', 'text-italic')), al, el('label', { className: 'field full' }, 'Size', el('span', { className: 'unit' }, size, 'px')), steps, col, sw, reset)); return;
  }
  const layer = el('div', { className: 'seg full' }, ...[['Behind text', false], ['In front', true]].map(([t, v]) => { const b = el('button', { textContent: t, onclick: () => { change(it, { front: v }, true); [...layer.children].forEach((x) => x.setAttribute('aria-pressed', String(x === b))); } }); b.setAttribute('aria-pressed', String(!!it.front === v)); return b; }));
  const prop = it.type === 'shape' ? el('div', { className: 'seg full' }, el('button', { textContent: 'Wider', onclick: () => change(it, { box: scaled(it, 1.1, 1) }) }), el('button', { textContent: 'Taller', onclick: () => change(it, { box: scaled(it, 1, 1.1) }) })) : '';
  const cut = it.type === 'image' && !it.cutDone ? el('button', { className: 'wide full', onclick: () => working('Cutting out the picture', async () => { const im = await cutout(it.file); remember(true); Object.assign(it, { img: im, cutDone: true, box: keepShape(it.box, im) }); await paint(it); list(); inspect(); }) }, ic('scan'), 'Remove its background') : '';
  box.replaceChildren(el('div', { className: 'ctl' }, ...(it.type === 'image' ? [] : [col, sw]), steps, prop, layer, cut, el('button', { className: 'wide full', onclick: () => { remember(true); kill(it); } }, ic('trash'), 'Delete')));
}

// Black or white, whichever reads better on this part of the poster.
function readable([x, y, w, h]) { const c = new OffscreenCanvas(8, 8), g = c.getContext('2d'); g.drawImage(stage.baseMesh.material.map.image, x, y, w, h, 0, 0, 8, 8); const d = g.getImageData(0, 0, 8, 8).data; let l = 0; for (let i = 0; i < 256; i += 4) l += d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114; return l / 64 > 140 ? '#15121d' : '#ffffff'; }

// ---------- canvas tools ----------
function setTool(t) {
  S.tool = t && S.tool !== t ? t : null; for (const k of ['mark', 'add']) $(`#${k}`).setAttribute('aria-pressed', String(S.tool === k)); $('#select').setAttribute('aria-pressed', String(!S.tool)); document.body.classList.toggle('drawing', !!S.tool);
  if (S.poster && stage.group) { stage.face(!!S.tool); stage.tween('open', S.tool ? 0 : 1, 0.5); } if (S.tool) say(S.tool === 'mark' ? 'Draw a box around the text that was missed.' : 'Draw a box where the new text should go.');
}
$('#select').addEventListener('click', () => setTool(null)); $('#mark').addEventListener('click', () => setTool('mark')); $('#add').addEventListener('click', () => setTool('add'));
$('#spread').addEventListener('input', (e) => { stage.spread = e.target.value / 100; });
$('#front').addEventListener('click', () => { const flat = stage.tYaw !== 0; stage.face(flat); $('#front span').textContent = flat ? 'Tilt' : 'Face on'; });
$('#boxes').addEventListener('click', (e) => { stage.boxes = !stage.boxes; e.currentTarget.setAttribute('aria-pressed', String(stage.boxes)); });

let g = null; const cv = $('#stage'), band = $('#band');
cv.addEventListener('pointerdown', (e) => {
  if (document.body.dataset.step !== 'edit' || S.busy || document.body.classList.contains('moving')) return;
  cv.setPointerCapture(e.pointerId);
  if (S.tool) { const p = stage.at(e); g = p && { mode: 'band', a: p }; return; }
  if (S.sel && stage.onHandle(e)) { const it = byId(S.sel); g = { mode: 'size', it, box: [...it.box] }; return; }
  const id = stage.pick(e);
  if (id) { select(id); const it = byId(id); g = { mode: 'move', it, a: stage.at(e, id), box: [...(it.box || it.area)], x: e.clientX, y: e.clientY }; } else { select(null); g = { mode: 'orbit', x: e.clientX, y: e.clientY, yaw: stage.tYaw, pitch: stage.tPitch }; }
});
cv.addEventListener('pointermove', (e) => {
  if (!g) { if (document.body.dataset.step === 'edit' && e.pointerType === 'mouse') { stage.hover = S.tool ? null : stage.pick(e); cv.style.cursor = S.tool ? 'crosshair' : S.sel && stage.onHandle(e) ? 'nwse-resize' : stage.hover ? 'move' : 'grab'; } return; }
  if (g.mode === 'orbit') { stage.tYaw = Math.max(-1.1, Math.min(1.1, g.yaw + (e.clientX - g.x) * 0.006)); stage.tPitch = Math.max(-0.7, Math.min(0.7, g.pitch + (e.clientY - g.y) * 0.005)); }
  if (g.mode === 'size') {
    if (!g.on) { remember(true); lastSnap = Date.now() + 1e5; g.on = true; }
    const p = stage.at(e, g.it.id); if (!p) return; const [x, y, w, h] = g.box; let nw = Math.max(12, p[0] - x), nh = Math.max(12, p[1] - y);
    if (g.it.kind === 'text' || g.it.type !== 'shape') { const k = Math.max(nw / w, nh / h, 12 / Math.max(w, h)); nw = w * k; nh = h * k; }
    change(g.it, { box: [x, y, nw, nh] }); return;
  }
  if (g.mode === 'move' && g.it.kind !== 'shape') {
    if (!g.on && Math.hypot(e.clientX - g.x, e.clientY - g.y) < 5) return;
    if (!g.on) { if (g.it.kind === 'text' && !g.it.text.trim()) return; remember(true); lastSnap = Date.now() + 1e5; g.on = true; }
    const p = stage.at(e, g.it.id); if (p) change(g.it, { box: [g.box[0] + p[0] - g.a[0], g.box[1] + p[1] - g.a[1], g.box[2], g.box[3]] });
  }
  if (g.mode === 'band') { const p = stage.at(e); if (!p) return; g.b = p; const [x0, y0] = stage.screen(...g.a), [x1, y1] = stage.screen(...p); Object.assign(band.style, { display: 'block', left: `${Math.min(x0, x1)}px`, top: `${Math.min(y0, y1)}px`, width: `${Math.abs(x1 - x0)}px`, height: `${Math.abs(y1 - y0)}px` }); }
});
async function endDrag() {
  const d = g; g = null; band.style.display = 'none'; if (d?.on) { lastSnap = 0; inspect(); }
  if (d?.mode !== 'band' || !d.b) return;
  const box = [Math.max(0, Math.min(d.a[0], d.b[0])), Math.max(0, Math.min(d.a[1], d.b[1])), Math.abs(d.a[0] - d.b[0]), Math.abs(d.a[1] - d.b[1])];
  box[2] = Math.min(box[2], S.poster.w - box[0]); box[3] = Math.min(box[3], S.poster.h - box[1]);
  if (box[2] < 14 || box[3] < 14) return say('That box is too small. Draw a larger one.', true);
  const tool = S.tool; setTool(null); remember(true); let it;
  if (tool === 'mark') { it = await working('Reading that text', async () => { const r = await api(`/api/${S.photo.id}/mark`, { box }, true); await stage.setBase(r.base); const took = S.items.filter((i) => r.took.includes(i.id)); took.forEach(drop); return { ...textItem(r.item), marked: true, took }; }); if (!it) return; } else it = { id: `n${Date.now()}`, kind: 'text', text: '', read: '', sure: false, conf: 1, box, home: [...box], area: box, color: readable(box), font: null, stretch: 1, align: 'center', hidden: false, changed: true, isNew: true };
  S.items.push(it); await stage.addLayer(it); list(); select(it.id, true);
}
cv.addEventListener('pointerup', endDrag); cv.addEventListener('pointercancel', () => { g = null; band.style.display = 'none'; lastSnap = 0; });
addEventListener('keydown', (e) => {
  if (document.body.dataset.step !== 'edit') return; const typing = /TEXTAREA|INPUT|SELECT/.test(document.activeElement?.tagName);
  if (e.key === 'Escape') { if (S.tool) setTool(null); else select(null); }
  if ((e.ctrlKey || e.metaKey) && !typing && e.key.toLowerCase() === 'z') { e.preventDefault(); $(e.shiftKey ? '#redo' : '#undo').click(); }
  if ((e.ctrlKey || e.metaKey) && !typing && e.key.toLowerCase() === 'y') { e.preventDefault(); $('#redo').click(); }
  if (e.key === 'Delete' && !typing && S.sel) { const it = byId(S.sel); remember(true); if (it.isNew) kill(it); else { it.hidden = true; paint(it); } }
});

// ---------- apply ----------
$('#back').addEventListener('click', () => working('Printing it back into the photo', async () => {
  const edits = S.items.filter((i) => !(i.dead && i.isNew) && (i.hidden || i.changed)), newBack = S.back.type !== 'original'; if (!edits.length && !newBack) { say('Change something first, then apply it.', true); return; }
  const c = document.createElement('canvas'); c.width = S.poster.w; c.height = S.poster.h; const x = c.getContext('2d');
  for (const it of edits) if (it.kind === 'object' && !it.hidden && !it.front) drawItem(x, it);
  for (const it of edits) if (it.kind === 'text' && !it.hidden && it.text.trim()) { await ensureFont(it); drawItem(x, it); }
  for (const it of edits) if (it.kind === 'object' && !it.hidden && it.front) drawItem(x, it);
  const fd = new FormData(); fd.append('gone', JSON.stringify(edits.filter((i) => !i.isNew).map((i) => i.id))); fd.append('type', await new Promise((r) => c.toBlob(r, 'image/png')), 'type.png'); if (newBack) fd.append('backing', await backBlob(), 'back.png');
  S.result = await api(`/api/${S.photo.id}/compose`, fd); select(null); await Promise.all([stage.setFlat(S.result.flat), stage.setPhoto(S.result.after)]);
  await moving(async () => { await stage.close(); await stage.putBack(); });
  $('#before').src = S.photo.url; $('#after').src = S.result.after; await Promise.all([$('#before').decode(), $('#after').decode()]).catch(() => {});
  $('#dl-photo').href = S.result.after; $('#dl-png').href = S.result.flat; $('#dl-pdf').href = S.result.pdf; $('#dl-print').hidden = !S.spec; show('result'); frameCompare(); wipe(50);
}));
$('#edit-more').addEventListener('click', async () => { if (S.busy) return; show('edit'); await frames(); stage.size(); await moving(() => stage.peelOff()); stage.settle(); });
function wipe(v) { $('#compare').style.setProperty('--x', `${v}%`); $('#wipe').value = v; }
function frameCompare() { if (!S.photo) return; const v = $('#view'), m = v.clientWidth < 600 ? 10 : 28, s = Math.min((v.clientWidth - 2 * m) / S.photo.w, (v.clientHeight - 2 * m) / S.photo.h), w = S.photo.w * s, h = S.photo.h * s; Object.assign($('#compare').style, { width: `${w}px`, height: `${h}px`, left: `${(v.clientWidth - w) / 2}px`, top: `${(v.clientHeight - h) / 2}px` }); }
addEventListener('resize', frameCompare); $('#wipe').addEventListener('input', (e) => wipe(e.target.value));

// ---------- designs from a prompt ----------
async function openDesign() {
  const d = JSON.parse(sessionStorage.getItem('peel-design') || 'null'); if (!d || !WALLS[d.wall]) { show('start'); return; }
  await working('Setting up your design', async () => {
    const b = tidy(d.brief); await prep(b.art); const spec = compose(d.layout, b, WALLS[d.wall].ratio); await ready(spec);
    const pad = (t) => { const [x, y, w, h] = t.box, k = h * 0.55 + 6; return [x - k, y - k, w + 2 * k, h + 2 * k]; }, layer = (parts) => toCanvas(spec, spec.w, parts).then((c) => new Promise((r) => c.toBlob(r, 'image/png')));
    const [base, shapes, texts] = await Promise.all(['b', 's', 't'].map(layer)), fd = new FormData(); fd.append('wall', d.wall);
    fd.append('spec', JSON.stringify([...spec.texts.map((t) => ({ kind: 'text', id: t.id, text: t.text, box: t.box, area: pad(t), color: t.color })), ...spec.shapes.map((s) => ({ kind: 'shape', id: s.id, area: s.area }))])); fd.append('base', base, 'b.png'); fd.append('shapes', shapes, 's.png'); fd.append('texts', texts, 't.png');
    const r = await api('/api/design', fd); S.photo = r.photo; S.poster = r.poster; S.spec = spec;
    S.items = [...r.poster.texts.map((t) => { const o = spec.texts.find((x) => x.id === t.id), style = { font: o.font, color: o.color, align: o.align, stretch: 1 }; return { ...textItem(t), ...style, base: style, cap: o.cap, track: o.track, sure: true }; }), ...r.poster.shapes.map((s) => ({ ...s, kind: 'shape', hidden: false, changed: false }))];
    begin(); show('edit'); await frames(); await stage.load(S.photo, S.poster, S.items); list(); await moving(() => stage.peelOff()); stage.settle();
  });
  if (!S.poster) show('start');
}
// New designs are drawn, not photographed, so they can be exported at real print size.
$('#dl-print').addEventListener('click', () => working('Drawing the print file', async () => {
  const s = S.spec, k = 6000 / Math.max(s.w, s.h), c = document.createElement('canvas'); c.width = Math.round(s.w * k); c.height = Math.round(s.h * k); const x = c.getContext('2d'); x.scale(k, k); x.imageSmoothingQuality = 'high';
  const gone = new Set(S.items.filter((i) => i.hidden).map((i) => i.id)); if (S.back.type === 'original') s.bg(x); else paintBack(x, S.back, s.w, s.h); for (const q of s.shapes) if (!gone.has(q.id)) q.draw(x);
  for (const it of S.items) if (it.kind === 'object' && !it.hidden && !it.front) drawItem(x, it);
  for (const it of S.items) if (it.kind === 'text' && !it.hidden && it.text.trim()) { await ensureFont(it); drawItem(x, it); }
  for (const it of S.items) if (it.kind === 'object' && !it.hidden && it.front) drawItem(x, it);
  const blob = await new Promise((r) => c.toBlob(r, 'image/png')); if (!blob) throw new Error('This browser could not draw a file that large.');
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: 'poster-print.png' }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 20000);
}));

// ---------- tell it what to change ----------
const brain = fetch('/api/brain').then((r) => r.json()).catch(() => ({ claude: false }));
$('#tell').addEventListener('submit', async (e) => {
  e.preventDefault(); const t = $('#tell-in').value.trim(), out = $('#told'); if (t.length < 2 || S.busy) return; let r = null;
  if ((await brain).claude) { out.textContent = 'Claude is reading that.'; try { r = await api('/api/change', { text: t, lines: S.items.filter((i) => i.kind === 'text' && !i.hidden).map((i) => ({ id: i.id, text: i.text || i.read })) }, true); } catch { r = null; } }
  r ||= readChanges(t, S.items);
  if (!r.ops.length) { out.textContent = 'I could not work that out. Try "replace X with Y", "price $15" or "make the headline pink".'; return; }
  remember(true); lastSnap = Date.now() + 1e5;
  try { for (const o of r.ops) { const it = byId(o.id); if (!it) continue; if (o.hidden) { it.hidden = true; await paint(it); continue; } if (!it.text.trim() && it.read) it.text = it.read; const p = {}; if (typeof o.text === 'string' && o.text !== it.text) p.text = o.text.slice(0, 120); if (/^#[0-9a-f]{6}$/i.test(o.color || '')) p.color = o.color; if (o.scale) p.box = scaled(it, o.scale); if (Object.keys(p).length) await change(it, p); } } finally { lastSnap = 0; }
  list(); inspect(); out.textContent = `${r.said.join('. ')}.`; $('#tell-in').value = '';
});

// ---------- tabs ----------
function tray(name) {
  $$('[data-tray]').forEach((b) => b.setAttribute('aria-expanded', String(b.dataset.tray === name))); $$('[data-tab]').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.tab === name))); $$('#tray .scroll > div').forEach((d) => d.classList.toggle('on', d.dataset.for === name));
  if (name === 'advice') advise(); if (name === 'back') syncBack();
}
$$('[data-tray]').forEach((b) => b.addEventListener('click', () => { if (S.tool) setTool(null); tray(b.getAttribute('aria-expanded') === 'true' ? 'style' : b.dataset.tray); if (innerWidth < 861) $('#tray').scrollIntoView({ block: 'nearest' }); })); $$('[data-tab]').forEach((b) => b.addEventListener('click', () => tray(b.dataset.tab)));

// ---------- insert ----------
async function addObject(o) {
  const { w: W, h: H } = S.poster, r = o.ratio || 1, h = Math.min(H * 0.34, (W * 0.34) / r), w = h * r, n = S.items.filter((i) => i.kind === 'object').length, box = [(W - w) / 2 + ((n % 5) - 2) * W * 0.03, (H - h) / 2 + ((n % 3) - 1) * H * 0.03, w, h];
  remember(true); const it = { id: `o${Date.now()}${n}`, kind: 'object', color: '#9b7bff', hidden: false, changed: true, isNew: true, front: true, area: box, ...o, box, home: [...box] }; S.items.push(it); await stage.addLayer(it); await paint(it); list(); select(it.id, false, true);
}
for (const [name, draw] of Object.entries(SHAPES)) { const b = el('button', { title: name, onclick: () => addObject({ type: 'shape', name, label: name, ratio: { Arrow: 1.7, Ribbon: 4, Box: 1.6, 'Round box': 2.4, Frame: 1.6 }[name] || 1 }) }, thumb((x) => { x.fillStyle = '#d6cff0'; draw(x, 2, 4, 22, 18); }, 26, 26)); b.setAttribute('aria-label', `Add ${name}`); $('#shapes').append(b); }
for (const name of ICONS) { const label = name.replaceAll('-', ' '), b = el('button', { title: label, onclick: () => addObject({ type: 'icon', name, label }) }, thumb((x) => drawItem(x, { kind: 'object', type: 'icon', name, color: '#d6cff0', box: [1, 1, 24, 24] }), 26, 26)); b.setAttribute('aria-label', `Add ${label} icon`); $('#icons').append(b); }
const keepShape = ([x, y, w, h], im) => { const r = im.width / im.height, a = w * h, nh = Math.sqrt(a / r), nw = nh * r; return [x + (w - nw) / 2, y + (h - nh) / 2, nw, nh]; };
async function cutout(file) { const fd = new FormData(); fd.append('file', file); let r; try { r = await fetch('/api/cutout', { method: 'POST', body: fd }); } catch { throw new Error('The editor’s local server is not running. Start it and try again.'); } if (!r.ok) throw new Error((await r.json().catch(() => null))?.detail || 'That picture could not be cut out.'); return createImageBitmap(await r.blob()); }
const bitmap = async (f) => { if (f.size > 20e6) throw new Error('That picture is over 20 MB. Try a smaller one.'); try { return await createImageBitmap(f); } catch { throw new Error('That file could not be read as a picture. Use a JPG, PNG or WebP.'); } };
$('#pic').addEventListener('change', (e) => { const f = e.target.files[0]; e.target.value = ''; if (f) working($('#piccut').checked ? 'Cutting out the picture' : 'Adding the picture', async () => { const cut = $('#piccut').checked, img = cut ? await cutout(f) : await bitmap(f); await addObject({ type: 'image', label: 'Picture', img, file: f, cutDone: cut, ratio: img.width / img.height }); }); });

// ---------- background ----------
let lightImg = null, lightFor = '';
async function showBack() {
  syncBack(); if (S.back.type === 'original' || (S.back.type === 'image' && !S.back.img)) { stage.setBack(null); return tellBack(); }
  const { w, h, light } = S.poster, c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d'); paintBack(x, S.back, w, h);
  if (lightFor !== light) { const im = new Image(); im.src = light; await im.decode().catch(() => {}); lightImg = im; lightFor = light; }
  x.globalCompositeOperation = 'multiply'; x.drawImage(lightImg, 0, 0, w, h); stage.setBack(c); tellBack();
}
let backT = 0; async function sendBack() { clearTimeout(backT); backT = 0; const id = S.photo.id, fd = new FormData(); if (S.back.type !== 'original') fd.append('file', await backBlob(), 'b.png'); await fetch(`/api/${id}/backing`, { method: 'POST', body: fd }).catch(() => {}); }
function tellBack() { clearTimeout(backT); backT = setTimeout(sendBack, 350); }
function backBlob() { const { w, h } = S.poster, c = document.createElement('canvas'); c.width = w; c.height = h; paintBack(c.getContext('2d'), S.back, w, h); return new Promise((r) => c.toBlob(r, 'image/png')); }
function syncBack() { const t = S.back.type; $$('#backkind button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.b === t))); $('#ba').value = S.back.a; $('#bb').value = S.back.b; $('#bang').value = S.back.angle; $('#ba').closest('label').hidden = t === 'original' || t === 'image'; $('#bbw').hidden = $('#bgw').hidden = t !== 'gradient'; $('#bpw').hidden = $('#artpick').hidden = t !== 'image'; $$('#artpick button').forEach((b) => b.setAttribute('aria-pressed', String(S.back.art === b.dataset.art))); }
const setBack = (p, force) => { remember(force); S.back = { ...S.back, ...p }; showBack(); };
$$('#backkind button').forEach((b) => b.addEventListener('click', async () => { if (b.dataset.b === 'image' && !S.back.img) { const img = await loadArt('silk').catch(() => null); if (img) setBack({ type: 'image', img, art: 'silk' }, true); return; } setBack({ type: b.dataset.b }, true); }));
for (const a of ARTS) { const b = el('button', { onclick: async () => { const img = await loadArt(a).catch(() => null); if (img) setBack({ type: 'image', img, art: a }, true); } }, el('img', { src: `/art/${a}-s.jpg`, alt: '' })); b.dataset.art = a; b.setAttribute('aria-label', `Artwork ${a}`); $('#artpick').append(b); }
$('#ba').addEventListener('input', (e) => setBack({ a: e.target.value })); $('#bb').addEventListener('input', (e) => setBack({ b: e.target.value })); $('#bang').addEventListener('input', (e) => setBack({ angle: +e.target.value }));
$('#bpic').addEventListener('change', (e) => { const f = e.target.files[0]; e.target.value = ''; if (f) working('Placing the picture', async () => { const img = await bitmap(f); setBack({ type: 'image', img, art: null }, true); }); });
$('#subject').addEventListener('click', () => working('Finding the main picture', async () => {
  const r = await api(`/api/${S.photo.id}/subject`, {}, true); remember(true); await stage.setBase(r.base); const took = S.items.filter((i) => r.took.includes(i.id)); took.forEach(drop);
  const it = { ...r.item, kind: 'shape', subject: true, marked: true, took, hidden: false, changed: false }; S.items.push(it); await stage.addLayer(it); list(); S.sel = stage.selected = it.id; list(); inspect(); say('Lifted. It is its own layer now.');
}));

// ---------- advice ----------
async function advise() {
  const ol = $('#advice'), poster = S.poster; ol.replaceChildren(el('li', { textContent: 'Looking at it' })); const lines = S.items.filter((i) => i.kind === 'text' && !i.hidden && (i.text || i.read).trim()); for (const i of lines) if (i.sure && i.mask) await match(i);
  if (backT) await sendBack(); // advice must measure the background that is on screen now
  let r; try { r = await api(`/api/${S.photo.id}/advice`, { feet: +$('#feet').value || 3, items: lines.map((i) => ({ id: i.id, text: i.text || i.read, box: i.box, color: i.color, stroke: i.stroke || null, font: i.font || i.match?.font || null, cap: !!i.cap })) }, true); } catch (e) { ol.replaceChildren(el('li', { textContent: e.message })); return; } if (S.poster !== poster) return;
  if (!r.advice.length) { ol.replaceChildren(el('li', { className: 'ok' }, el('b', { textContent: 'Nothing to fix' }), 'Contrast, size, margins and emphasis all measure up.')); return; }
  ol.replaceChildren(...r.advice.map((a) => { const li = el('li', {}, el('b', { textContent: a.title }), a.why); if (a.ops.length) li.append(el('br'), el('button', { textContent: 'Fix it', onclick: () => apply(a) })); else if (a.add === 'phone') li.append(el('br'), el('button', { textContent: 'Add a line', onclick: () => { tray('style'); if (S.tool !== 'add') setTool('add'); } })); return li; }));
}
async function apply(a) {
  remember(true); lastSnap = Date.now() + 1e5;
  try { for (const o of a.ops) { const it = byId(o.id); if (!it) continue; if (!it.text.trim() && it.read) it.text = it.read; const p = {}; if (o.color) p.color = o.color; if (o.box) p.box = o.box; if (o.font) { p.font = o.font; p.stretch = 1; } if (o.scale) p.box = scaled(it, o.scale); await change(it, p); } } finally { lastSnap = 0; }
  list(); advise();
}
$('#feet').addEventListener('change', advise);

if ('serviceWorker' in navigator && location.port !== '5173') navigator.serviceWorker.register('/sw.js').catch(() => {});
window.__app = { S, stage, corners, select, change, byId, camera, drawItem, readSlant, inspect };
const ask = new URLSearchParams(location.search);
if (ask.get('open') === 'design') openDesign(); else { show('start'); $$('[data-sample]').find((b) => b.dataset.sample === `/samples/${ask.get('sample')}.jpg`)?.click(); }
