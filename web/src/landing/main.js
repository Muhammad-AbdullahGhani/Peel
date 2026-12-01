import '@fontsource-variable/outfit';
import './style.css';
import * as THREE from 'three';
import walls from '../../public/walls/walls.json';
import { ARTS, readBrief, tidy } from '../design/brief.js';
import { compose, layoutsFor, prep } from '../design/layouts.js';
import { paint, ready, toCanvas } from '../design/render.js';
import { fill } from '../icons.js';
import { Wall } from './wall.js';

const $ = (s) => document.querySelector(s), $$ = (s) => [...document.querySelectorAll(s)];
const calm = matchMedia('(prefers-reduced-motion: reduce)');
const hosted = import.meta.env.MODE === 'landing';
fill();
if (!hosted) {
  $$('[data-editor]').forEach((link) => { link.href = link.dataset.editor; link.textContent = link.dataset.localLabel; });
}

// Clipboard is an enhancement: the visible commands can always be selected.
$$('[data-copy]').forEach((button) => button.addEventListener('click', async () => {
  const code = document.getElementById(button.dataset.copy);
  try {
    await navigator.clipboard.writeText(code.textContent);
    $('#copy-status').textContent = 'Command copied.';
    button.textContent = 'Copied';
    setTimeout(() => { button.textContent = 'Copy'; }, 1800);
  } catch {
    const selection = window.getSelection(), range = document.createRange();
    range.selectNodeContents(code); selection.removeAllRanges(); selection.addRange(range);
    $('#copy-status').textContent = 'Command selected. Use your browser’s Copy command.';
  }
}));

