import { loadFont, setType } from '../type.js';
import { loadArt } from './layouts.js';

export const ready = (spec) => Promise.all([...new Set(spec.texts.map((t) => t.font))].map(loadFont).concat(spec.art ? loadArt(spec.art) : []));

// Draws a design, or just some of its parts, at any size.
export function paint(spec, g, scale = 1, parts = 'bst') {
  g.save(); g.scale(scale, scale); g.imageSmoothingQuality = 'high';
  if (parts.includes('b')) spec.bg(g);
  if (parts.includes('s')) for (const s of spec.shapes) s.draw(g);
  if (parts.includes('t')) for (const t of spec.texts) setType(g, t);
  g.restore();
}
export async function toCanvas(spec, width, parts = 'bst') {
  await ready(spec);
  const k = width / spec.w, c = document.createElement('canvas'); c.width = Math.round(spec.w * k); c.height = Math.round(spec.h * k);
  paint(spec, c.getContext('2d'), k, parts);
  return c;
}
