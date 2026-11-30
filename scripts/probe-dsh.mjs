import { createIsolatedHarness } from '../integrations/agent/dsh/runtime.mjs';
import { cacheRoot, evidenceRoot } from './paths.mjs';
import { mkdtempSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
const home = mkdtempSync(path.join(cacheRoot, 'profiles/dsh-probe-'));
const opts = { dependencyRoot: path.join(cacheRoot, 'dsh-runtime'), home, workspace: path.join(home, 'workspace') };
let harness = await createIsolatedHarness(opts);
let first;
try {
  first = await harness.run('请记住：紫色纸飞机。');
  assert.equal(first.finishReason, 'completed');
} finally {
  await harness.close();
}
harness = await createIsolatedHarness(opts);
try {
  const restored = await harness.resumeSession(first.sessionId);
  const second = await restored.run('你记得我之前说的词吗？');
  assert.match(second.finalResponse, /紫色纸飞机/);
  assert.equal(second.sessionId, first.sessionId);
  writeFileSync(
    path.join(evidenceRoot, 'dsh-probe.json'),
    JSON.stringify(
      {
        passed: true,
        kind: 'REAL_DSH_WITH_FAKE_MODEL',
        version: '0.2.2-rc.5',
        sessionId: first.sessionId,
        first: first.finalResponse,
        restored: second.finalResponse,
        home,
        network: 'denied-in-owned-runtime',
        osSandboxVerified: false,
        productionReady: false,
      },
      null,
      2,
    ),
  );
  console.log('DSH session persistence and resume: PASS');
} finally {
  await harness.close();
}
