import { test, expect } from 'vitest';
import { mkdtempSync } from 'node:fs';
import { once } from 'node:events';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { MediaClient } from '../../services/workflow/src/media-client.js';
import { readBridge } from '../../services/workflow/src/tools/read-bridge.js';
import { Ledger } from '../../services/workflow/src/db/client.js';
import { materialLibrary } from '../../services/workflow/src/materials.js';
import { fixture, workerFile, cacheRoot } from '../helpers.js';

const scope = () => ({ projectId: 'canvas-test-project', viewId: randomUUID() });
const draft = (s: any, nodeId = 'shape:node-1') => ({
  documentId: s.documentId,
  operationId: randomUUID(),
  expectedRevision: s.revision,
  operations: [{ type: 'createDraftNode', nodeId, title: '本地剧情节点', prompt: '仅编辑草稿', frame: { x: 80, y: 80, w: 360, h: 300 } }],
});
async function setup() {
  const home = mkdtempSync(path.join(cacheRoot, 'profiles/canvas-service-')),
    client = new MediaClient({ cacheRoot, home });
  await client.ready;
  const view = scope();
  const state = await client.call('open', { ...view, name: '隔离画布' });
  return { client, view, state, home };
}

test('the real media process requires explicit UI handoff and preserves one receipt through UI/Agent editing', async () => {
  const { client, view, state } = await setup();
  try {
    const command = draft(state);
    await expect(
      client.call('agentApply', { projectId: view.projectId, chatId: 'chat-a', sessionId: 'session-a', command }),
    ).rejects.toThrow('CANVAS_PAUSE_REQUIRED');
    await client.call('pause', { ...view, revision: state.revision, chatId: 'chat-a' });
    await expect(
      client.call('agentApply', { projectId: view.projectId, chatId: 'chat-b', sessionId: 'session-b', command }),
    ).rejects.toThrow('CANVAS_PAUSE_REQUIRED');
    const result = await client.call('agentApply', { projectId: view.projectId, chatId: 'chat-a', sessionId: 'session-a', command });
    expect(result.videoRequests).toBe(0);
    expect(await client.call('agentApply', { projectId: view.projectId, chatId: 'chat-a', sessionId: 'session-a', command })).toEqual(
      result,
    );
    await expect(
      client.call('agentApply', {
        projectId: view.projectId,
        chatId: 'chat-a',
        sessionId: 'session-a',
        command: { ...command, operations: [{ type: 'renameNode', nodeId: 'shape:node-1', title: '篡改同一操作' }] },
      }),
    ).rejects.toThrow('OPERATION_ID_CONFLICT');
    const editing = await client.call('resume', view);
    const uiCommand = {
      documentId: state.documentId,
      operationId: randomUUID(),
      expectedRevision: editing.revision,
      command: {
        type: 'canvas.apply',
        operations: [
          { type: 'upsert_card', card: { ...editing.snapshot.cards[0], prompt: '用户修改后的正文' } },
          { type: 'move_card', cardId: 'shape:node-1', frame: { x: 200, y: 300, w: 360, h: 300 } },
        ],
      },
    };
    const saved = await client.call('applyUi', { ...view, command: uiCommand });
    expect(saved.snapshot.cards[0].prompt).toBe('用户修改后的正文');
    expect(saved.snapshot.frames['shape:node-1'].x).toBe(200);
    expect((await client.call('applyUi', { ...view, command: uiCommand })).receipt).toEqual(saved.receipt);
    await expect(
      client.call('agentApply', { projectId: view.projectId, chatId: 'chat-a', sessionId: 'session-a', command: draft(saved, 'node-2') }),
    ).rejects.toThrow('CANVAS_PAUSE_REQUIRED');
  } finally {
    await client.close();
  }
}, 20000);

test('live ownership, project/view scope, revision conflicts and media forgery are rejected without partial edits', async () => {
  const { client, view, state } = await setup();
  try {
    await expect(client.call('open', { projectId: view.projectId, viewId: randomUUID(), name: '冲突视图' })).rejects.toThrow('EDIT_BUSY');
    await expect(client.call('inspect', { ...view, projectId: 'different-project' })).rejects.toThrow('CANVAS_VIEW_NOT_ACTIVE');
    const original = draft(state),
      card = {
        id: 'fake-output',
        kind: 'generation',
        type: 'image',
        name: '伪造成片',
        prompt: '',
        status: 'idle',
        url: 'https://example.invalid/fake.mp4',
        referenceCardIds: [],
      };
    await expect(
      client.call('applyUi', {
        ...view,
        command: {
          documentId: state.documentId,
          operationId: randomUUID(),
          expectedRevision: state.revision,
          command: { type: 'canvas.apply', operations: [{ type: 'upsert_card', card }] },
        },
      }),
    ).rejects.toThrow('MEDIA_PROJECTION_REQUIRED');
    await expect(
      client.call('applyUi', {
        ...view,
        command: {
          documentId: state.documentId,
          operationId: randomUUID(),
          expectedRevision: 99,
          command: { type: 'canvas.apply', operations: [{ type: 'set_camera', camera: { x: 0, y: 0, z: 1 } }] },
        },
      }),
    ).rejects.toThrow('REVISION_CONFLICT');
    const latest = await client.call('inspect', view);
    expect(latest.revision).toBe(state.revision);
    expect(latest.snapshot.cards).toHaveLength(0);
    await client.call('pause', { ...view, revision: state.revision, chatId: 'chat-a' });
    await expect(
      client.call('agentApply', {
        projectId: view.projectId,
        chatId: 'chat-a',
        sessionId: 'session-a',
        command: { ...original, documentId: 'another-document' },
      }),
    ).rejects.toThrow('DOCUMENT_NOT_IN_PROJECT');
  } finally {
    await client.close();
  }
}, 20000);

