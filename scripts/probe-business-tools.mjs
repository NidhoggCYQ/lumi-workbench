import { fork } from 'node:child_process';
import { randomUUID, randomBytes } from 'node:crypto';
import { mkdtempSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { root, cacheRoot, buildRoot, evidenceRoot, devEnv } from './paths.mjs';
const home = mkdtempSync(path.join(cacheRoot, 'profiles/business-tools-'));
let worker, pending;
function launch() {
  pending = new Map();
  worker = fork(path.join(buildRoot, 'workflow.cjs'), [], {
    execPath: process.execPath,
    cwd: home,
    windowsHide: true,
    env: devEnv(),
    stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
  });
  worker.stdout.resume();
  worker.stderr.resume();
  worker.on('message', (m) => {
    const p = pending.get(m.id);
    if (!p) return;
    clearTimeout(p.timer);
    pending.delete(m.id);
    m.error ? p.reject(new Error(m.error)) : p.resolve(m.result);
  });
  worker.on('exit', () => {
    for (const p of pending.values()) {
      clearTimeout(p.timer);
      p.reject(new Error('TEST_WORKFLOW_EXIT'));
    }
    pending.clear();
  });
}
function call(method, params = {}) {
  return new Promise((resolve, reject) => {
    const id = randomUUID();
    const timer = setTimeout(() => {
      pending.delete(id);
      reject(new Error('PROBE_TIMEOUT_' + method));
    }, 30000);
    pending.set(id, { resolve, reject, timer });
    worker.send({ id, method, params });
  });
}
async function close() {
  await call('shutdown');
  await new Promise((resolve) => {
    if (worker.exitCode !== null) resolve();
    else worker.once('exit', resolve);
  });
}
const init = () => call('init', { home, source: root, cacheRoot, approvalKey: randomBytes(32).toString('hex') });
try {
  launch();
  await init();
  const projectId = 'm0-synthetic-project';
  const chat = await call('newChat', { projectId });
  const scope = { projectId, id: chat.id };
  let result = await call('chat', { ...scope, text: '请查看当前项目资料' });
  assert.match(result.messages.at(-1).text, /已读取当前项目/);
  result = await call('chat', { ...scope, text: '请读取工具替换剧情全文' });
  assert.match(result.messages.at(-1).text, /完整正文/);
  assert.equal(result.toolTraces.at(-1).sourceSha256.length, 64);
  result = await call('chat', { ...scope, text: '继续原批次' });
  assert.match(result.messages.at(-1).text, /没有原批次/);
  assert.equal((await call('overview')).batches.length, 0);
  const initialSession = result.sessionId;
  await close();
  launch();
  await init();
  result = await call('getChat', scope);
  assert.equal(result.sessionId, initialSession);
  assert.equal(result.toolTraces.length, 3);
  result = await call('chat', { ...scope, text: '核对两份角色参考图' });
  assert.match(result.messages.at(-1).text, /2 份正式角色参考图/);
  assert.equal(result.toolTraces.length, 4);
  assert.ok(result.toolTraces.every((t) => t.status === 'SUCCEEDED'));
  const overview = await call('overview');
  assert.equal(overview.fakeStats.wirePosts, 0);
  assert.equal(overview.batches.length, 0);
  await assert.rejects(() => call('approve', { approved: true }), /SERVICE_METHOD_DENIED/);
  writeFileSync(
    path.join(evidenceRoot, 'business-tools-probe.json'),
    JSON.stringify(
      {
        passed: true,
        realDsh: true,
        fakeModel: true,
        sessionId: initialSession,
        traceCount: 4,
        checks: [
          'project read through runtime tool',
          'full story and SHA',
          'continue creates no batch',
          'cold restart same session and tool trace',
          'reference files queried through tool',
          'no approval or video dispatch',
        ],
        videoPosts: 0,
        home,
      },
      null,
      2,
    ),
  );
  console.log('Business tool bridge: PASS; real DSH tool loop; 4 durable reads; zero generation POST.');
} finally {
  if (worker?.connected) await close();
  else worker?.kill();
}
