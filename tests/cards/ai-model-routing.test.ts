import { expect, test } from 'vitest';
import { randomBytes, randomUUID } from 'node:crypto';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fixture } from '../helpers.js';
import { startWorkflow } from '../workflow-process.js';
import { FakeOpenAiServer } from '../fakes/openai-server.js';
import { toChatMessages } from '../../services/workflow/src/ai/openai-compatible.js';

/** Every file under `dir` whose bytes contain `needle`. */
function filesContaining(dir: string, needle: string): string[] {
  const hits: string[] = [];
  const bytes = Buffer.from(needle);
  for (const name of readdirSync(dir)) {
    const file = path.join(dir, name);
    const stat = statSync(file);
    if (stat.isDirectory()) hits.push(...filesContaining(file, needle));
    else if (stat.size < 50_000_000 && readFileSync(file).includes(bytes)) hits.push(file);
  }
  return hits;
}

async function setup() {
  const f = fixture();
  const key = 'sk-test-' + randomUUID();
  const server = await new FakeOpenAiServer(key).start();
  const workflow = await startWorkflow(f.dir, randomBytes(32).toString('hex'));
  const project = (await workflow.call('overview')).projects[0];
  const chat = await workflow.call('newChat', { projectId: project.id });
  const settings = {
    activeProvider: 'custom',
    providers: { custom: { baseUrl: server.origin + '/v1', model: 'fake-gpt', priceInputPerMillion: 2, priceOutputPerMillion: 8 } },
  };
  return { f, key, server, workflow, project, chat, settings };
}

test('DSH messages, tool calls and tool results convert to OpenAI-compatible chat messages', () => {
  const messages = toChatMessages({
    messages: [
      { role: 'system', content: [{ type: 'text', text: '系统提示' }] },
      { role: 'developer', content: [{ type: 'tool-addition', toolName: 'x' }] },
      { role: 'user', content: [{ type: 'text', text: '你好' }, { type: 'image' }] },
      { role: 'assistant', content: [{ type: 'tool-call', id: 'c1', name: 'lumi_context_read', arguments: '{"storyId":"a"}' }] },
      { role: 'tool', toolCallId: 'c1', isError: true, content: [{ type: 'text', text: '失败' }] },
    ],
  });
  expect(messages).toEqual([
    { role: 'system', content: '系统提示' },
    { role: 'user', content: '你好[图片]' },
    {
      role: 'assistant',
      content: null,
      tool_calls: [{ id: 'c1', type: 'function', function: { name: 'lumi_context_read', arguments: '{"storyId":"a"}' } }],
    },
    { role: 'tool', tool_call_id: 'c1', content: '[工具出错] 失败' },
  ]);
});

test('real model route: tool loop through the network-less DSH process, usage billing, key never persisted', async () => {
  const { f, key, server, workflow, project, chat, settings } = await setup();
  try {
    await workflow.call('saveAiSettings', settings);
    await workflow.call('setSecrets', { aiKeys: { custom: key } });

    const status = await workflow.call('aiSettings');
    expect(status.keys.find((k: any) => k.provider === 'custom')).toMatchObject({ stored: true });
    expect(JSON.stringify(status)).not.toContain(key);

    const tested = await workflow.call('aiTest', { provider: 'custom' });
    expect(tested).toMatchObject({ ok: true, modelListed: true });

    const result = await workflow.call('chat', { projectId: project.id, id: chat.id, text: '请读取工具替换剧情' });
    const reply = result.messages.at(-1);
    expect(reply.role).toBe('assistant');
    expect(reply.text).toContain('真实模型回复');
    expect(reply.text).toContain('读到了工具替换剧情全文');
    expect(reply.text).toContain('有系统提示');

    // Two completions: tool request, then final text after the real tool result.
    const completions = server.requests.filter((r) => r.path === '/v1/chat/completions');
    expect(completions).toHaveLength(2);
    expect(completions.every((r) => r.authorization === 'Bearer ' + key)).toBe(true);
    expect(completions[0]!.body.model).toBe('fake-gpt');
    expect(completions[0]!.body.tools.map((t: any) => t.function.name)).toContain('lumi_context_read');
    expect(completions[1]!.body.messages.some((m: any) => m.role === 'tool' && m.tool_call_id === 'call-1')).toBe(true);
    // DSH runtime-context reminders (local sandbox paths) never reach the provider.
    const sent = JSON.stringify(completions.map((r) => r.body));
    expect(sent).not.toContain('<system-reminder>');
    expect(sent).not.toContain(f.dir.replaceAll('\\', '\\\\'));

    const usage = await workflow.call('aiUsage');
    expect(usage.byModel).toEqual([
      expect.objectContaining({ provider: 'custom', model: 'fake-gpt', calls: 2, inputTokens: 2400, outputTokens: 600 }),
    ]);
    // 2400 * 2 + 600 * 8 = 9600 micro-CNY.
    expect(usage.byModel[0].estimatedCostCny).toBeCloseTo(0.0096, 6);
    expect(usage.recent[0]).toMatchObject({ projectId: project.id, chatId: chat.id });

    // No video request was created by a conversation turn.
    expect((await workflow.call('overview')).fakeStats.wirePosts).toBe(0);
  } finally {
    await workflow.close();
    await server.close();
  }
  // The key lives only in memory: not in the ledger, DSH sessions, logs or any profile file.
  expect(filesContaining(f.dir, key)).toEqual([]);
});

test('model failures become a clear reply; changing the endpoint drops the key; no model selected uses the offline demo', async () => {
  const { server, workflow, project, chat, settings } = await setup();
  try {
    await workflow.call('saveAiSettings', settings);
    await workflow.call('setSecrets', { aiKeys: { custom: 'sk-wrong-key' } });
    const failed = await workflow.call('chat', { projectId: project.id, id: chat.id, text: '你好' });
    expect(failed.messages.at(-1).text).toContain('Key 无效');
    expect((await workflow.call('aiUsage')).byModel).toEqual([]);
    expect(await workflow.call('aiTest', { provider: 'custom' })).toMatchObject({ ok: false, code: 'AI_KEY_INVALID' });

    const moved = await workflow.call('saveAiSettings', {
      ...settings,
      providers: { custom: { ...settings.providers.custom, baseUrl: 'https://example.invalid/v1' } },
    });
    expect(moved.keysCleared).toEqual(['custom']);
    expect(moved.keys.find((k: any) => k.provider === 'custom').stored).toBe(false);

    const missing = await workflow.call('chat', { projectId: project.id, id: chat.id, text: '再试一次' });
    expect(missing.messages.at(-1).text).toContain('还没有填写这个模型的 Key');

    await workflow.call('saveAiSettings', { activeProvider: null, providers: settings.providers });
    const requestsBefore = server.requests.length;
    const offline = await workflow.call('chat', { projectId: project.id, id: chat.id, text: '请记住：橙色风筝' });
    expect(offline.messages.at(-1).text).toContain('已将这条信息保存在本次会话中');
    expect(server.requests.length).toBe(requestsBefore);

    await expect(
      workflow.call('saveAiSettings', { activeProvider: 'custom', providers: { custom: { baseUrl: 'http://10.0.0.5/v1', model: 'x' } } }),
    ).rejects.toThrow();
  } finally {
    await workflow.close();
    await server.close();
  }
});
