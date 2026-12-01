// Takes the landing page's pictures from the real editor doing real jobs. Needs the server on 8080.
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';

const require = createRequire(new URL('../web/package.json', import.meta.url));
const { chromium } = require('playwright-core');
const out = new URL('../web/public/media/', import.meta.url); mkdirSync(out, { recursive: true });
const path = (n) => decodeURIComponent(new URL(n, out).pathname).replace(/^\/([A-Z]:)/, '$1');
const b = await chromium.launch({ channel: 'chrome', args: ['--use-angle=d3d11', '--enable-gpu'] }), p = await b.newPage({ viewport: { width: 1440, height: 860 }, deviceScaleFactor: 1.5 }), U = 'http://127.0.0.1:8080';
p.on('pageerror', (e) => console.log('pageerror', e.message)); p.setDefaultTimeout(60000);
const idle = () => p.waitForFunction(() => window.__app && !document.body.matches('.busy, .moving') && !window.__app.S.busy, null, { timeout: 90000 }), wait = (t) => p.waitForTimeout(t), shot = (n, o = {}) => p.screenshot({ path: path(n), type: 'jpeg', quality: 88, ...o });
const put = async (d) => { await p.goto(`${U}/app.html`); await p.evaluate((d) => sessionStorage.setItem('peel-design', JSON.stringify(d)), d); await p.goto(`${U}/app.html?open=design`); await p.waitForFunction(() => window.__app?.S.poster, null, { timeout: 90000 }); await idle(); await wait(700); };
const grab = async (u, n) => writeFileSync(path(n), Buffer.from(await (await p.request.get(U + u)).body()));
const box = async (s) => p.locator(s).boundingBox();

// the editor with a layer selected
await put({ wall: 'studio', layout: 'cover', brief: { name: 'Harbour Gallery', headline: 'Night bloom', sub: 'An exhibition of living light', date: '14-30 June', price: '$12', link: 'harbour.art', art: 'bloom' } });
await p.evaluate(() => { window.__app.select('head'); }); await p.locator('#spread').fill('46'); await p.evaluate(() => document.activeElement.blur()); await wait(1200); await shot('editor.jpg');
// same wall, before and after
await grab(await p.evaluate(() => window.__app.S.photo.url), 'before.jpg');
for (const [id, t] of [['head', 'Blown'], ['head1', 'glass'], ['date', '2-18 July'], ['price', '$15'], ['sub', 'Sculpture, sand and breath']]) { await p.locator(`[data-id="${id}"] textarea`).fill(t); await wait(700); }
await p.click('[data-tray=back]'); await p.click('[data-b=image]'); await wait(700); await p.click('[data-art=glass]'); await wait(1500); await p.evaluate(() => { const A = window.__app; A.stage.boxes = false; A.S.sel = A.stage.selected = null; }); await wait(400);
const v = await box('#view'), tr = await box('#tray'); await shot('back.jpg', { clip: { x: v.x, y: v.y, width: v.width + tr.width + 8, height: v.height } });
await p.click('#back'); await p.waitForSelector('[data-step=result]'); await idle(); await grab(await p.evaluate(() => window.__app.S.result.after), 'after.jpg');
// frame detection on a photo
await p.goto(`${U}/app.html?sample=billboard`); await p.waitForSelector('[data-step=corners]'); await idle(); await wait(500); const im = await box('#corners img'); await shot('frame.jpg', { clip: { x: im.x, y: im.y, width: im.width, height: im.height } });
// style panel
await p.click('#peel'); await p.waitForSelector('[data-step=edit]'); await idle(); const id = await p.evaluate(() => window.__app.S.items.find((i) => /Hear/.test(i.read))?.id); if (id) { await p.waitForFunction((id) => window.__app.byId(id).match, id, { timeout: 60000 }); await p.evaluate((id) => window.__app.select(id), id); } await wait(700); const t2 = await box('#tray'); await shot('style.jpg', { clip: { ...t2, height: t2.width / 1.03 } });
// advice on a design with two planted faults
await p.evaluate(async (id) => { const A = window.__app; await A.change(A.byId(id), { color: '#e9cfe6' }); }, id); await p.click('[data-tray=advice]'); await p.waitForFunction(() => /Fix|Nothing/.test(document.querySelector('#advice').textContent)); await wait(300); await shot('advice.jpg', { clip: { ...t2, height: t2.width / 1.03 } }); console.log(await p.locator('#advice b').allTextContents());
await b.close();
