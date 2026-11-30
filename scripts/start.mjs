import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import { root, buildRoot, cacheRoot, devEnv } from './paths.mjs';
await import('./build.mjs');
const req = createRequire(import.meta.url);
const electron = path.join(cacheRoot, 'runtimes/electron-45.4.1/electron.exe');
const child = spawn(electron, [path.join(buildRoot, 'main.cjs')], {
  windowsHide: true,
  stdio: 'inherit',
  env: { ...devEnv(), LUMI_SOURCE_ROOT: root },
});
child.on('exit', (code) => process.exit(code ?? 1));
