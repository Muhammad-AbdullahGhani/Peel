// Visible error states, keyboard crop controls and recovery without losing edits.
import { chromium, browserOptions, baseURL, idle, step, textLayer, watchErrors, assert } from './browser.mjs';

const browser = await chromium.launch(browserOptions);
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 780 }, serviceWorkers: 'block' });
  page.setDefaultTimeout(60000); const checkErrors = watchErrors(page);
  const toast = async (pattern) => { await page.waitForFunction((source) => { const t = document.querySelector('#toast'); return t.classList.contains('on') && new RegExp(source, 'i').test(t.textContent); }, pattern); console.log('PASS error:', await page.textContent('#toast')); await page.evaluate(() => { document.querySelector('#toast').className = ''; }); };
  await page.goto(`${baseURL}/app.html`); await idle(page);
  await page.setInputFiles('#file', { name: 'bad.jpg', mimeType: 'image/jpeg', buffer: Buffer.from('not a photo') }); await toast('could not be read');
  const tiny = await page.evaluate(() => { const c = document.createElement('canvas'); c.width = c.height = 1; return c.toDataURL().split(',')[1]; });
  await page.setInputFiles('#file', { name: 'tiny.png', mimeType: 'image/png', buffer: Buffer.from(tiny, 'base64') }); await toast('too small');
  await page.click('[data-sample="/samples/studio.jpg"]'); await step(page, 'corners'); await idle(page);
  await page.evaluate(() => { const c = window.__app.corners; [c.q[0], c.q[1]] = [c.q[1], c.q[0]]; c.draw(); });
  assert.ok(await page.isDisabled('#peel'), 'Crossed corners cannot be opened');
  await page.evaluate(() => { const c = window.__app.corners; [c.q[0], c.q[1]] = [c.q[1], c.q[0]]; c.draw(); });
  const before = await page.evaluate(() => window.__app.corners.q[0][0]);
  await page.locator('#corners > button').first().focus(); await page.keyboard.press('Shift+ArrowRight');
  assert.ok((await page.evaluate(() => window.__app.corners.q[0][0])) > before, 'Keyboard moves crop corners');
  await page.keyboard.press('Shift+ArrowLeft');
  await page.click('#peel'); await step(page, 'edit'); await idle(page);
  await page.click('#back'); await toast('change|edit'); assert.equal(await page.getAttribute('body', 'data-step'), 'edit');
  const item = await textLayer(page); await page.locator(`[data-id="${item.id}"] textarea`).fill('');
  await page.locator('#items .eye').last().click(); await page.click('#back'); await step(page, 'result'); await idle(page);
  await page.click('#edit-more'); await step(page, 'edit'); await idle(page);
  assert.ok(await page.evaluate(() => window.__app.stage.layers.size > 0), 'Keep editing restores the canvas');
  await page.route('**/api/**', (route) => route.abort()); await page.click('#back'); await toast('server is not running'); await page.unroute('**/api/**');
  await page.route('**/api/*/compose', (route) => route.fulfill({ status: 404, json: { detail: 'This photo is no longer open. Please upload it again.' } }));
  await page.click('#back'); await toast('no longer open'); await page.unroute('**/api/*/compose');
  await page.click('#bar .restart'); await step(page, 'start');
  await page.click('[data-sample="/samples/billboard.jpg"]'); await step(page, 'corners'); await idle(page);
  checkErrors(); console.log('PASS invalid uploads, crop validation, keyboard, return path, network errors and restart');
} finally { await browser.close(); }
