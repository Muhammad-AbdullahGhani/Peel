// Shared browser setup for local checks and recordings.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';

const require = createRequire(new URL('../web/package.json', import.meta.url));
export const { chromium, devices } = require('playwright-core');
export const baseURL = process.env.PEEL_TEST_URL || 'http://127.0.0.1:8080';
export const browserOptions = { channel: 'chrome', args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] };
export { assert };
export const outputDir = (value, name) => { const dir = resolve(value || `.artifacts/${name}`); mkdirSync(dir, { recursive: true }); return dir; };
export const idle = (page) => page.waitForFunction(() => window.__app && !document.body.matches('.busy, .moving') && !window.__app.S.busy, null, { timeout: 120000 });
export const step = (page, name) => page.waitForSelector(`body[data-step="${name}"]`, { timeout: 120000 });
export async function openSample(page, name = 'studio') {
  await page.goto(`${baseURL}/app.html`); await idle(page);
  await page.locator(`[data-sample="/samples/${name}.jpg"]`).click();
  await step(page, 'corners'); await idle(page);
  await page.click('#peel'); await step(page, 'edit'); await idle(page);
}
export async function textLayer(page) {
  const item = await page.evaluate(() => window.__app.S.items.filter((i) => i.kind === 'text' && i.text.trim()).sort((a, b) => b.box[3] - a.box[3])[0]);
  assert.ok(item, 'The poster must contain editable text');
  return item;
}
export function watchErrors(page) {
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  return () => assert.deepEqual(errors, [], 'No uncaught browser errors');
}
export async function offlineReader(page) {
  // Avoid paid Claude requests and keep regression checks deterministic.
  await page.route('**/api/brain', (route) => route.fulfill({ json: { claude: false } }));
}
