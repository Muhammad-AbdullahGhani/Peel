// Records the current landing page and two editing flows, then encodes a real MP4.
// Usage: node tools/demo.mjs [framesParent] [output.mp4]
// Set PEEL_DEMO_VISIBLE=1 to watch the recording in a Chrome window.
import { mkdirSync, mkdtempSync, writeFileSync, statSync } from 'node:fs';
import { resolve, dirname, join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { chromium, browserOptions, baseURL, outputDir, idle, step, textLayer, watchErrors, offlineReader, assert } from './browser.mjs';

const [parent, target = 'demo/peel-demo.mp4'] = process.argv.slice(2);
const temp = mkdtempSync(join(outputDir(parent, 'demo'), 'frames-')), output = resolve(target);
mkdirSync(dirname(output), { recursive: true });
const browser = await chromium.launch({ ...browserOptions, headless: process.env.PEEL_DEMO_VISIBLE !== '1' });
const frames = [];
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 760 }, serviceWorkers: 'block' });
  page.setDefaultTimeout(60000); await offlineReader(page); const checkErrors = watchErrors(page);
  await page.addInitScript(() => addEventListener('DOMContentLoaded', () => {
    const cursor = document.createElement('div');
    cursor.style.cssText = 'position:fixed;left:-50px;top:0;width:22px;height:22px;margin:-11px;border-radius:50%;background:#b79cff88;border:2px solid white;box-shadow:0 1px 8px #0006;z-index:9999;pointer-events:none;transition:transform .12s';
    document.body.append(cursor);
    addEventListener('pointermove', (e) => { cursor.style.left = e.clientX + 'px'; cursor.style.top = e.clientY + 'px'; }, true);
    addEventListener('pointerdown', () => { cursor.style.transform = 'scale(.65)'; }, true);
    addEventListener('pointerup', () => { cursor.style.transform = ''; }, true);
  }));
  await page.goto(baseURL); await page.waitForFunction(() => window.__wall);
  const cdp = await page.context().newCDPSession(page);
  cdp.on('Page.screencastFrame', (frame) => {
    const file = join(temp, String(frames.length).padStart(6, '0') + '.jpg');
    frames.push({ file: file.replaceAll('\\', '/'), time: frame.metadata.timestamp });
    writeFileSync(file, Buffer.from(frame.data, 'base64'));
    void cdp.send('Page.screencastFrameAck', { sessionId: frame.sessionId }).catch(() => {});
  });
  await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 88, maxWidth: 1280, maxHeight: 760, everyNthFrame: 2 });
  const wait = (ms) => page.waitForTimeout(ms);
  let pointer = [640, 650];
  const go = async (x, y, steps = 18) => {
    const [startX, startY] = pointer;
    for (let i = 1; i <= steps; i++) { const t = i / steps, k = t * t * (3 - 2 * t); await page.mouse.move(startX + (x - startX) * k, startY + (y - startY) * k); await wait(12); }
    pointer = [x, y];
  };
  const click = async (selector) => {
    const locator = typeof selector === 'string' ? page.locator(selector).first() : selector;
    await locator.scrollIntoViewIfNeeded(); const box = await locator.boundingBox(); assert.ok(box, 'Demo control must be visible');
    await go(box.x + box.width / 2, box.y + box.height / 2); await wait(180); await page.mouse.click(...pointer); await wait(300);
  };
  const type = async (selector, text) => { await click(selector); await page.keyboard.press('Control+A'); await page.keyboard.type(text, { delay: 55 }); await wait(900); };
  const compare = async () => { const box = await page.locator('#compare').boundingBox(), y = box.y + box.height * .55; await go(box.x + box.width * .5, y); await page.mouse.down(); await go(box.x + box.width * .95, y, 35); await wait(400); await go(box.x + box.width * .03, y, 50); await page.mouse.up(); await wait(1500); };
  await wait(1800); await type('#say', 'Open after dark'); await click('#peel'); await wait(1500);
  await page.locator('#layers').scrollIntoViewIfNeeded(); await wait(1300);
  { const box = await page.locator('#stack').boundingBox(); await go(box.x + box.width * .45, box.y + box.height * .5); await page.mouse.down(); await go(pointer[0] + 150, pointer[1] - 35, 35); await page.mouse.up(); await wait(700); }
  console.log('Recorded landing and interactive layers');
  await page.goto(`${baseURL}/app.html`); await idle(page); await wait(1200); await click('[data-sample="/samples/studio.jpg"]');
  await step(page, 'corners'); await idle(page); await wait(1000);
  await click('#peel'); await step(page, 'edit'); await idle(page); await wait(1000);
  const item = await textLayer(page); await type(page.locator(`[data-id="${item.id}"] textarea`), 'After hours');
  await click('#undo'); await wait(600); await click('#redo'); await wait(600);
  await type('#tell-in', 'make the headline pink'); await click('#tell button'); await wait(900);
  await click('#back'); await step(page, 'result'); await idle(page); await compare();
  console.log('Recorded photo editing, undo/redo, assistant and comparison');
  await page.goto(`${baseURL}/#design`); await page.waitForSelector('#proofs .card');
  await type('#want', 'Film festival called Fjord Film Week, 3 to 9 May, tickets $18');
  await click('#brief button[type=submit]');
  await page.waitForFunction(() => !document.querySelector('#brief').classList.contains('busy') && window.__brief?.name.includes('Fjord'));
  await page.locator('#proofs').scrollIntoViewIfNeeded(); await wait(1500);
  await click(page.locator('#proofs .card').nth(1)); await step(page, 'edit'); await idle(page); await wait(1200);
  await type('#tell-in', 'price $24'); await click('#tell button'); await wait(900);
  await click('#back'); await step(page, 'result'); await idle(page); await compare(); await wait(1500);
  checkErrors(); await cdp.send('Page.stopScreencast'); await wait(300);
} finally { await browser.close(); }
assert.ok(frames.length > 50, 'The recording must contain live frames');
let list = '';
for (const [index, frame] of frames.entries()) {
  const duration = index + 1 < frames.length ? frames[index + 1].time - frame.time : 1.2;
  list += `file '${frame.file}'\nduration ${Math.min(Math.max(duration, .001), 1.2).toFixed(4)}\n`;
}
list += `file '${frames.at(-1).file}'\n`; writeFileSync(join(temp, 'list.txt'), list);
const result = spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'concat', '-safe', '0', '-i', join(temp, 'list.txt'), '-vf', 'fps=30,scale=1280:-2', '-c:v', 'libx264', '-threads', '2', '-crf', '22', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', output], { encoding: 'utf8', windowsHide: true });
assert.equal(result.status, 0, result.stderr || result.error?.message || 'FFmpeg must succeed');
assert.ok(statSync(output).size > 100000, 'The MP4 must contain video');
console.log('PASS recorded', frames.length, 'frames to', output);
