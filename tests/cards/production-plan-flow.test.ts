import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { expect as expectUi } from '@playwright/test';
import { launchElectronTest } from '../electron-test.js';
import { once } from 'node:events';
import { fork } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { expect, test } from 'vitest';
import { signProof } from '../../packages/domain/src/hash.js';
import { Ledger } from '../../services/workflow/src/db/client.js';
import { cacheRoot, fixture, workerFile } from '../helpers.js';

const source = process.cwd();
const request = '试做一份工具替换方案：用小扫帚清理满院落叶，再换清扫车把落叶收干净。';

async function start(home: string, approvalKey: string) {
  const child = fork(path.join(cacheRoot, 'build/workflow.cjs'), [], {
    cwd: home,
    windowsHide: true,
    stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
    env: {
      SystemRoot: process.env.SystemRoot,
      WINDIR: process.env.WINDIR,
      PATH: path.dirname(process.execPath),
      TEMP: path.join(cacheRoot, 'temp'),
      TMP: path.join(cacheRoot, 'temp'),
    },
  });
  const exited = once(child, 'exit');
  const calls = new Map<string, { resolve: (value: any) => void; reject: (error: Error) => void }>();
  child.on('message', (reply: any) => {
    const call = calls.get(reply.id);
    if (!call) return;
    calls.delete(reply.id);
    if (reply.error) call.reject(new Error(reply.error));
    else call.resolve(reply.result);
  });
  child.on('exit', () => {
    for (const call of calls.values()) call.reject(new Error('TEST_WORKFLOW_EXITED'));
    calls.clear();
  });
  const call = (method: string, params: unknown = {}) =>
    new Promise<any>((resolve, reject) => {
      const id = randomUUID();
      calls.set(id, { resolve, reject });
      child.send({ id, method, params }, (error) => {
        if (!error) return;
        calls.delete(id);
        reject(error);
      });
    });
  try {
    await call('init', { home, approvalKey, source, cacheRoot });
  } catch (error) {
    child.kill();
    await exited;
    throw error;
  }
  return {
    call,
    close: async () => {
      if (!child.connected) {
        await exited;
        return;
      }
      try {
        await call('shutdown');
      } finally {
        if (child.connected) child.disconnect();
        await exited;
      }
    },
  };
}