// ---------- hero ----------
const COPY = { bloom: ['Harbour Gallery', 'Night bloom', 'An exhibition of living light', '14-30 June'], planet: ['Fjord Film Week', 'See it big', 'New films, every night', '3-9 May'], glass: ['Nova One', 'Hear the quiet', 'Wireless, weightless, yours', '$249'], silk: ['Maison Ilo', 'Wear it soft', 'The new collection', 'In store now'], tide: ['Halden Run Club', 'Find your pace', 'All levels welcome', 'Every Sunday'] };
const ORDER = ['bloom', 'planet', 'glass', 'tide', 'silk'];
async function hero() {
  const load = (u, srgb) => new THREE.TextureLoader().loadAsync(u).then((t) => { if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t; });
  const [photo, light] = await Promise.all([load('/walls/hero.jpg', true), load('/walls/hero-light.png'), prep('bloom')]);
  const cv = $('#wall'), wall = new Wall(cv, walls.hero, { photo, light }), input = $('#say'), sheets = {};
  const draw = (a, text) => { const [name, head, sub, date] = COPY[a], s = compose('cover', tidy({ name, headline: (text || head).slice(0, 40), sub, date, price: '', link: '', art: a }), walls.hero.ratio), c = sheets[a] ||= Object.assign(document.createElement('canvas'), { width: s.w, height: s.h }); paint(s, c.getContext('2d')); return c; };
  let at = 0;
  const name = (k = 0) => ORDER[(at + k) % ORDER.length], under = () => { const n = name(1); if (!sheets[n]) { const c = sheets[n] = document.createElement('canvas'); c.width = 1600; c.height = 1000; c.getContext('2d').fillRect(0, 0, 1600, 1000); } return sheets[n]; };
  const mark = () => $$('#arts button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.a === name())));
  const put = () => { wall.set(sheets[name()], under()); mark(); };
  draw('bloom'); put();
  // The other artworks load after the first one is on screen.
  (async () => { for (const a of ORDER.slice(1)) { await prep(a); draw(a, a === name() ? input.value.trim() : ''); put(); } })().catch(() => {});
  input.value = ''; input.addEventListener('input', () => { draw(name(), input.value.trim()); wall.touch(); });
  for (const a of ORDER) { const b = document.createElement('button'); b.type = 'button'; b.dataset.a = a; b.setAttribute('aria-label', `${COPY[a][0]} artwork`); b.innerHTML = `<img src="/art/${a}-s.jpg" alt="">`; b.addEventListener('click', async () => { await prep(a); at = ORDER.indexOf(a); draw(a, input.value.trim()); put(); rest(); }); $('#arts').append(b); } mark();

  const H = 1 / wall.ratio, HOME = new THREE.Vector2(1, 0), idle = new THREE.Vector2(0.93, 0.05);
  function rest() { wall.held = false; wall.pos.copy(HOME); wall.vel.set(0, 0); wall.goal.copy(calm.matches ? HOME : idle); wall.dirty = true; }
  function off() {
    if (wall.leaving) return; const next = () => { const was = name(); at = (at + 1) % ORDER.length; if (input.value) { input.value = ''; draw(was); } put(); rest(); wall.leaving = false; };
    wall.leaving = true; if (calm.matches) return next();
    wall.held = false; wall.k = 46; wall.d = 11; wall.goal.set(-1.35, H * 1.5); const t0 = performance.now();
    const wait = () => { if (wall.pos.x < -1.12 || performance.now() - t0 > 1600) { wall.k = 170; wall.d = 20; next(); } else requestAnimationFrame(wait); }; requestAnimationFrame(wait);
  }
  $('#peel').addEventListener('click', off);
  const inCorner = (p) => p.x > 0.74 && p.x < 1.03 && p.y > -0.04 && p.y < H * 0.5;
  cv.addEventListener('pointermove', (e) => { if (wall.held) { wall.goal.copy(wall.toBanner(e.clientX, e.clientY)).add(wall.grab); wall.dirty = true; return; } if (wall.leaving) return; const near = inCorner(wall.toBanner(e.clientX, e.clientY)); cv.style.cursor = near ? 'grab' : ''; if (!calm.matches) { wall.goal.copy(near ? new THREE.Vector2(0.85, 0.11) : idle); wall.dirty = true; } });
  cv.addEventListener('pointerdown', (e) => { if (wall.leaving || wall.held || !inCorner(wall.toBanner(e.clientX, e.clientY))) return; cv.setPointerCapture(e.pointerId); wall.held = true; wall.grab = wall.pos.clone().sub(wall.toBanner(e.clientX, e.clientY)).multiplyScalar(0.6); cv.style.cursor = 'grabbing'; });
  const drop = () => { if (!wall.held) return; wall.held = false; cv.style.cursor = ''; if (wall.pos.x < 0.42 || wall.vel.x < -1.6) off(); else { wall.goal.copy(calm.matches ? HOME : idle); wall.dirty = true; } };
  cv.addEventListener('pointerup', drop); cv.addEventListener('pointercancel', drop); rest();
  let last = 0, seen = true; new IntersectionObserver(([e]) => { seen = e.isIntersecting; wall.dirty = true; }).observe(cv); new ResizeObserver(() => wall.size()).observe(cv);
  const loop = (t) => { requestAnimationFrame(loop); if (seen && !document.hidden) wall.frame((t - last) / 1000 || 0.016); last = t; }; requestAnimationFrame(loop);
  $('.hero').classList.add('up'); window.__wall = wall;
}

// ---------- layer stack ----------
async function stack() {
  const box = $('#stack'), in3 = box.firstElementChild; let built = false, yaw = -34, pitch = 14, gy = -34, gp = 14, open = 0, goal = 0.7, raf = 0, grab = null;
  const draw = () => { in3.style.transform = `rotateX(${pitch.toFixed(2)}deg) rotateY(${yaw.toFixed(2)}deg)`; const W = in3.clientWidth, L = in3.children, n = L.length; for (let i = 0; i < n; i++) L[i].style.transform = `translateZ(${((i - (n - 1) / 2) * W * 0.13 * open).toFixed(1)}px)`; };
  const tick = () => { const k = calm.matches ? 1 : 0.11; yaw += (gy - yaw) * k; pitch += (gp - pitch) * k; open += (goal - open) * (calm.matches ? 1 : 0.07); draw(); raf = Math.abs(gy - yaw) + Math.abs(gp - pitch) > 0.05 || Math.abs(goal - open) > 0.002 ? requestAnimationFrame(tick) : 0; };
  const wake = () => { if (!raf && built) raf = requestAnimationFrame(tick); };
  new IntersectionObserver(async ([e], o) => {
    if (!e.isIntersecting) return; o.disconnect(); await prep('glass');
    const s = compose('word', tidy({ name: 'Nova One', headline: 'Hear the quiet', sub: 'Wireless, weightless, yours', date: 'From $249', price: '', link: 'nova.studio', art: 'glass' }), 1.6, 1400), of = (o2) => toCanvas({ ...s, shapes: [], texts: [], bg: () => {}, ...o2 }, 1100), head = s.texts.filter((t) => t.id.startsWith('head')), rest = s.texts.filter((t) => !t.id.startsWith('head'));
    in3.replaceChildren(...await Promise.all([of({ bg: s.bg }), of({ shapes: s.shapes }), ...head.map((t) => of({ texts: [t] })), of({ texts: rest })])); built = true; wake();
  }, { rootMargin: '-12% 0px' }).observe(box);
  $('#open').addEventListener('input', (e) => { goal = e.target.value / 100; wake(); });
  box.addEventListener('pointerdown', (e) => { grab = [e.clientX, e.clientY, gy, gp]; box.setPointerCapture(e.pointerId); });
  box.addEventListener('pointermove', (e) => { if (!grab) return; gy = Math.max(-68, Math.min(68, grab[2] + (e.clientX - grab[0]) * 0.22)); gp = Math.max(-34, Math.min(38, grab[3] - (e.clientY - grab[1]) * 0.16)); wake(); });
  for (const n of ['pointerup', 'pointercancel']) box.addEventListener(n, () => { grab = null; });
  new ResizeObserver(draw).observe(box);
}

// ---------- design from a sentence ----------
const brain = hosted ? Promise.resolve({ claude: false }) : fetch('/api/brain').then((r) => r.json()).catch(() => ({ claude: false }));
async function read(text) { if ((await brain).claude) { try { const r = await fetch('/api/brief', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text }) }); if (r.ok) return tidy(await r.json()); } catch { /* offline reader below */ } } return tidy(readBrief(text)); }
function design() {
  const form = $('#brief'), ta = $('#want'), out = $('#proofs'), note = $('#taken'); let run = 0;
  const make = async (text) => {
    const me = ++run, size = form.elements.size.value, t0 = performance.now(); form.classList.add('busy');
    try {
      const b = await read(text); await prep(b.art); if (me !== run) return;
      const r = walls[size].ratio, specs = layoutsFor(b, r).slice(0, 3).map((id) => compose(id, b, r)); await Promise.all(specs.map(ready)); if (me !== run) return;
      out.dataset.size = size; out.replaceChildren(...specs.map((s, i) => {
        const c = document.createElement('canvas'), k = (size === 'gallery' ? 640 : i ? 800 : 1400) / s.w;
        c.width = Math.round(s.w * k); c.height = Math.round(s.h * k); paint(s, c.getContext('2d'), k);
        const f = document.createElement('button'); f.type = 'button'; f.className = 'card'; f.style.setProperty('--i', i);
        f.setAttribute('aria-label', `${hosted ? 'Download' : 'Open'} design ${i + 1} for ${b.name}${hosted ? ' as PNG' : ' in the editor'}`);
        f.append(c, Object.assign(document.createElement('span'), { textContent: hosted ? 'Download PNG' : 'Open in editor' }));
        f.addEventListener('click', () => {
          if (hosted) {
            c.toBlob((blob) => {
              if (!blob) { note.textContent = 'Could not download this preview. Please try again.'; return; }
              const a = document.createElement('a'), url = URL.createObjectURL(blob);
              a.href = url; a.download = `peel-design-${i + 1}.png`; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
              note.textContent = 'PNG downloaded. Run the local app to work with editable layers.';
            }, 'image/png');
            return;
          }
          sessionStorage.setItem('peel-design', JSON.stringify({ brief: b, layout: s.id, wall: size })); location.href = '/app.html?open=design';
        });
        return f;
      }));
      window.__printMs = Math.round(performance.now() - t0); window.__brief = b;
      note.textContent = hosted ? 'Made in your browser with the built-in reader. Select a design to download a PNG.' : b.source === 'claude' ? 'Written by Claude. Pick one to edit it.' : 'Pick one to edit it. Every word stays text.';
    } catch (e) { note.textContent = e.message; } finally { if (me === run) form.classList.remove('busy'); }
  };
  form.addEventListener('submit', (e) => { e.preventDefault(); const t = ta.value.trim(); if (t.length < 2) { ta.focus(); note.textContent = 'Describe the poster first.'; return; } make(t.slice(0, 600)); if (innerWidth < 821) out.scrollIntoView({ behavior: calm.matches ? 'auto' : 'smooth', block: 'start' }); });
  $$('[name=size]').forEach((r) => r.addEventListener('change', () => make(ta.value.trim() || ta.placeholder))); ta.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); form.requestSubmit(); } });
  new IntersectionObserver(([e], o) => { if (e.isIntersecting) { o.disconnect(); if (!run) make(ta.value.trim() || ta.placeholder); } }, { rootMargin: '200px 0px' }).observe(form);
}

