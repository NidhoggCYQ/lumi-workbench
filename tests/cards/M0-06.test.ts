import { test, expect } from 'vitest';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { cacheRoot } from '../helpers.js';
const root = path.resolve(import.meta.dirname, '../..');
test('the real pinned DSH SDK restores the same durable session with a fake model', () => {
  const p = spawnSync(process.execPath, [path.join(root, 'scripts/probe-dsh.mjs')], {
    cwd: root,
    encoding: 'utf8',
    windowsHide: true,
    timeout: 30000,
  });
  expect(p.status, p.stderr).toBe(0);
  const evidence = JSON.parse(readFileSync(path.join(cacheRoot, 'evidence/dsh-probe.json'), 'utf8'));
  expect(evidence.kind).toBe('REAL_DSH_WITH_FAKE_MODEL');
  expect(evidence.restored).toContain('紫色纸飞机');
  expect(evidence.productionReady).toBe(false);
}, 35000);
test('the owned runtime denies process execution and network before upstream imports', () => {
  const p = spawnSync(process.execPath, [path.join(root, 'integrations/agent/dsh/restricted-entry.mjs'), '--capability-probe'], {
    encoding: 'utf8',
    windowsHide: true,
    timeout: 5000,
  });
  expect(p.status, p.stderr).toBe(0);
  const report = JSON.parse(p.stdout);
  expect(report.results).toHaveLength(4);
  expect(report.results.every((r: { denied: boolean }) => r.denied)).toBe(true);
  expect(report.realNetworkCalls).toBe(0);
});
test('the checked-in DSH profile contains exactly the audited plugin IDs and no extra logging or shell', () => {
  const dir = path.join(root, 'integrations/agent/dsh');
  const profile = readFileSync(path.join(dir, 'profile.cordis.yml'), 'utf8');
  const ids = [...profile.matchAll(/^    - id: (.+)$/gm)].map((m) => m[1]);
  const allowed = JSON.parse(readFileSync(path.join(dir, 'approved-plugins.json'), 'utf8'));
  expect(ids.sort()).toEqual(allowed.sort());
  expect(profile).not.toMatch(/name: ['"]@deepseek-ai\/dsh-(session-log|plugin-manager|terminal|subprocess|llm-deepseek)/);
});
test('BeatDesign keeps the complete upstream canvas and blocks unapproved generation', () => {
  const base = path.join(root, 'vendor/beatdesign');
  const p = JSON.parse(readFileSync(path.join(base, 'package.json'), 'utf8'));
  expect(p.version).toBe('0.2.5');
  const registry = readFileSync(path.join(base, 'src/core/generation-providers/registry.ts'), 'utf8');
  expect(registry).not.toMatch(/addProvider\(beatApiGenerationProvider/);
  const gateway = readFileSync(path.join(base, 'src/config/generation-providers.ts'), 'utf8');
  expect(gateway).toContain('LUMI_WORKFLOW_REQUIRED');
  expect(gateway).toContain('BEATAPI_MODEL_BINDINGS');
  expect(readFileSync(path.join(base, 'LICENSE'), 'utf8')).toContain('Apache');
});

test('the complete BeatDesign core preserves imported bytes, canvas, timeline and command receipts across a process restart', () => {
  const result = spawnSync(process.execPath, [path.join(root, 'scripts/probe-beatdesign.mjs')], {
    cwd: root,
    encoding: 'utf8',
    windowsHide: true,
    timeout: 60000,
  });
  expect(result.status, result.stderr).toBe(0);
  const evidence = JSON.parse(readFileSync(path.join(cacheRoot, 'evidence/beatdesign-canvas-probe.json'), 'utf8'));
  expect(evidence.passed).toBe(true);
  expect(evidence.production).toBe(false);
  expect(evidence.uiLeaseHandoff).toBe('NOT_IMPLEMENTED');
}, 65000);
