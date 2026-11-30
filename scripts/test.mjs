import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import path from 'node:path';
import { root, cacheRoot, evidenceRoot, devEnv } from './paths.mjs';
const card = process.argv[2] === '--card' ? process.argv[3] : undefined;
if (process.argv[2] === '--card' && (!card || !/^M[0-4]-\d{2}$/.test(card))) {
  console.error('A valid card ID is required');
  process.exit(2);
}
if (card && !existsSync(path.join(root, 'tests/cards', card + '.test.ts'))) {
  console.error('UNIMPLEMENTED_CARD: ' + card + ' — no test file, not a pass');
  process.exit(2);
}
const output = path.join(evidenceRoot, card ? card + '-vitest.json' : 'vitest.json');
const runRoot = mkdtempSync(path.join(cacheRoot, 'profiles', 'test-'));
const args = [
  path.join(root, 'node_modules/vitest/vitest.mjs'),
  'run',
  '--config',
  path.join(root, 'vitest.config.mts'),
  '--reporter=default',
  '--reporter=json',
  '--outputFile=' + output,
];
if (card) args.push('tests/cards/' + card + '.test.ts');
const child = spawnSync(process.execPath, args, { cwd: root, env: { ...devEnv(), LUMI_TEST_ROOT: runRoot }, stdio: 'inherit' });
if (child.status !== 0) process.exit(child.status ?? 1);
const report = JSON.parse(readFileSync(output, 'utf8'));
const assertions = report.testResults.flatMap((t) => t.assertionResults ?? []);
if (assertions.length === 0 || assertions.some((a) => a.status !== 'passed')) {
  console.error('TEST_GATE_FAILED: zero or non-passed assertions');
  process.exit(1);
}
writeFileSync(
  path.join(runRoot, 'run.json'),
  JSON.stringify(
    { card: card ?? 'all', assertions: assertions.length, evidence: output, realModelRequests: 0, realVideoRequests: 0 },
    null,
    2,
  ),
);
console.log('Strict assertions passed:', assertions.length, 'Evidence:', output);
