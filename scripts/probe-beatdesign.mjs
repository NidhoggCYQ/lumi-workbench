import './prepare-beatdesign.mjs';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, copyFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { root, cacheRoot, evidenceRoot, devEnv } from './paths.mjs';
const work = path.join(cacheRoot, 'beatdesign-work');
const runtime = path.join(cacheRoot, 'runtimes/node-24.22.0/node.exe');
const profile = mkdtempSync(path.join(cacheRoot, 'profiles/beatdesign-probe-'));
const env = { ...devEnv(), BEATDESIGN_DATA_DIR: profile, LUMI_PROBE_MARKER: 'synthetic-only' };
copyFileSync(path.join(root, 'integrations/canvas/beatdesign/compatibility-probe.mts'), path.join(work, 'scripts/lumi-probe.mts'));
copyFileSync(path.join(root, 'integrations/canvas/beatdesign/probe-no-network.mjs'), path.join(work, 'scripts/lumi-no-network.mjs'));
const reports = [];
function run(args) {
  const p = spawnSync(runtime, args, { cwd: work, env, encoding: 'utf8', timeout: 60000, windowsHide: true });
  reports.push({ args, exitCode: p.status, stdout: p.stdout, stderr: p.stderr, error: p.error?.message });
  writeFileSync(
    path.join(evidenceRoot, 'beatdesign-canvas-probe.json'),
    JSON.stringify({ profile, production: false, passed: false, reports }, null, 2),
  );
  if (p.status !== 0) throw new Error(p.stderr || p.stdout || String(p.error));
  return p.stdout;
}
run(['node_modules/drizzle-kit/bin.cjs', 'push', '--force']);
for (const phase of ['write', 'read'])
  console.log(run(['--import', './scripts/lumi-no-network.mjs', '--import', 'tsx', 'scripts/lumi-probe.mts', phase]).trim());
writeFileSync(
  path.join(evidenceRoot, 'beatdesign-canvas-probe.json'),
  JSON.stringify(
    { profile, production: false, passed: true, uiLeaseHandoff: 'NOT_IMPLEMENTED', mediaDecode: 'NOT_VERIFIED', reports },
    null,
    2,
  ),
);