// ---------- compare, footer glow ----------
const wipe = $('#wipe'), range = $('#wipe input'); range.addEventListener('input', () => wipe.style.setProperty('--x', `${range.value}%`));
const foot = $('footer'), glow = $('.glow'); let fx = 0, fy = 0, tx = 0, ty = 0, fr = 0;
const drift = () => { fx += (tx - fx) * 0.09; fy += (ty - fy) * 0.09; glow.style.transform = `translate(${fx.toFixed(1)}px, ${fy.toFixed(1)}px)`; fr = Math.abs(tx - fx) + Math.abs(ty - fy) > 0.5 ? requestAnimationFrame(drift) : 0; };
if (!calm.matches && matchMedia('(hover: hover) and (pointer: fine)').matches) foot.addEventListener('pointermove', (e) => { const b = foot.getBoundingClientRect(); if (!fx) { fx = foot.clientWidth * 0.78; fy = 60; } tx = e.clientX - b.left; ty = e.clientY - b.top; if (!fr) fr = requestAnimationFrame(drift); });

hero().catch((e) => { console.error(e); $('.hero').classList.add('up'); });
stack(); design();
if (!hosted && 'serviceWorker' in navigator && location.port !== '5173') navigator.serviceWorker.register('/sw.js').catch(() => {});