test('media process kill fences stale UI immediately, retains document and receipt, and does not affect the business ledger', async () => {
  const { client, view, state, home } = await setup();
  const f = fixture(),
    ledger = new Ledger(workerFile, f.path, f.key);
  let next: MediaClient | undefined;
  try {
    await ledger.call('workspace.bootstrap');
    await client.call('pause', { ...view, revision: state.revision, chatId: 'chat-a' });
    const command = draft(state),
      receipt = await client.call('agentApply', { projectId: view.projectId, chatId: 'chat-a', sessionId: 'session-a', command });
    const before = await client.call('resume', view);
    const child = (client as any).child,
      exited = once(child, 'exit');
    child.kill('SIGKILL');
    await exited;
    expect((await ledger.call('workspace.summary')).projects.length).toBeGreaterThan(0);
    expect(await ledger.call('list')).toHaveLength(0);
    next = new MediaClient({ cacheRoot, home });
    await next.ready;
    const newView = { projectId: view.projectId, viewId: randomUUID() },
      recovered = await next.call('open', { ...newView, name: '同一隔离画布' });
    expect(recovered.documentId).toBe(state.documentId);
    expect(recovered.snapshot.cards[0].id).toBe('shape:node-1');
    expect(recovered.lease.epoch).toBeGreaterThan(before.lease.epoch);
    expect(await next.call('receipt', { ...newView, operationId: command.operationId })).toEqual(receipt);
    await expect(next.call('inspect', view)).rejects.toThrow('CANVAS_VIEW_NOT_ACTIVE');
    await expect(next.call('agentApply', { projectId: view.projectId, chatId: 'chat-a', sessionId: 'session-a', command })).rejects.toThrow(
      'CANVAS_PAUSE_REQUIRED',
    );
  } finally {
    await next?.close();
    await client.close();
    await ledger.close();
  }
}, 20000);

test('DSH media bridge derives authority from the bound chat; model cannot supply lease or project authority', async () => {
  const { client, view, state } = await setup();
  const f = fixture(),
    ledger = new Ledger(workerFile, f.path, f.key);
  let release: (() => Promise<void>) | undefined;
  try {
    await ledger.call('workspace.bootstrap');
    const project = await ledger.call('workspace.createProject', { name: '工具测试项目' }),
      chat = await ledger.call('workspace.newChat', { projectId: project.id });
    const ownView = { projectId: project.id, viewId: randomUUID() },
      own = await client.call('open', { ...ownView, name: project.name });
    const turn = await ledger.call('workspace.startTurn', { projectId: project.id, id: chat.id, text: '修改本地草稿' });
    const bridge = readBridge(ledger, materialLibrary(process.cwd()), {
      lookup: (projectId) => client.call('lookup', { projectId }),
      apply: (scope, command) =>
        client.call('agentApply', { projectId: scope.projectId, chatId: scope.id, sessionId: scope.sessionId, command }),
    });
    release = bridge.bind({ projectId: project.id, id: chat.id, assistantId: turn.assistantId, sessionId: chat.sessionId });
    const command = draft(own),
      call = (args: any) => bridge.dispatch({ sessionId: chat.sessionId, callId: randomUUID(), tool: 'lumi_media_command', args });
    for (const forged of [{ projectId: view.projectId }, { leaseEpoch: 1 }, { approved: true }])
      await expect(call({ ...command, ...forged })).rejects.toThrow('TOOL_ARGUMENTS_DENIED');
    await expect(call(command)).rejects.toThrow('CANVAS_PAUSE_REQUIRED');
    await client.call('pause', { ...ownView, revision: own.revision, chatId: chat.id });
    const result = await call(command);
    expect(result.authority).toBe('LOCAL_MEDIA_WRITE_NO_GENERATION');
    const saved = await ledger.call('workspace.getChat', { projectId: project.id, id: chat.id });
    expect(saved.toolTraces.map((t: any) => t.status)).toEqual(['FAILED', 'SUCCEEDED']);
    expect(saved.toolTraces[1].assistantId).toBe(turn.assistantId);
    expect(await ledger.call('list')).toHaveLength(0);
  } finally {
    await release?.();
    await client.close();
    await ledger.close();
  }
}, 20000);
