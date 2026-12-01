import { test, expect } from 'vitest';
import { mkdirSync, readFileSync, writeFileSync, copyFileSync } from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { Ledger } from '../../services/workflow/src/db/client.js';
import { materialLibrary } from '../../services/workflow/src/materials.js';
import { fixture, workerFile, review } from '../helpers.js';

async function workspace() {
  const f = fixture();
  const ledger = new Ledger(workerFile, f.path, f.key);
  await ledger.call('workspace.bootstrap');
  const a = await ledger.call('workspace.createProject', { name: '项目甲' });
  const b = await ledger.call('workspace.createProject', { name: '项目乙' });
  const chat = await ledger.call('workspace.newChat', { projectId: a.id });
  return { ledger, f, a, b, chat, scope: { projectId: a.id, id: chat.id } };
}

test('own development-profile import preserves DSH identity and is idempotent', async () => {
  const f = fixture(),
    ledger = new Ledger(workerFile, f.path, f.key);
  const id = randomUUID(),
    sessionId = randomUUID();
  try {
    const legacy = [
      {
        id,
        sessionId,
        title: '原测试会话',
        messages: [
          { role: 'user', text: '只保留这次开发资料' },
          { role: 'assistant', text: '未完成片段', pending: true },
        ],
      },
    ];
    await ledger.call('workspace.bootstrap', { legacy });
    await ledger.call('workspace.bootstrap', { legacy });
    const result = await ledger.call('workspace.getChat', { projectId: 'm0-synthetic-project', id });
    expect(result.sessionId).toBe(sessionId);
    expect(result.messages).toHaveLength(2);
    expect(result.messages[1].text).toBe('未完成片段\n[上次回复已中断；保留原会话，没有自动重发。]');
    expect(result.messages[1].pending).toBe(false);
    expect(await ledger.call('list')).toHaveLength(0);
  } finally {
    await ledger.close();
  }
});

test('project scope rejects reading, writing and completing another project conversation', async () => {
  const { ledger, a, b, chat, scope } = await workspace();
  try {
    for (const [method, extra] of [
      ['workspace.getChat', {}],
      ['workspace.deleteChat', {}],
      ['workspace.saveDraft', { text: '不应写入' }],
      ['workspace.startTurn', { text: '不应发送' }],
      ['workspace.finishTurn', { assistantId: 'absent', text: '不应覆盖' }],
    ] as const)
      await expect(ledger.call(method, { ...extra, id: chat.id, projectId: b.id })).rejects.toThrow('CHAT_NOT_IN_PROJECT');
    expect((await ledger.call('workspace.getChat', scope)).messages).toHaveLength(0);
    expect((await ledger.call('workspace.summary')).projects.map((p: any) => p.id)).toContain(a.id);
  } finally {
    await ledger.close();
  }
});

test('deletion removes a completed ordinary chat while protecting an active reply', async () => {
  const { ledger, a, scope } = await workspace();
  try {
    const other = await ledger.call('workspace.newChat', { projectId: a.id });
    const turn = await ledger.call('workspace.startTurn', { ...scope, text: '只讨论' });
    await ledger.call('workspace.saveDraft', { ...scope, text: '这条草稿随会话一起删除' });
    await expect(ledger.call('workspace.deleteChat', scope)).rejects.toThrow('CHAT_BUSY');
    await ledger.call('workspace.finishTurn', { ...scope, assistantId: turn.assistantId, text: '已完成' });
    await expect(ledger.call('workspace.deleteChat', scope)).resolves.toEqual({ deleted: true });
    await expect(ledger.call('workspace.getChat', scope)).rejects.toThrow('CHAT_NOT_IN_PROJECT');
    const chats = (await ledger.call('workspace.summary')).chats.filter((item: any) => item.projectId === a.id);
    expect(chats.map((item: any) => item.id)).toEqual([other.id]);
  } finally {
    await ledger.close();
  }
});

test('draft and pending-turn recovery survive worker restart without creating generation work', async () => {
  const { ledger, f, scope, chat } = await workspace();
  let restarted: Ledger | undefined;
  try {
    await ledger.call('workspace.startTurn', { ...scope, text: '只讨论，不制作' });
    await ledger.call('workspace.saveDraft', { ...scope, text: '还没发出的下一句话' });
    await ledger.close();
    restarted = new Ledger(workerFile, f.path, f.key);
    await restarted.call('workspace.bootstrap');
    const recovered = await restarted.call('workspace.getChat', scope);
    expect(recovered.sessionId).toBe(chat.sessionId);
    expect(recovered.draft).toBe('还没发出的下一句话');
    expect(recovered.messages[1].pending).toBe(false);
    expect(recovered.messages[1].text).toContain('没有自动重发');
    expect(await restarted.call('list')).toHaveLength(0);
    expect((await restarted.call('counters')).dispatcher).toBe('STOPPED');
  } finally {
    if (restarted) await restarted.close();
    else await ledger.close();
  }
});

