// Photo -> layers -> undo/redo -> objects -> photo, PNG and PDF exports.
// Usage: node tools/e2e.mjs [outDir] [photo|-] [WxH]
import { chromium, browserOptions, baseURL, outputDir, idle, step, textLayer, watchErrors, assert } from './browser.mjs';

const [dir, photo, size = '1440x860'] = process.argv.slice(2), out = outputDir(dir, 'e2e');
const [width, height] = size.split('x').map(Number);
assert.ok(width > 0 && height > 0, 'Viewport must be WxH');
const browser = await chromium.launch(browserOptions);
try {
  const page = await browser.newPage({ viewport: { width, height }, serviceWorkers: 'block' });
  page.setDefaultTimeout(60000);
  const checkErrors = watchErrors(page), shot = (name) => page.screenshot({ path: `${out}/${name}.png` });
  await page.goto(`${baseURL}/app.html`); await idle(page); await shot('1-start');
  if (photo && photo !== '-') await page.setInputFiles('#file', photo);
  else await page.click('[data-sample="/samples/studio.jpg"]');
  await step(page, 'corners'); await idle(page); await shot('2-corners');
  await page.click('#peel'); await step(page, 'edit'); await idle(page); await shot('3-layers');
  const item = await textLayer(page), text = page.locator(`[data-id="${item.id}"] textarea`);
  await text.fill('AFTER HOURS');
  await page.waitForFunction((id) => window.__app.byId(id).text === 'AFTER HOURS' && window.__app.byId(id).font, item.id);
  await page.click('#undo');
  assert.equal(await page.evaluate((id) => window.__app.byId(id).text, item.id), item.text, 'Undo restores the original text');
  await page.click('#redo');
  assert.equal(await page.evaluate((id) => window.__app.byId(id).text, item.id), 'AFTER HOURS', 'Redo restores the edit');
  await page.click('#front'); await page.click('#add');
  const [a, b] = await page.evaluate(() => { const { stage, S } = window.__app; return [stage.screen(S.poster.w * .15, S.poster.h * .8), stage.screen(S.poster.w * .75, S.poster.h * .9)]; });
  await page.mouse.move(...a); await page.mouse.down(); await page.mouse.move(...b, { steps: 12 }); await page.mouse.up();
  await page.waitForFunction(() => window.__app.S.items.some((i) => i.kind === 'text' && i.isNew));
  const added = await page.evaluate(() => window.__app.S.items.find((i) => i.kind === 'text' && i.isNew).id);
  await page.locator(`[data-id="${added}"] textarea`).fill('Doors open at 8');
  await page.click('[data-tray=objects]'); await page.click('[aria-label="Add Star"]');
  await page.waitForFunction(() => window.__app.S.items.some((i) => i.kind === 'object' && i.name === 'Star'));
  await shot('4-edited');
  await page.click('#back'); await step(page, 'result'); await idle(page); await page.locator('#wipe').fill('0'); await shot('5-result');
  for (const [id, type, signature] of [['dl-photo', 'image/jpeg', 'ffd8'], ['dl-png', 'image/png', '89504e47'], ['dl-pdf', 'application/pdf', '25504446']]) {
    const href = await page.getAttribute(`#${id}`, 'href'), response = await page.request.get(new URL(href, baseURL).href), body = await response.body();
    assert.equal(response.status(), 200, `${id} responds successfully`);
    assert.ok(response.headers()['content-type'].includes(type), `${id} has the correct MIME type`);
    assert.ok(body.length > 1000 && body.toString('hex').startsWith(signature), `${id} contains a real exported file`);
    console.log('PASS', id, body.length, 'bytes');
  }
  await page.click('#edit-more'); await step(page, 'edit'); await idle(page);
  assert.ok(await page.evaluate(() => window.__app.stage.layers.size > 0), 'Keep editing restores layers');
  checkErrors(); console.log('PASS photo editing, undo/redo, text, objects, exports and return path');
} finally { await browser.close(); }
