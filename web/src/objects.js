// Things you can put on a poster: shapes, icons and pictures. Also the new backgrounds.
import { ICON_PATHS } from './design/layouts.js';
import { setType } from './type.js';

const poly = (g, pts, x, y, w, h) => { g.beginPath(); pts.forEach(([a, b], i) => (i ? g.lineTo(x + a * w, y + b * h) : g.moveTo(x + a * w, y + b * h))); g.closePath(); g.fill(); };
export const SHAPES = {
  Box: (g, x, y, w, h) => g.fillRect(x, y, w, h),
  'Round box': (g, x, y, w, h) => { g.beginPath(); g.roundRect(x, y, w, h, Math.min(w, h) * 0.24); g.fill(); },
  Circle: (g, x, y, w, h) => { g.beginPath(); g.ellipse(x + w / 2, y + h / 2, w / 2, h / 2, 0, 0, 7); g.fill(); },
  Burst: (g, x, y, w, h) => poly(g, Array.from({ length: 36 }, (_, i) => { const a = (i / 36) * Math.PI * 2, r = i % 2 ? 0.41 : 0.5; return [0.5 + Math.cos(a) * r, 0.5 + Math.sin(a) * r]; }), x, y, w, h),
  Arrow: (g, x, y, w, h) => poly(g, [[0, 0.28], [0.58, 0.28], [0.58, 0], [1, 0.5], [0.58, 1], [0.58, 0.72], [0, 0.72]], x, y, w, h),
  Ribbon: (g, x, y, w, h) => poly(g, [[0, 0], [1, 0], [0.94, 0.5], [1, 1], [0, 1], [0.06, 0.5]], x, y, w, h),
  Star: (g, x, y, w, h) => poly(g, Array.from({ length: 10 }, (_, i) => { const a = -Math.PI / 2 + (i / 10) * Math.PI * 2, r = i % 2 ? 0.21 : 0.5; return [0.5 + Math.cos(a) * r, 0.5 + Math.sin(a) * r]; }), x, y, w, h),
  Frame: (g, x, y, w, h) => { const t = Math.min(w, h) * 0.08; g.beginPath(); g.rect(x, y, w, h); g.rect(x + t, y + t, w - 2 * t, h - 2 * t); g.fill('evenodd'); },
};
export const ICONS = Object.keys(ICON_PATHS);

export function drawItem(g, it) {
  if (it.kind === 'text') return setType(g, it);
  const [x, y, w, h] = it.box; g.save(); g.fillStyle = it.color;
  if (it.type === 'shape') (SHAPES[it.name] || SHAPES.Box)(g, x, y, w, h);
  else if (it.type === 'icon') { g.translate(x, y); g.scale(w / 256, h / 256); g.fill(new Path2D(ICON_PATHS[it.name])); } else if (it.img) { g.imageSmoothingQuality = 'high'; g.drawImage(it.img, x, y, w, h); }
  g.restore();
}

// Background: { type: 'original' | 'color' | 'gradient' | 'image', a, b, angle, img }
export function paintBack(g, b, W, H) {
  if (b.type === 'image' && b.img) { const s = Math.max(W / b.img.width, H / b.img.height), w = b.img.width * s, h = b.img.height * s; g.imageSmoothingQuality = 'high'; g.drawImage(b.img, (W - w) / 2, (H - h) / 2, w, h); return; }
  if (b.type === 'gradient') { const t = ((b.angle - 90) * Math.PI) / 180, r = (Math.abs(W * Math.cos(t)) + Math.abs(H * Math.sin(t))) / 2, k = g.createLinearGradient(W / 2 - Math.cos(t) * r, H / 2 - Math.sin(t) * r, W / 2 + Math.cos(t) * r, H / 2 + Math.sin(t) * r); k.addColorStop(0, b.a); k.addColorStop(1, b.b); g.fillStyle = k; } else g.fillStyle = b.a;
  g.fillRect(0, 0, W, H);
}
