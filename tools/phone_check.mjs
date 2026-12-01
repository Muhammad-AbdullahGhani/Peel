// Checks the HTTPS phone link with an emulated Pixel; real hardware is a separate check.
// Usage: node tools/phone_check.mjs
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { chromium, devices, outputDir, assert, watchErrors } from './browser.mjs';

const root = fileURLToPath(new URL('../', import.meta.url)), certificates = outputDir(null, 'phone-certificates');
const server = spawn('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', join(root, 'run-phone.ps1'), '-Bind', '127.0.0.1', '-Port', '8443', '-CertificateDirectory', certificates], { cwd: root, windowsHide: true });
let output = '', key, browser;
server.stdout.on('data', (data) => { output += data; });
server.stderr.on('data', (data) => { output += data; });
server.on('error', (error) => { output += error.message; });
try {
  const deadline = Date.now() + 90000;
  while (Date.now() < deadline) {
    key = output.match(/key=(\S+)/)?.[1];
    if (key && /Uvicorn running/.test(output)) break;
    if (server.exitCode !== null) break;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  assert.ok(key?.length >= 20 && /Uvicorn running/.test(output), 'Phone server starts and prints an access link');
  assert.match(output, /https:\/\/\d+\.\d+\.\d+\.\d+:8443\/app\.html\?key=/, 'The phone link uses HTTPS');
  browser = await chromium.launch({ channel: 'chrome', args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] });
  const { defaultBrowserType, ...device } = devices['Pixel 7'];
  const context = await browser.newContext({ ...device, ignoreHTTPSErrors: true, serviceWorkers: 'block' });
  const url = 'https://127.0.0.1:8443';
  for (const path of ['/', '/app.html', '/api/brain', '/samples/studio.jpg']) assert.equal((await context.request.get(url + path)).status(), 401, `Locked without a key: ${path}`);
  assert.equal((await context.request.get(`${url}/app.html?key=wrong`)).status(), 401, 'Wrong keys are rejected');
  assert.equal((await context.request.post(`${url}/api/photo`, { multipart: { file: { name: 'a.jpg', mimeType: 'image/jpeg', buffer: Buffer.from('x') } } })).status(), 401, 'Uploads require a key');
  const page = await context.newPage(), checkErrors = watchErrors(page);
  await page.goto(`${url}/app.html?key=${key}`); await page.waitForFunction(() => window.__app);
  assert.ok(!page.url().includes('key='), 'The key is removed from the address bar');
  assert.ok(await page.evaluate(() => isSecureContext && window.__app.camera.can), 'The page supports the live camera');
  await page.tap('#live');
  await page.waitForFunction(() => window.__app.camera.stats.frames > 0, null, { timeout: 30000 });
  await page.tap('#cam .shut');
  await page.tap('[data-sample="/samples/studio.jpg"]'); await page.waitForSelector('[data-step=corners]', { timeout: 90000 });
  const cookie = (await context.cookies()).find((value) => value.name === 'peel');
  assert.ok(cookie?.httpOnly && cookie?.secure && cookie?.sameSite === 'Strict', 'The access cookie is private');
  checkErrors(); console.log('PASS HTTPS, key access, secure cookie, live camera and modern sample over the phone link');
} catch (error) {
  process.exitCode = 1;
  console.error(error.message, output.slice(-1200).replace(/key=\S+/g, 'key=REDACTED'));
} finally {
  if (browser) await browser.close();
  if (server.pid && server.exitCode === null) spawnSync('taskkill', ['/PID', String(server.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' });
  await new Promise((resolve) => setTimeout(resolve, 1000));
  const closed = await fetch('https://127.0.0.1:8443/').then(() => false, (error) => error.cause?.code === 'ECONNREFUSED');
  if (!closed) { process.exitCode = 1; console.error('FAIL phone server did not close'); }
  else console.log('PASS phone server shuts down');
}
