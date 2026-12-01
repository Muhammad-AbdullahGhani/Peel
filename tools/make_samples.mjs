// Builds the sample photos: designs printed onto the walls by the app's own pipeline. Needs the server on 8080.
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';

const require = createRequire(new URL('../web/package.json', import.meta.url));
const { chromium } = require('playwright-core');
const out = new URL('../web/public/samples/', import.meta.url); mkdirSync(out, { recursive: true });
const JOBS = {
  studio: ['cover', { name: 'Harbour Gallery', headline: 'Night bloom', sub: 'An exhibition of living light', date: '14-30 June', price: '$12', link: 'harbour.art', art: 'bloom' }],
  billboard: ['split', { name: 'Nova One', headline: 'Hear the quiet', sub: 'Wireless, weightless, yours', date: '', price: '$249', link: 'nova.studio', art: 'glass' }],
  gallery: ['tcover', { name: 'Fjord Film Week', headline: 'See it big', sub: 'New films, every night', date: '3-9 May', price: '$18', link: '', art: 'planet' }],
};
const b = await chromium.launch({ channel: 'chrome', args: ['--use-angle=d3d11', '--enable-gpu'] }), p = await b.newPage({ viewport: { width: 1440, height: 900 } }); p.on('pageerror', (e) => console.log('pageerror', e.message));
await p.goto('http://127.0.0.1:8080/app.html');
for (const [wall, [layout, brief]] of Object.entries(JOBS)) {
  await p.evaluate((d) => sessionStorage.setItem('peel-design', JSON.stringify(d)), { wall, layout, brief }); await p.goto('http://127.0.0.1:8080/app.html?open=design');
  await p.waitForFunction(() => window.__app?.S.poster && !document.body.matches('.busy, .moving') && !window.__app.S.busy, null, { timeout: 90000 });
  const f = decodeURIComponent(new URL(`${wall}.jpg`, out).pathname).replace(/^\/([A-Z]:)/, '$1'); writeFileSync(f, Buffer.from(await (await p.request.get('http://127.0.0.1:8080' + await p.evaluate(() => window.__app.S.photo.url))).body()));
  spawnSync('ffmpeg', ['-v', 'error', '-y', '-i', f, '-vf', 'scale=900:-1', '-q:v', '3', f.replace('.jpg', '-s.jpg')]); console.log(wall, 'done');
  if (process.argv[2]) await p.screenshot({ path: `${process.argv[2]}/edit-${wall}.png` });
}
await b.close();
