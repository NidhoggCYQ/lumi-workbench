import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { root, devEnv } from './paths.mjs';
for (const args of [['scripts/audit.mjs'], ['node_modules/typescript/bin/tsc', '--noEmit'], ['scripts/build.mjs'], ['scripts/test.mjs']]) {
  const r = spawnSync(process.execPath, args, { cwd: root, env: devEnv(), stdio: 'inherit' });
  if (r.status !== 0) process.exit(r.status ?? 1);
}
console.log('M0 implemented-code verification completed. See docs/evidence for separate integration/release gates.');
