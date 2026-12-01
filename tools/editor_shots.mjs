// Screenshots of every editor step, desktop and phone, plus undo and redo. Needs the server on 8080. Usage: node tools/editor_shots.mjs <outDir>
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';

const require = createRequire(new URL('../web/package.json', import.meta.url));
const { chromium, devices } = require('playwright-core');
const out = process.argv[2] || '.artifacts/editor_shots', U = 'http://127.0.0.1:8080/app.html'; mkdirSync(out, { recursive: true });
const b = await chromium.launch({ channel: 'chrome', args: ['--use-angle=d3d11', '--enable-gpu'] }); let bad = 0; const ok = (n, v, i = '') => { if (!v) bad++; console.log(v ? 'ok  ' : 'FAIL', n, i); };
for (const [name, o, sample] of [['d', { viewport: { width: 1440, height: 900 } }, 'gallery'], ['p', (({ defaultBrowserType, ...d }) => d)(devices['Pixel 7']), 'studio']]) {
  const c = await b.newContext({ ...o, serviceWorkers: 'block' }), p = await c.newPage(), errs = []; p.setDefaultTimeout(60000); p.on('pageerror', (e) => errs.push(e.message)); p.on('console', (m) => m.type() === 'error' && errs.push(m.text()));
  const idle = () => p.waitForFunction(() => window.__app && !document.body.matches('.busy, .moving') && !window.__app.S.busy), shot = async (n) => { await p.waitForTimeout(500); await p.screenshot({ path: `${out}/${name}-${n}.png` }); };
  await p.route('**/api/brain', (route) => route.fulfill({ json: { claude: false } })); await p.goto(U); await idle(); await shot('1start'); await p.click(`[data-sample*=${sample}]`); await p.waitForSelector('[data-step=corners]'); await idle(); await shot('2frame');
  await p.click('#peel'); await p.waitForSelector('[data-step=edit]'); await idle(); await shot('3edit'); const read = await p.evaluate(() => window.__app.S.items.filter((i) => i.kind === 'text').map((i) => i.read)); console.log('    read:', read.join(' | '));
  const it = await p.evaluate(() => window.__app.S.items.filter((i) => i.kind === 'text').sort((a, b) => b.box[3] - a.box[3])[0].id); await p.evaluate((id) => window.__app.select(id), it); await p.waitForTimeout(2500); await shot('4style');
  const old = await p.evaluate((id) => window.__app.byId(id).text, it); await p.locator(`[data-id="${it}"] textarea`).fill('Brand new'); await p.waitForTimeout(900); await p.click('#undo'); await p.waitForTimeout(400); const u = await p.evaluate((id) => window.__app.byId(id).text, it); await p.click('#redo'); await p.waitForTimeout(500); const r = await p.evaluate((id) => window.__app.byId(id).text, it); ok(`${name} undo and redo`, u === old && r === 'Brand new', `${old} > ${u} > ${r}`);
  await p.click('[data-tray=objects]'); await shot('5insert'); await p.click('[data-tray=back]'); await p.click('[data-b=gradient]'); await shot('6back'); await p.click('[data-b=original]'); await p.click('[data-tray=advice]'); await p.waitForTimeout(3500); await shot('7advice'); console.log('    advice:', (await p.locator('#advice b').allTextContents()).join(' / '));
  await p.fill('#tell-in', 'make the headline pink'); await p.click('#tell button'); await p.waitForTimeout(900); ok(`${name} tell it what to change`, /pink/.test(await p.textContent('#told')), await p.textContent('#told')); await p.click('#back'); await p.waitForSelector('[data-step=result]'); await idle(); await shot('8result');
  ok(`${name} no sideways scroll`, await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth)); ok(`${name} no errors`, !errs.length, errs.join(' | ')); await c.close();
}
console.log(bad ? `${bad} problems` : 'all good'); await b.close();

process.exitCode = bad ? 1 : 0;