test('a DSH plan becomes one quoted batch; trusted submission and lost receipt recover without another POST', async () => {
  const f = fixture();
  let app = await start(f.dir, f.key);
  try {
    const first = await app.call('overview');
    const projectId = first.projects[0].id;
    const chat = await app.call('newChat', { projectId });
    const other = await app.call('newChat', { projectId });
    const scope = { projectId, id: chat.id };
    const draft = await app.call('chat', { ...scope, text: request });
    expect(draft.productionPlans).toHaveLength(1);
    const plan = draft.productionPlans[0];
    expect(plan.brief).toBe(request);
    expect(plan.sources.map((r: any) => r.id)).toEqual(['tool-replace', 'baseline-rules', 'guga', 'muscle-dog']);
    expect(plan.sourceMessageId).toBe(draft.messages[0].id);
    expect(plan.assistantId).toBe(draft.messages[1].id);
    expect(draft.toolTraces.map((t: any) => t.tool)).toEqual([
      'lumi_context_read',
      'lumi_context_read',
      'lumi_assets_search',
      'lumi_story_draft',
    ]);
    expect(plan.batchId).toBeNull();
    expect((await app.call('overview')).batches).toHaveLength(0);
    const continuing = await app.call('chat', { ...scope, text: '继续' });
    expect(continuing.productionPlans[0].id).toBe(plan.id);
    expect((await app.call('overview')).batches).toHaveLength(0);

    const confirm = { ...scope, planId: plan.id, planHash: plan.planHash, expectedBindingRevision: chat.bindingRevision };
    await expect(app.call('confirmProductionPlan', { ...confirm, id: other.id })).rejects.toThrow('PLAN_NOT_IN_CHAT');
    await expect(app.call('confirmProductionPlan', { ...confirm, planHash: '0'.repeat(64) })).rejects.toThrow('PLAN_SNAPSHOT_CHANGED');
    await expect(app.call('confirmProductionPlan', { ...confirm, expectedBindingRevision: chat.bindingRevision + 1 })).rejects.toThrow(
      'BINDING_REVISION_CONFLICT',
    );
    const [a, b] = await Promise.all([app.call('confirmProductionPlan', confirm), app.call('confirmProductionPlan', confirm)]);
    expect(a.batchId).toBe(b.batchId);
    expect([a.alreadyConfirmed, b.alreadyConfirmed].sort()).toEqual([false, true]);
    expect(a.chat.boundBatchId).toBe(a.batchId);
    const batchScope = { projectId, batchId: a.batchId };
    const detail = await app.call('inspectBatch', batchScope);
    expect(detail.review.prompt).toBe(plan.prompt);
    expect(detail.review.resources.map((r: any) => r.sha256)).toEqual(
      plan.sources.filter((r: any) => r.kind === 'image').map((r: any) => r.sha256),
    );
    expect(detail.quote.reviewHash).toBe(detail.batch.reviewHash);
    expect(detail.events.map((event: any) => event.type)).toEqual(['batch.created', 'quote.requested', 'quote.received']);
    expect((await app.call('overview')).fakeStats.wirePosts).toBe(0);
    expect(detail.approval).toBeNull();
    expect((await app.call('renewSimulationQuote', batchScope)).quoteId).toBe(detail.quote.quoteId);

    // Advance the ledger clock in isolation to exercise actual expiry and renewal.
    await app.close();
    const ledger = new Ledger(workerFile, f.path, f.key);
    let renewed;
    try {
      const now = detail.quote.expiresAt + 1;
      await expect(ledger.call('challenge', { batchId: a.batchId, quoteId: detail.quote.quoteId, now })).rejects.toThrow('QUOTE_STALE');
      renewed = await ledger.call('renewSimulationQuote', { ...batchScope, now });
      expect(renewed.quoteId).not.toBe(detail.quote.quoteId);
      expect(renewed.reviewHash).toBe(detail.batch.reviewHash);
      expect((await ledger.call('describeBatch', { batchId: a.batchId })).events.map((event: any) => event.type)).toEqual([
        'batch.created',
        'quote.requested',
        'quote.received',
        'quote.requested',
        'quote.received',
      ]);
      expect(await ledger.call('list')).toHaveLength(1);
    } finally {
      await ledger.close();
    }
    app = await start(f.dir, f.key);
    const approval = await app.call('challenge', batchScope);
    expect(approval.quote.quoteId).toBe(renewed.quoteId);
    const attemptRequest = { ...batchScope, nonce: approval.nonce, snapshotHash: approval.snapshotHash, ackLoss: true };
    await expect(app.call('approvedDemo', { ...attemptRequest, proof: '0'.repeat(64) })).rejects.toThrow('UNTRUSTED_APPROVAL');
    expect((await app.call('overview')).fakeStats.wirePosts).toBe(0);
    const proof = signProof(f.key, approval.nonce, approval.snapshotHash);
    await app.call('approvedDemo', { ...attemptRequest, proof });
    const unknown = await app.call('inspectBatch', batchScope);
    expect(unknown.attempt.state).toBe('UNKNOWN');
    await expect(app.call('renewSimulationQuote', batchScope)).rejects.toThrow('ATTEMPT_ALREADY_EXISTS');
    expect((await app.call('overview')).fakeStats.wirePosts).toBe(1);
    await app.close();

    app = await start(f.dir, f.key);
    expect((await app.call('getChat', scope)).productionPlans[0].batchId).toBe(a.batchId);
    expect((await app.call('inspectBatch', batchScope)).attempt.id).toBe(unknown.attempt.id);
    const recovered = await app.call('reconcileDemo', batchScope);
    expect(recovered.state).toBe('ACCEPTED');
    expect(recovered.id).toBe(unknown.attempt.id);
    expect(recovered.providerTaskId).toBeTruthy();
    await expect(app.call('approvedDemo', { ...attemptRequest, proof })).rejects.toThrow('ATTEMPT_ALREADY_EXISTS');
    const final = await app.call('overview');
    expect(final.batches).toHaveLength(1);
    expect(final.fakeStats.wirePosts).toBe(1);
    expect(final.fakeStats.postsByAttempt[recovered.id]).toBe(1);
  } finally {
    await app.close();
  }
}, 30000);

