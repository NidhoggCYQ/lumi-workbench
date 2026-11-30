import { test, expect } from 'vitest';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { Ledger } from '../../services/workflow/src/db/client.js';
import { materialLibrary } from '../../services/workflow/src/materials.js';
import { readBridge } from '../../services/workflow/src/tools/read-bridge.js';
import { fixture, workerFile, review } from '../helpers.js';

async function setup() {
  const f = fixture(),
    ledger = new Ledger(workerFile, f.path, f.key);
  await ledger.call('workspace.bootstrap');
  const projectId = 'm0-synthetic-project',
    chat = await ledger.call('workspace.newChat', { projectId });
  const scope = { projectId, id: chat.id };
  const turn = await ledger.call('workspace.startTurn', { ...scope, text: '核对项目资料' });
  const bridge = readBridge(ledger, materialLibrary(process.cwd()));
  const release = bridge.bind({ ...scope, assistantId: turn.assistantId, sessionId: chat.sessionId });
  const call = (tool: string, args: unknown = {}) => bridge.dispatch({ sessionId: chat.sessionId, callId: randomUUID(), tool, args });
  return { f, ledger, scope, chat, bridge, call, release };
}

test('tool registration: reads, limited local edits, quote/confirm/status; no authority fields anywhere', () => {
  const tools = JSON.parse(readFileSync('integrations/agent/dsh/tools.json', 'utf8'));
  expect(tools.map((t: any) => t.name)).toEqual([
    'lumi_project_read',
    'lumi_context_read',
    'lumi_assets_search',
    'lumi_batch_query',
    'lumi_media_command',
    'lumi_story_draft',
    'lumi_video_models',
    'lumi_quote_create',
    'lumi_quote_confirm',
    'lumi_video_status',
    'lumi_video_qc',
    'lumi_video_title_set',
    'lumi_video_cover_set',
  ]);
  // Confirmation is read from the user's own message by the service; the model cannot pass text or amounts.
  const confirm = tools.find((t: any) => t.name === 'lumi_quote_confirm');
  expect(Object.keys(confirm.parameters.properties).sort()).toEqual(['itemNumbers', 'quoteId']);
  for (const tool of tools) {
    expect(tool.parameters.additionalProperties).toBe(false);
    for (const field of ['projectId', 'chatId', 'sessionId', 'approved', 'trusted', 'filePath', 'rawHttp', 'shell', 'videoApiKey'])
      expect(tool.parameters.properties).not.toHaveProperty(field);
  }
});

test('actual source body and hash reach tools; receipt is persisted to the exact assistant message', async () => {
  const { ledger, scope, call, release } = await setup();
  try {
    const result: any = await call('lumi_context_read', { storyId: 'tool-replace' });
    expect(result.data.text).toBe(readFileSync('resources/materials/stories/tool-replace.md', 'utf8'));
    expect(result.data.complete).toBe(true);
    expect(result.authority).toBe('READ_ONLY_REFERENCE_DATA');
    const chat = await ledger.call('workspace.getChat', scope);
    expect(chat.toolTraces).toHaveLength(1);
    expect(chat.toolTraces[0].sourceSha256).toBe(result.data.sha256);
    expect(chat.toolTraces[0].assistantId).toBe(chat.messages[1].id);
    expect(chat.toolTraces[0].status).toBe('SUCCEEDED');
    expect(await ledger.call('list')).toHaveLength(0);
  } finally {
    await release();
    await ledger.close();
  }
});

test('model-supplied authority, path, wrong session and non-read tools fail closed', async () => {
  const { ledger, chat, bridge, call, release } = await setup();
  try {
    for (const args of [{ projectId: 'other' }, { approved: true }, { filePath: 'secrets.txt' }, { rawHttp: 'https://example.invalid' }])
      await expect(call('lumi_project_read', args)).rejects.toThrow('TOOL_ARGUMENTS_DENIED');
    for (const tool of ['RecordUserApproval', 'lumi_generation_request', 'shell'])
      await expect(call(tool, {})).rejects.toThrow('TOOL_REQUEST_DENIED');
    await expect(call('lumi_media_command', {})).rejects.toThrow('TOOL_ARGUMENTS_DENIED');
    await expect(bridge.dispatch({ sessionId: 'foreign', callId: 'call-x', tool: 'lumi_project_read', args: {} })).rejects.toThrow(
      'TOOL_SCOPE_INACTIVE',
    );
    await release();
    await expect(bridge.dispatch({ sessionId: chat.sessionId, callId: 'late', tool: 'lumi_project_read', args: {} })).rejects.toThrow(
      'TOOL_SCOPE_INACTIVE',
    );
    expect(await ledger.call('list')).toHaveLength(0);
  } finally {
    await release();
    await ledger.close();
  }
});

