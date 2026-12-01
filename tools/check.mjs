// Run checks in sequence: a phone server shares the local photo store with the desktop server.
// Start the app on port 8080 first. Usage: node tools/check.mjs [--phone]
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const checks = ['e2e', 'e2e_design', 'e2e_errors', 'editor_shots', 'landing_shots', 'features'];
if (process.argv.includes('--phone')) checks.push('phone_check');
for (const name of checks) {
  console.log(`\nRunning ${name}`);
  const result = spawnSync(process.execPath, [`tools/${name}.mjs`], { cwd: root, stdio: 'inherit', windowsHide: true });
  if (result.status !== 0) { console.error(result.error?.message || `${name} failed`); process.exit(result.status || 1); }
}
console.log('\nAll checks passed. Phone sizes use browser emulation; test real hardware separately.');
