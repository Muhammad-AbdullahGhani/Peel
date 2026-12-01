// Modern briefs in all formats, editable proofs, assistant edits and print downloads.
// Usage: node tools/e2e_design.mjs [outDir]
import { statSync } from 'node:fs';
import { chromium, browserOptions, baseURL, outputDir, idle, step, watchErrors, offlineReader, assert } from './browser.mjs';

const out = outputDir(process.argv[2], 'design'), browser = await chromium.launch(browserOptions);
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, serviceWorkers: 'block' });
  page.setDefaultTimeout(60000); const checkErrors = watchErrors(page); await offlineReader(page);
  const orders = [
    ['Film festival called Fjord Film Week, 3 to 9 May, tickets $18', 'studio', 1, 'Fjord'],
    ['Running club called Halden Run Club, every Sunday, halden.club', 'gallery', 2, 'Halden'],
    ['Headphones launch called Nova One, price $249, nova.studio', 'billboard', 0, 'Nova'],
  ];
  for (const [index, [brief, format, pick, brand]] of orders.entries()) {
    await page.goto(`${baseURL}/#design`); await page.waitForSelector('#proofs .card');
    await page.fill('#want', brief); await page.locator(`[name=size][value=${format}]`).check({ force: true });
    await page.locator('#brief button[type=submit]').click();
    await page.waitForFunction(([format, brand]) => !document.querySelector('#brief').classList.contains('busy') && document.querySelector('#proofs').dataset.size === format && window.__brief?.name.includes(brand), [format, brand]);
    assert.equal(await page.locator('#proofs .card').count(), 3, 'Each brief produces three designs');
    await page.screenshot({ path: `${out}/${format}-proofs.png` });
    await page.locator('#proofs .card').nth(pick).click(); await page.waitForURL('**/app.html?open=design');
    await step(page, 'edit'); await idle(page);
    assert.ok(await page.evaluate((brand) => window.__app.S.items.some((i) => i.text?.toLowerCase().includes(brand.toLowerCase())), brand), 'The requested brand survives opening in the editor');
    const command = async (text, expected) => { await page.fill('#tell-in', text); await page.click('#tell button'); await page.waitForFunction((expected) => document.querySelector('#told').textContent.includes(expected), expected); };
    if (index === 0) {
      await command('price $24', '24');
      assert.ok(await page.evaluate(() => window.__app.S.items.some((i) => i.text?.includes('$24'))), 'Assistant updates the price');
      await command('replace Fjord with Aurora', 'Replaced');
      assert.ok(await page.evaluate(() => window.__app.S.items.some((i) => /aurora/i.test(i.text))), 'Assistant replaces the brand');
      await page.click('#undo');
      assert.ok(await page.evaluate(() => window.__app.S.items.some((i) => /fjord/i.test(i.text))), 'Undo restores the brand');
      await page.click('#redo');
      assert.ok(await page.evaluate(() => window.__app.S.items.some((i) => /aurora/i.test(i.text))), 'Redo restores the replacement');
      await command('blah blah', 'could not work that out');
    } else await command('make the headline pink', 'pink');
    await page.screenshot({ path: `${out}/${format}-editor.png` });
    await page.click('#back'); await step(page, 'result'); await idle(page); await page.locator('#wipe').fill('0');
    await page.screenshot({ path: `${out}/${format}-result.png` });
    const [download] = await Promise.all([page.waitForEvent('download'), page.click('#dl-print')]);
    assert.ok(statSync(await download.path()).size > 10000, 'The 6000 px print file is nonempty');
    assert.equal(await download.failure(), null, 'The print download succeeds');
    console.log('PASS', format, 'three proofs, editable design, assistant and print file');
  }
  const invalid = await page.request.post(`${baseURL}/api/design`, { multipart: { wall: 'nope', spec: '[]', base: { name: 'a.png', mimeType: 'image/png', buffer: Buffer.from('x') }, shapes: { name: 'a.png', mimeType: 'image/png', buffer: Buffer.from('x') }, texts: { name: 'a.png', mimeType: 'image/png', buffer: Buffer.from('x') } } });
  assert.equal(invalid.status(), 422, 'Malformed designs are rejected');
  checkErrors();
} finally { await browser.close(); }