test('saved test footage survives interrupted intake, plays in the desktop, and archives by the same task identity', async () => {
  const f = fixture();
  const home = path.join(f.dir, 'workflow');
  await mkdir(home);
  const worker = await start(home, f.key);
  const clip = await readFile(path.join(source, 'vendor/beatdesign/tests/fixtures/tiny-black.mp4'));
  const projectId = (await worker.call('overview')).projects[0].id;
  let batchId: string, attemptId: string, received: string, fingerprint: string;
  try {
    ({ batchId } = await worker.call('demoDraft', { projectId, sourceEventId: 'test-intake-' + randomUUID() }));
    const scope = { projectId, batchId };
    await expect(worker.call('receiveSimulationResult', scope)).rejects.toThrow('SIMULATION_ORIGINAL_RECEIPT_REQUIRED');
    const challenge = await worker.call('challenge', scope);
    await worker.call('approvedDemo', {
      ...scope,
      nonce: challenge.nonce,
      snapshotHash: challenge.snapshotHash,
      proof: signProof(f.key, challenge.nonce, challenge.snapshotHash),
    });
    const accepted = await worker.call('inspectBatch', scope);
    attemptId = accepted.attempt.id;
    const receivedRoot = path.join(home, 'simulation-received');
    await mkdir(receivedRoot);
    received = path.join(receivedRoot, 'test-' + attemptId + '.mp4');
    await writeFile(received, 'existing collision');
    await expect(worker.call('receiveSimulationResult', scope)).rejects.toThrow('SIMULATION_FILE_CHANGED');
    expect(await readFile(received, 'utf8')).toBe('existing collision');
    const waiting = await worker.call('inspectBatch', scope);
    expect(waiting.attempt.state).toBe('SUCCEEDED');
    expect(waiting.result.metadata).toBeNull();
    fingerprint = waiting.result.sha256;
    expect((await worker.call('overview')).fakeStats.downloads).toBe(0);
  } finally {
    await worker.close();
  }

  // Model the point after verified bytes are published and before their DB commit.
  // The test owns both endpoints and checks that normal intake reuses this file.
  await writeFile(received, clip);
  let app = await launch();
  async function launch() {
    return launchElectronTest({
      executablePath: path.join(cacheRoot, 'runtimes/electron-45.4.1/electron.exe'),
      args: [path.join(cacheRoot, 'build/main.cjs')],
      env: { ...process.env, LUMI_SOURCE_ROOT: source, LUMI_TEST_PROFILE: f.dir, LUMI_BACKGROUND_TEST: '1' },
      timeout: 20000,
    });
  }
  try {
    let page = await app.firstWindow();
    expect(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().every((w) => !w.isVisible()))).toBe(true);
    const call = (method: string, params: Record<string, unknown> = {}) =>
      page.evaluate(({ method, params }) => window.lumi.call(method, params), { method, params });
    await expectUi(page.locator('.statusbar')).toContainText('业务服务已连接');
    await page.locator('.studio-project').selectOption(projectId);
    await expectUi(page.locator('.studio-project')).toHaveValue(projectId);
    await page.getByRole('button', { name: '任务队列', exact: true }).click();
    await page.locator('[data-row-id="' + batchId + '"]').click();
    await page.getByRole('button', { name: '收取模拟测试片' }).click();
    const preview = page.getByRole('article', { name: '本地测试片' });
    try {
      await expectUi(preview).toBeVisible();
    } catch (error) {
      throw new Error('收片界面未就绪：' + (await page.getByRole('alert').allTextContents()).join(' '), { cause: error });
    }
    await expectUi(preview).toContainText('无音轨');
    const review = preview.getByRole('button', { name: '记录已看完并通过' });
    await expectUi(review).toBeDisabled();
    const scope = { projectId, batchId, sha256: fingerprint };
    await expect(call('archiveSimulationResult', scope)).rejects.toThrow('SIMULATION_MANUAL_REVIEW_REQUIRED');
    await expect(call('reviewSimulationResult', { ...scope, decision: 'PASSED', watched: false, listened: false })).rejects.toThrow(
      'SIMULATION_MANUAL_REVIEW_REQUIRED',
    );
    let info = await call('overview');
    expect(info.fakeStats.downloads).toBe(0);
    expect(info.simulationResults[0].attemptId).toBe(attemptId);
    await preview.locator('video').evaluate(async (video) => {
      const media = video as HTMLVideoElement;
      media.muted = true;
      await media.play();
    });
    await expectUi(review).toBeEnabled({ timeout: 10000 });
    await review.click();
    await expectUi(preview).toContainText('检查通过');
    await app.close();

    // User-directed recovery retrieves missing bytes from the original task.
    await rename(received, received + '.test-hidden');
    app = await launch();
    page = await app.firstWindow();
    await expectUi(page.locator('.statusbar')).toContainText('业务服务已连接');
    await page.locator('.studio-project').selectOption(projectId);
    await expectUi(page.locator('.studio-project')).toHaveValue(projectId);
    await page.getByRole('button', { name: '作品与审核', exact: true }).click();
    await expectUi(page.getByRole('alert')).toContainText('找不到已记录的测试片');
    await page.getByRole('button', { name: '按原任务核对收片' }).click();
    await expectUi(page.locator('video')).toHaveAttribute('src', /^blob:/);
    expect(await readFile(received)).toEqual(clip);
    const restoredPreview = page.getByRole('article', { name: '本地测试片' });
    await restoredPreview.getByRole('button', { name: '归档测试片' }).click();
    await expectUi(restoredPreview).toContainText('已交付');
    const archived = await call('archiveSimulationResult', scope);
    expect(archived.file).toBe(path.join(home, 'simulation-archive', 'test-' + attemptId + '.mp4'));
    expect(await readFile(archived.file)).toEqual(clip);
    const manifest = JSON.parse(await readFile(archived.manifest, 'utf8'));
    expect(manifest).toMatchObject({ kind: 'local-simulation', batchId, attemptId, sha256: fingerprint, taskId: archived.taskId });

    // If the intake file is gone after archive, verify and preview the archive.
    await rename(received, received + '.test-hidden-again');
    const fromArchive = await call('previewSimulationResult', scope);
    expect(Buffer.from(fromArchive.base64, 'base64')).toEqual(clip);
    info = await call('overview');
    expect(info.fakeStats.downloads).toBe(1);
    expect(info.fakeStats.wirePosts).toBe(1);
    expect(info.batches).toHaveLength(1);
    expect(info.simulationResults[0]).toMatchObject({ attemptId, review: 'PASSED', archivedAt: archived.archivedAt });
  } finally {
    await app.close();
  }
}, 60000);
