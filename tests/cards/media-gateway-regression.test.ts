import { test, expect } from 'vitest';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { cacheRoot } from '../helpers.js';
const root = path.resolve(import.meta.dirname, '../..');
test('real BeatDesign document lease, fenced write, atomic receipt and cold recovery', () => {
  const p = spawnSync(process.execPath, [path.join(root, 'scripts/probe-document-gateway.mjs')], {
    cwd: root,
    encoding: 'utf8',
    windowsHide: true,
    timeout: 60000,
  });
  expect(p.status, p.stderr || p.stdout).toBe(0);
  const report = JSON.parse(readFileSync(path.join(cacheRoot, 'evidence/document-gateway-probe.json'), 'utf8'));
  expect(report.passed).toBe(true);
  expect(report.coreLeaseHandoff).toBe('PASSED');
  expect(report.uiLeaseHandoff).toBe('NOT_IMPLEMENTED');
  expect(report.networkCalls).toBe(0);
}, 65000);

test('the actual DSH tool loop reads scoped business data and restores durable traces', () => {
  const p = spawnSync(process.execPath, [path.join(root, 'scripts/probe-business-tools.mjs')], {
    cwd: root,
    encoding: 'utf8',
    windowsHide: true,
    timeout: 60000,
  });
  expect(p.status, p.stderr || p.stdout).toBe(0);
  const report = JSON.parse(readFileSync(path.join(cacheRoot, 'evidence/business-tools-probe.json'), 'utf8'));
  expect(report.passed).toBe(true);
  expect(report.videoPosts).toBe(0);
}, 65000);
