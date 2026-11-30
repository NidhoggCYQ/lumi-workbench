import './prepare-beatdesign.mjs';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, copyFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { root, cacheRoot, evidenceRoot, devEnv } from './paths.mjs';
const work = path.join(cacheRoot, 'beatdesign-work'),
  runtime = path.join(cacheRoot, 'runtimes/node-24.22.0/node.exe');
const profile = mkdtempSync(path.join(cacheRoot, 'profiles/document-gateway-'));
const env = { ...devEnv(), BEATDESIGN_DATA_DIR: profile, LUMI_PROBE_MARKER: 'synthetic-only' };
copyFileSync(
  path.join(root, 'integrations/canvas/beatdesign/document-gateway-probe.mts'),
  path.join(work, 'scripts/lumi-document-probe.mts'),
);
copyFileSync(path.join(root, 'integrations/canvas/beatdesign/probe-no-network.mjs'), path.join(work, 'scripts/lumi-no-network.mjs'));
const reports = [];
function run(args) {
  const p = spawnSync(runtime, args, { cwd: work, env, encoding: 'utf8', timeout: 60000, windowsHide: true });
  reports.push({ args, exitCode: p.status, stdout: p.stdout, stderr: p.stderr, error: p.error?.message });
  writeFileSync(
    path.join(evidenceRoot, 'document-gateway-probe.json'),
    JSON.stringify({ profile, production: false, passed: false, reports }, null, 2),
  );
  if (p.status !== 0) throw new Error(p.stderr || p.stdout || String(p.error));
  return p.stdout;
}
run(['node_modules/drizzle-kit/bin.cjs', 'push', '--force']);
const args = (phase) => ['--import', './scripts/lumi-no-network.mjs', '--import', 'tsx', 'scripts/lumi-document-probe.mts', phase];
console.log(run(args('write')).trim());
await new Promise((resolve, reject) => {
  const child = spawn(runtime, args('crash'), { cwd: work, env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
  let reached = false,
    stdout = '',
    stderr = '';
  const timeout = setTimeout(() => {
    child.kill('SIGKILL');
    reject(new Error('CRASH_POINT_NOT_REACHED'));
  }, 20000);
  child.stdout.on('data', (chunk) => {
    stdout += chunk;
    if (!reached && stdout.includes('LUMI_DOCUMENT_CRASH_POINT')) {
      reached = true;
      child.kill('SIGKILL');
    }
  });
  child.stderr.on('data', (chunk) => {
    stderr += chunk;
  });
  child.once('error', (error) => {
    clearTimeout(timeout);
    reject(error);
  });
  child.once('exit', (code, signal) => {
    clearTimeout(timeout);
    reports.push({ phase: 'strong-kill', checkpointReached: reached, code, signal, stdout, stderr });
    if (!reached || code === 0) reject(new Error('CRASH_PROBE_FAILED: ' + stderr));
    else resolve();
  });
});
console.log(run(args('read')).trim());
writeFileSync(
  path.join(evidenceRoot, 'document-gateway-probe.json'),
  JSON.stringify(
    { profile, production: false, passed: true, coreLeaseHandoff: 'PASSED', uiLeaseHandoff: 'NOT_IMPLEMENTED', networkCalls: 0, reports },
    null,
    2,
  ),
);
