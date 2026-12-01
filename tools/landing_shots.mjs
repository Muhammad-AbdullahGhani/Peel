// Screenshots and checks of the landing page, desktop and phone. Needs the server on 8080. Usage: node tools/landing_shots.mjs <outDir>
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';

const require = createRequire(new URL('../web/package.json', import.meta.url));
const { chromium, devices } = require('playwright-core');
const out = process.argv[2] || '.artifacts/landing_shots', U = 'http://127.0.0.1:8080/'; mkdirSync(out, { recursive: true });
const b = await chromium.launch({ channel: 'chrome', args: ['--use-angle=d3d11', '--enable-gpu'] });
const { defaultBrowserType, ...phone } = devices['Pixel 7']; let bad = 0; const ok = (n, v, i = '') => { if (!v) bad++; console.log(v ? 'ok  ' : 'FAIL', n, i); };
for (const [name, o] of [['desk', { viewport: { width: 1440, height: 900 } }], ['wide', { viewport: { width: 1920, height: 1080 } }], ['phone', phone]]) {
  const c = await b.newContext({ ...o, serviceWorkers: 'block' }), p = await c.newPage(), errs = []; p.on('pageerror', (e) => errs.push(e.message)); p.on('console', (m) => m.type() === 'error' && errs.push(m.text())); p.on('response', (r) => r.status() >= 400 && errs.push(`${r.status()} ${r.url()}`));
  await p.goto(U); await p.waitForFunction(() => window.__wall, null, { timeout: 30000 }); await p.waitForTimeout(2600); await p.screenshot({ path: `${out}/${name}-0.png` });
  if (name !== 'wide') {
    await p.fill('#say', 'Open until midnight'); await p.waitForTimeout(400); await p.screenshot({ path: `${out}/${name}-type.png` }); const top = await p.evaluate(() => document.querySelector('#arts [aria-pressed=true]').dataset.a);
    if (name === 'desk') { const [x, y] = await p.evaluate(() => window.__wall.toScreen(0.93, 0.05)), [x2, y2] = await p.evaluate(() => window.__wall.toScreen(0.6, 0.26)); await p.mouse.move(x, y); await p.waitForTimeout(400); await p.mouse.down(); await p.mouse.move(x2, y2, { steps: 14 }); await p.waitForTimeout(350); await p.screenshot({ path: `${out}/${name}-peel.png` }); await p.mouse.up(); await p.waitForTimeout(500); }
    await p.click('#peel'); await p.waitForFunction((t) => !window.__wall.leaving && document.querySelector('#arts [aria-pressed=true]').dataset.a !== t, top, { timeout: 8000 }).catch(() => {}); ok(`${name} peeling shows the next poster`, await p.evaluate((t) => document.querySelector('#arts [aria-pressed=true]').dataset.a !== t, top));
  }
  const secs = ['#editor', '#layers', '#design', '#tools', '.proof', 'footer']; for (const [i, s] of secs.entries()) { await p.locator(s).scrollIntoViewIfNeeded(); await p.evaluate((s) => document.querySelector(s).scrollIntoView({ behavior: 'instant', block: 'start' }), s); await p.waitForTimeout(1500); if (name !== 'wide' || i === 2) await p.screenshot({ path: `${out}/${name}-${i + 1}.png` }); }
  if (name === 'desk') { for (const [t, size] of [['Running club called Halden, every Sunday', 'gallery'], ['Coffee roaster Northlight Coffee opening Friday, northlight.co', 'billboard']]) { await p.fill('#want', t); await p.locator(`[value=${size}]`).check({ force: true }); await p.waitForTimeout(1500); await p.evaluate(() => document.querySelector('#design').scrollIntoView({ behavior: 'instant' })); await p.screenshot({ path: `${out}/${name}-design-${size}.png` }); ok(`${name} three ${size} designs`, await p.locator('#proofs .card').count() === 3, `${await p.evaluate(() => window.__printMs)} ms`); } await p.evaluate(() => window.scrollTo(0, 0)); }
  ok(`${name} no sideways scroll`, await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth)); ok(`${name} no errors`, !errs.length, errs.slice(0, 4).join(' | ')); await c.close();
}
console.log(bad ? `${bad} problems` : 'all good'); await b.close();

process.exitCode = bad ? 1 : 0;