test('concurrent replies cannot overwrite another turn or another chat', async () => {
  const { ledger, a, scope } = await workspace();
  try {
    const chat2 = await ledger.call('workspace.newChat', { projectId: a.id });
    const scope2 = { projectId: a.id, id: chat2.id };
    const turn = await ledger.call('workspace.startTurn', { ...scope, text: '甲问题' });
    const turn2 = await ledger.call('workspace.startTurn', { ...scope2, text: '乙问题' });
    await expect(ledger.call('workspace.startTurn', { ...scope, text: '重复进入' })).rejects.toThrow('CHAT_BUSY');
    await expect(ledger.call('workspace.finishTurn', { ...scope2, assistantId: turn.assistantId, text: '错误归属' })).rejects.toThrow(
      'TURN_NOT_PENDING',
    );
    await ledger.call('workspace.finishTurn', { ...scope, assistantId: turn.assistantId, text: '甲答案' });
    await expect(ledger.call('workspace.finishTurn', { ...scope, assistantId: turn.assistantId, text: '重复回执覆盖' })).rejects.toThrow(
      'TURN_NOT_PENDING',
    );
    const second = await ledger.call('workspace.finishTurn', { ...scope2, assistantId: turn2.assistantId, text: '乙答案' });
    expect(second.messages.map((m: any) => m.text)).toEqual(['乙问题', '乙答案']);
  } finally {
    await ledger.close();
  }
});

test('binding requires same project and revision CAS and creates no new production identity', async () => {
  const { ledger, a, b, scope } = await workspace();
  try {
    const batch = { ...review(), projectId: a.id },
      foreign = { ...review(), projectId: b.id };
    await ledger.call('create', { review: batch, sourceEventId: 'event-a' });
    await ledger.call('create', { review: foreign, sourceEventId: 'event-b' });
    const head = await ledger.call('eventHead');
    await expect(ledger.call('workspace.bindBatch', { ...scope, batchId: foreign.batchId, expectedRevision: 0 })).rejects.toThrow(
      'BATCH_NOT_IN_PROJECT',
    );
    const bound = await ledger.call('workspace.bindBatch', { ...scope, batchId: batch.batchId, expectedRevision: 0 });
    expect(bound.boundBatchId).toBe(batch.batchId);
    expect(bound.bindingRevision).toBe(1);
    await expect(ledger.call('workspace.deleteChat', scope)).rejects.toThrow('CHAT_HAS_PRODUCTION_RECORDS');
    await expect(ledger.call('workspace.bindBatch', { ...scope, batchId: null, expectedRevision: 0 })).rejects.toThrow(
      'BINDING_REVISION_CONFLICT',
    );
    await ledger.call('workspace.bindBatch', { ...scope, batchId: null, expectedRevision: 1 });
    expect(await ledger.call('eventHead')).toEqual(head);
    expect(await ledger.call('list')).toHaveLength(2);
    expect((await ledger.call('describeBatch', { batchId: batch.batchId })).approval).toBeNull();
    expect((await ledger.call('describeBatch', { batchId: batch.batchId })).attempt).toBeNull();
  } finally {
    await ledger.close();
  }
});

test('registered material library exposes exact full text and only whitelisted identities', () => {
  const root = process.cwd(),
    library = materialLibrary(root),
    entries = library.list();
  expect(entries.filter((item) => item.kind === 'story')).toHaveLength(5);
  expect(entries.filter((item) => item.kind === 'image')).toHaveLength(2);
  expect(entries.every((item) => !item.channelBound && item.sha256.length === 64)).toBe(true);
  expect(library.get('tool-replace').text).toBe(readFileSync(path.join(root, 'resources/materials/stories/tool-replace.md'), 'utf8'));
  expect(library.get('tool-replace').text!.length).toBeGreaterThan(1000);
  expect(() => library.get('../../secrets')).toThrow('MATERIAL_NOT_FOUND');
});

test('material SHA mismatch fails closed without displaying changed full text', () => {
  const { dir } = fixture(),
    base = path.join(dir, 'materials-fixture');
  mkdirSync(path.join(base, 'build'), { recursive: true });
  mkdirSync(path.join(base, 'resources/materials/stories'), { recursive: true });
  copyFileSync('build/materials-manifest.json', path.join(base, 'build/materials-manifest.json'));
  writeFileSync(path.join(base, 'resources/materials/stories/tool-replace.md'), '未经核验的改写');
  expect(() => materialLibrary(base).get('tool-replace')).toThrow('MATERIAL_INTEGRITY_MISMATCH');
});
