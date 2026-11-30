import { test, expect } from 'vitest';
import { spawnSync } from 'node:child_process';
import { readFileSync, realpathSync, existsSync } from 'node:fs';
import path from 'node:path';
import { cacheRoot } from '../helpers.js';
test('missing test card exits nonzero instead of reporting success', () => {
  const r = spawnSync(process.execPath, ['scripts/test.mjs', '--card', 'M9-99'], { encoding: 'utf8' });
  expect(r.status).toBe(2);
});
test('unimplemented valid card also fails', () => {
  const r = spawnSync(process.execPath, ['scripts/test.mjs', '--card', 'M4-04'], { encoding: 'utf8' });
  expect(r.status).toBe(2);
  expect(r.stderr).toContain('UNIMPLEMENTED_CARD');
});
test('release fails closed before compatibility and platform acceptance', () => {
  const r = spawnSync(process.execPath, ['scripts/release.mjs'], { encoding: 'utf8' });
  expect(r.status).toBe(2);
  expect(r.stderr).toContain('RELEASE_BLOCKED');
});
test('dependencies live outside source and declared versions are fixed', () => {
  expect(realpathSync('node_modules')).toContain(cacheRoot);
  const p = JSON.parse(readFileSync('package.json', 'utf8'));
  for (const version of Object.values({ ...p.dependencies, ...p.devDependencies })) expect(version).toMatch(/^\d+\.\d+\.\d+([-.][\w.]+)?$/);
  expect(existsSync('pnpm-lock.yaml')).toBe(true);
});
