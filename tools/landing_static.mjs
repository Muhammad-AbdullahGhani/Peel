// Run against `npm run preview:landing --prefix web` (no Python server).
import { readFileSync, existsSync } from 'node:fs';
import { chromium, browserOptions, assert, outputDir } from './browser.mjs';

const url = process.env.PEEL_LANDING_URL || 'http://127.0.0.1:4173';
const out = outputDir(process.argv[2] || 'web/.artifacts/landing-check', 'landing-static');
assert.ok(existsSync(new URL('../web/.artifacts/landing/index.html', import.meta.url)));
assert.ok(!existsSync(new URL('../web/.artifacts/landing/app.html', import.meta.url)), 'Static build must not publish the editor');
const browser = await chromium.launch(browserOptions);
try {
  for (const [name, width, height] of [['desktop', 1440, 900], ['laptop', 1280, 720], ['phone', 390, 844], ['small-phone', 360, 800]]) {
    const context = await browser.newContext({ viewport: { width, height }, reducedMotion: 'reduce', serviceWorkers: 'block', acceptDownloads: true });
    try {
      const page = await context.newPage(), errors = [], api = [];
      page.on('pageerror', (e) => errors.push(e.message));
      page.on('request', (r) => { if (new URL(r.url()).pathname.startsWith('/api')) api.push(r.url()); });
      page.on('response', (r) => { if (r.status() >= 400) errors.push(`${r.status()} ${r.url()}`); });
      await page.goto(url);
      await page.waitForFunction(() => window.__wall, null, { timeout: 30000 });
      assert.equal(await page.locator('[data-editor]:not([href="#install"])').count(), 0);
      assert.equal(await page.locator('a[href^="/app.html"]').count(), 0);
      assert.equal(await page.locator('link[rel="manifest"]').count(), 0);
      assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll('a[href^="#"]')].filter((a) => !document.getElementById(a.hash.slice(1))).map((a) => a.hash)), []);
      assert.ok(await page.evaluate(() => document.querySelector('.go').getBoundingClientRect().bottom <= innerHeight), 'Hero CTA visible on first screen');
      await page.screenshot({ path: `${out}/${name}-hero.png` });

      await page.locator('.go a[href="#install"]').click();
      assert.equal(new URL(page.url()).hash, '#install');
      await page.locator('[data-copy="start-command"]').click();
      await page.waitForFunction(() => /copied|selected/i.test(document.querySelector('#copy-status').textContent));
      await page.screenshot({ path: `${out}/${name}-setup.png` });

      await page.locator('#design').scrollIntoViewIfNeeded();
      await page.waitForFunction(() => document.querySelectorAll('#proofs .card').length === 3);
      await page.locator('#want').fill('Film festival called Fjord Film Week, 3 to 9 May, tickets $18');
      await page.locator('#brief button[type="submit"]').click();
      await page.waitForFunction(() => !document.querySelector('#brief').classList.contains('busy'));
      assert.equal(await page.locator('#proofs .card').count(), 3);
      const downloading = page.waitForEvent('download');
      await page.locator('#proofs .card').first().click();
      const download = await downloading;
      assert.equal(download.suggestedFilename(), 'peel-design-1.png');
      const png = readFileSync(await download.path());
      assert.equal(png.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
      await page.screenshot({ path: `${out}/${name}-design.png` });

      await page.locator('#faq').scrollIntoViewIfNeeded();
      await page.locator('#faq summary').first().click();
      assert.ok(await page.locator('#faq details').first().getAttribute('open') !== null);
      if (name === 'desktop') {
        await page.locator('#demo').scrollIntoViewIfNeeded();
        await page.locator('video').evaluate((v) => { v.preload = 'metadata'; v.load(); });
        await page.waitForFunction(() => document.querySelector('video').readyState >= 1, null, { timeout: 15000 });
      }
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'No sideways overflow');
      assert.deepEqual(api, [], 'Landing must not request a backend');
      assert.deepEqual(errors, [], 'No broken assets or browser errors');
      console.log(`PASS ${name}: setup, preview download, anchors, layout, no backend requests`);
    } finally { await context.close(); }
  }
} finally { await browser.close(); }