test('wrong project batch and stale content SHA produce distinct persisted failures', async () => {
  const { ledger, scope, call, release } = await setup();
  try {
    const other = { ...review(), projectId: 'another-project' };
    await ledger.call('create', { review: other, sourceEventId: 'other-origin' });
    await expect(call('lumi_batch_query', { batchId: other.batchId })).rejects.toThrow('BATCH_NOT_IN_PROJECT');
    await expect(call('lumi_context_read', { storyId: 'tool-replace', expectedSha256: '0'.repeat(64) })).rejects.toThrow(
      'CONTEXT_VERSION_CHANGED',
    );
    const traces = (await ledger.call('workspace.getChat', scope)).toolTraces;
    expect(traces.map((t: any) => t.code)).toEqual(['BATCH_NOT_IN_PROJECT', 'CONTEXT_VERSION_CHANGED']);
    expect(traces.every((t: any) => t.status === 'FAILED')).toBe(true);
    expect((await ledger.call('counters')).cloudActive).toBe(0);
  } finally {
    await release();
    await ledger.close();
  }
});

test('continue without a bound target only returns candidates and never creates batches', async () => {
  const { ledger, scope, call, release } = await setup();
  try {
    expect(((await call('lumi_batch_query')) as any).data.status).toBe('NOT_FOUND');
    const original = { ...review(), projectId: scope.projectId };
    await ledger.call('create', { review: original, sourceEventId: 'original-event' });
    const found: any = await call('lumi_batch_query');
    expect(found.data.status).toBe('NEEDS_SELECTION');
    expect(found.data.candidates.map((c: any) => c.batchId)).toEqual([original.batchId]);
    const head = await ledger.call('eventHead');
    await call('lumi_batch_query');
    expect(await ledger.call('eventHead')).toEqual(head);
    expect(await ledger.call('list')).toHaveLength(1);
  } finally {
    await release();
    await ledger.close();
  }
});

test('candidate pagination remains project-scoped and stable when another batch arrives', async () => {
  const { ledger, scope, call, release } = await setup();
  try {
    const ids: string[] = [];
    for (let i = 0; i < 4; i++) {
      const r = { ...review(), projectId: i === 1 ? 'foreign-project' : scope.projectId };
      await ledger.call('create', { review: r, sourceEventId: 'page-origin-' + i });
      if (i !== 1) ids.unshift(r.batchId);
    }
    const first: any = await call('lumi_batch_query', { limit: 2 });
    expect(first.data.candidates.map((r: any) => r.batchId)).toEqual(ids.slice(0, 2));
    expect(first.data.nextCursor).toBeTypeOf('number');
    const incoming = { ...review(), projectId: scope.projectId };
    await ledger.call('create', { review: incoming, sourceEventId: 'incoming' });
    const next: any = await call('lumi_batch_query', { limit: 2, before: first.data.nextCursor });
    expect(next.data.candidates.map((r: any) => r.batchId)).toEqual(ids.slice(2));
    expect(next.data.nextCursor).toBeNull();
    await expect(call('lumi_batch_query', { before: 0 })).rejects.toThrow('TOOL_ARGUMENTS_DENIED');
  } finally {
    await release();
    await ledger.close();
  }
});

test('an unfinished tool read becomes interrupted after service recovery and is not replayed', async () => {
  const f = fixture();
  let ledger = new Ledger(workerFile, f.path, f.key);
  try {
    await ledger.call('workspace.bootstrap');
    const projectId = 'm0-synthetic-project',
      chat = await ledger.call('workspace.newChat', { projectId });
    const scope = { projectId, id: chat.id, sessionId: chat.sessionId };
    const turn = await ledger.call('workspace.startTurn', { ...scope, text: '读取剧情' });
    const traceId = randomUUID();
    await ledger.call('workspace.toolStart', {
      ...scope,
      assistantId: turn.assistantId,
      traceId,
      callId: 'interrupted-call',
      tool: 'lumi_context_read',
    });
    await ledger.close();
    ledger = new Ledger(workerFile, f.path, f.key);
    await ledger.call('workspace.bootstrap');
    const recovered = await ledger.call('workspace.getChat', scope);
    expect(recovered.sessionId).toBe(chat.sessionId);
    expect(recovered.toolTraces).toHaveLength(1);
    expect(recovered.toolTraces[0]).toMatchObject({ id: traceId, status: 'INTERRUPTED', code: 'PROCESS_INTERRUPTED', sourceSha256: null });
    expect(recovered.messages[1].pending).toBe(false);
    expect(await ledger.call('list')).toHaveLength(0);
    await expect(
      ledger.call('workspace.toolFinish', {
        ...scope,
        assistantId: turn.assistantId,
        traceId,
        status: 'SUCCEEDED',
        label: '迟到完成',
        code: null,
        sourceSha256: null,
      }),
    ).rejects.toThrow('TOOL_TRACE_NOT_RUNNING');
  } finally {
    await ledger.close();
  }
});
