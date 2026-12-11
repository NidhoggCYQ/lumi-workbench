import { expect, test } from 'vitest';
import { randomBytes, randomUUID, createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { clock, fixture, workerFile } from '../helpers.js';
import { Ledger } from '../../services/workflow/src/db/client.js';
import { startWorkflow } from '../workflow-process.js';
import { ScriptedModel, type Script } from '../fakes/scripted-model.js';
import { FakeVideoPlatforms } from '../fakes/video-platforms.js';

const video = readFileSync(path.join(process.cwd(), 'vendor/beatdesign/tests/fixtures/tiny-black.mp4'));
const PROMPT = '15秒，竖屏9:16，第一人称一镜到底。咕嘎和筋肉狗嫌小扫帚太慢，筋肉狗开来清扫车把满院落叶扫干净。';

/** Plays the AI: quotes on request, calls confirm whenever asked about the quote (even when it should not). */
const script: Script = ({ lastUser, toolResults, history }) => {
  if (toolResults.length) return { text: '工具结果：' + toolResults.at(-1)!.slice(0, 200) };
  if (/报价/.test(lastUser) && !/看起来/.test(lastUser)) {
    return {
      tool: {
        name: 'lumi_quote_create',
        args: {
          modelId: 'wan-3.0',
          resolution: '480p',
          items: [
            {
              title: '满院落叶清扫',
              storyId: 'tool-replace',
              prompt: PROMPT,
              durationSeconds: 15,
              aspectRatio: '9:16',
              roles: ['guga', 'muscle-dog'],
            },
            {
              title: '屋顶积叶',
              storyId: 'tool-replace',
              prompt: PROMPT,
              durationSeconds: 15,
              aspectRatio: '9:16',
              roles: ['guga', 'muscle-dog'],
            },
          ],
        },
      },
    };
  }
  const quoteId = [...history.matchAll(/"quoteId":"(Q-[0-9A-F]+)"/g)].at(-1)?.[1] ?? 'Q-NONE';
  const itemNumbers = /第二条/.test(lastUser) ? [2] : /第一条|第1条|先生成第/.test(lastUser) ? [1] : undefined;
  return { tool: { name: 'lumi_quote_confirm', args: itemNumbers ? { quoteId, itemNumbers } : { quoteId } } };
};

async function setup() {
  const f = fixture();
  const modelKey = 'sk-' + randomUUID(),
    videoKey = 'wan-' + randomUUID();
  const model = await new ScriptedModel(modelKey, script).start();
  const platforms = await new FakeVideoPlatforms(videoKey, video).start();
  const approvalKey = randomBytes(32).toString('hex');
  const configure = async (workflow: Awaited<ReturnType<typeof startWorkflow>>) => {
    await workflow.call('saveAiSettings', {
      activeProvider: 'custom',
      providers: { custom: { baseUrl: model.origin + '/v1', model: 'scripted' } },
    });
    await workflow.call('setSecrets', { aiKeys: { custom: modelKey }, videoKeys: { wan: videoKey } });
    await workflow.call('saveVideoSettings', {
      wan: { baseUrl: platforms.origin + '/wan/api/v1', upstream: { 'wan-3.0': 'legacy-model-override' } },
      videoRoot: path.join(f.dir, 'videos'),
      pollIntervalMs: 0,
    });
  };
  const workflow = await startWorkflow(f.dir, approvalKey);
  await configure(workflow);
  const project = (await workflow.call('overview')).projects[0];
  const chat = await workflow.call('newChat', { projectId: project.id });
  const say = (text: string) => workflow.call('chat', { projectId: project.id, id: chat.id, text });
  return { f, model, platforms, workflow, project, chat, say, approvalKey, configure };
}

async function drain(workflow: { call: (m: string, p?: unknown) => Promise<any> }, until: (jobs: any[]) => boolean) {
  let jobs: any[] = [];
  for (let i = 0; i < 40; i++) {
    await workflow.call('videoTick');
    jobs = await workflow.call('videoJobs');
    if (until(jobs)) return jobs;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error('JOBS_DID_NOT_SETTLE ' + JSON.stringify(jobs.map((j) => [j.itemNo, j.state, j.errorCode])));
}

test('a video quote can be confirmed days after it was created', async () => {
  const f = fixture();
  const ledger = new Ledger(workerFile, f.path, f.key);
  try {
    const scope = { projectId: 'fanying', chatId: 'quote-age-test' };
    const quote = await ledger.call('video.createQuote', {
      ...scope,
      assistantId: 'quote-age-assistant',
      modelId: 'wan-3.0',
      channel: 'wan',
      resolution: '480p',
      items: [
        {
          no: 1,
          title: '长时间后确认的报价',
          category: '工具替换',
          prompt: PROMPT,
          ratio: '9:16',
          durationSeconds: 15,
          amountFen: 450,
          refs: [],
        },
      ],
      totalFen: 450,
      priceVersion: 'test-prices',
      now: clock,
      expiresAt: clock + 30 * 60_000,
    });
    expect(quote).not.toHaveProperty('expiresAt');
    const result = await ledger.call('video.confirm', {
      ...scope,
      quoteId: quote.id,
      itemNumbers: [1],
      expectedAmountFen: 450,
      userMessageId: 'quote-age-user',
      userText: '费用4.50元我确认，开始生成',
      source: 'built-in-chat',
      upstreamModel: 'wan3.0-video',
      now: clock + 7 * 24 * 60 * 60_000,
    });
    expect(result.jobs).toEqual([expect.objectContaining({ state: 'APPROVED', quoteId: quote.id, amountFen: 450 })]);
  } finally {
    await ledger.close();
  }
});

test('legacy video specs require a new confirmation and only unsent old jobs are stopped', async () => {
  const f = fixture();
  let ledger = new Ledger(workerFile, f.path, f.key);
  const scope = { projectId: 'fanying', chatId: 'old-spec-test' };
  const spec = { modelId: 'wan-3.0', channel: 'wan', resolution: '480p' };
  const items = ['已确认未发出', '平台已受理', '发送中断', '仍待确认', '旧平台模型'].map((title, index) => ({
    no: index + 1,
    title,
    storyId: 'tool-replace',
    category: '工具替换',
    prompt: PROMPT,
    ratio: '9:16',
    durationSeconds: 15,
    amountFen: 450,
    refs: [],
  }));
  const create = (values: typeof spec, entries = items) =>
    ledger.call('video.createQuote', {
      ...scope,
      ...values,
      items: entries,
      assistantId: randomUUID(),
      totalFen: entries.length * 450,
      priceVersion: 'test-prices',
      now: clock,
    });
  const confirm = (quoteId: string, itemNumbers: number[], upstreamModel = 'wan3.0-video') =>
    ledger.call('video.confirm', {
      ...scope,
      quoteId,
      itemNumbers,
      upstreamModel,
      expectedAmountFen: itemNumbers.length * 450,
      userMessageId: randomUUID(),
      userText: '我确认，开始生成',
      source: 'built-in-chat',
      now: clock,
    });
  try {
    await expect(create({ ...spec, resolution: '720p' })).rejects.toThrow('VIDEO_SPEC_LOCKED');
    await expect(create({ ...spec, modelId: 'seedance-2.0', channel: 'seedance' })).rejects.toThrow('VIDEO_SPEC_LOCKED');
    const original = await create(spec);
    await expect(confirm(original.id, [1], 'legacy-model-override')).rejects.toThrow('VIDEO_SPEC_LOCKED');
    const { jobs } = await confirm(original.id, [1, 2, 3, 5]);
    const [unsent, accepted, interrupted, overridden] = jobs;
    for (const { id } of [accepted, interrupted]) await ledger.call('video.markSending', { jobId: id });
    await ledger.call('video.markAccepted', { jobId: accepted.id, taskId: 'old-platform-task', nextPollAt: clock });
    await ledger.close();
    const legacy = new DatabaseSync(f.path);
    try {
      legacy.prepare("UPDATE video_quotes SET resolution = '720p' WHERE id = ?").run(original.id);
      legacy.prepare("UPDATE video_jobs SET resolution = '720p' WHERE quoteId = ? AND itemNo <> 5").run(original.id);
      legacy.prepare("UPDATE video_jobs SET upstreamModel = 'legacy-model-override' WHERE id = ?").run(overridden.id);
    } finally {
      legacy.close();
    }
    ledger = new Ledger(workerFile, f.path, f.key);
    await expect(confirm(original.id, [4])).rejects.toThrow('VIDEO_SPEC_LOCKED');
    const migrated = await ledger.call('video.listQuotes', { chatId: scope.chatId });
    expect(migrated[0]).toMatchObject({
      resolution: '720p',
      pendingItemNumbers: [4],
      confirmations: [expect.objectContaining({ amountFen: 1800 })],
    });
    expect(migrated[0].jobs).toEqual([
      expect.objectContaining({ id: unsent.id, state: 'VOID_NOT_CREATED', errorCode: 'VIDEO_SPEC_LOCKED' }),
      expect.objectContaining({ id: accepted.id, state: 'ACCEPTED', resolution: '720p', taskId: 'old-platform-task' }),
      expect.objectContaining({ id: interrupted.id, state: 'UNKNOWN', errorCode: 'PROCESS_INTERRUPTED' }),
      expect.objectContaining({ id: overridden.id, state: 'VOID_NOT_CREATED', errorCode: 'VIDEO_SPEC_LOCKED' }),
    ]);
    await expect(ledger.call('video.markSending', { jobId: unsent.id })).rejects.toThrow('VIDEO_SPEC_LOCKED');
    await expect(ledger.call('video.observe', { jobId: accepted.id, status: { state: 'running' } })).resolves.toMatchObject({
      state: 'RUNNING',
    });
    await ledger.call('video.saveSettings', { settings: { dailyLimitFen: 1350 } });
    const revised = await create(spec, [{ ...items[3]!, no: 1 }]);
    expect(revised.items[0].videoId).toBe(original.items[3].videoId);
    const fresh = await confirm(revised.id, [1]);
    await expect(ledger.call('video.markSending', { jobId: fresh.jobs[0].id })).resolves.toMatchObject({ state: 'SENDING' });
  } finally {
    await ledger.close();
  }
});

test('requoting a draft preserves its video identity and makes the old prices unconfirmable', async () => {
  const f = fixture();
  const ledger = new Ledger(workerFile, f.path, f.key);
  const scope = { projectId: 'fanying', chatId: 'draft-revision' };
  const item = (no: number, title: string) => ({
    no,
    title,
    storyId: 'tool-replace',
    category: '工具替换',
    prompt: PROMPT,
    ratio: '9:16',
    durationSeconds: 15,
    amountFen: 450,
    refs: [],
  });
  const create = (items: Record<string, unknown>[], overrides = {}) =>
    ledger.call('video.createQuote', {
      ...scope,
      assistantId: randomUUID(),
      modelId: 'wan-3.0',
      channel: 'wan',
      resolution: '480p',
      items,
      totalFen: items.length * 450,
      priceVersion: 'test-prices',
      now: clock,
      ...overrides,
    });
  const daily = async () => (await ledger.call('video.dailyRows', { projectId: scope.projectId })).rows;
  const confirm = (quoteId: string, itemNo: number) =>
    ledger.call('video.confirm', {
      ...scope,
      quoteId,
      itemNumbers: [itemNo],
      expectedAmountFen: 450,
      userMessageId: randomUUID(),
      userText: '费用4.50元我确认，开始生成',
      source: 'built-in-chat',
      upstreamModel: 'wan3.0-video',
      now: clock,
    });
  try {
    await ledger.call('workspace.bootstrap', { legacy: [] });
    const original = await create([item(1, '大电锯'), item(2, '鼓风机'), item(3, '保留条目')]);
    const initialRows = await daily();
    await ledger.call('video.dailyEdit', {
      projectId: scope.projectId,
      quoteId: original.id,
      itemNo: 1,
      change: { field: 'title', value: '我的发布标题' },
    });
    await expect(
      create([{ ...item(1, '其他会话'), replaces: { quoteId: original.id, itemNo: 1 } }], {
        chatId: 'unrelated-chat',
      }),
    ).rejects.toThrow('VIDEO_QUOTE_REPLACEMENT_NOT_PENDING');
    const revised = await create([
      { ...item(1, '改名后的大电锯'), replaces: { quoteId: original.id, itemNo: 1 } },
      { ...item(2, '鼓风机'), durationSeconds: 13 },
    ]);
    expect(await daily()).toEqual([
      expect.objectContaining({ quoteId: revised.id, videoId: initialRows[0].videoId, publishTitle: '我的发布标题' }),
      expect.objectContaining({ quoteId: revised.id, videoId: initialRows[1].videoId, durationSeconds: 13 }),
      expect.objectContaining({ quoteId: original.id, videoId: initialRows[2].videoId }),
    ]);
    await expect(confirm(original.id, 1)).rejects.toThrow('VIDEO_QUOTE_DRAFT_CLOSED');
    await expect(confirm(original.id, 2)).rejects.toThrow('VIDEO_QUOTE_DRAFT_CLOSED');
    await confirm(original.id, 3);
    const deleteDrafts = (rows: { quoteId: string; itemNo: number }[]) =>
      ledger.call('video.dailyDeleteDrafts', { projectId: scope.projectId, rows, now: clock });
    const draft = { quoteId: revised.id, itemNo: 1 };
    await expect(deleteDrafts([draft, { quoteId: original.id, itemNo: 3 }])).rejects.toThrow('DAILY_DRAFT_ALREADY_SUBMITTED');
    expect(await daily()).toHaveLength(3);
    expect(await deleteDrafts([draft])).toEqual({ deleted: 1 });
    expect(await deleteDrafts([draft])).toEqual({ deleted: 0 });
    expect(await daily()).toHaveLength(2);
    await expect(confirm(revised.id, 1)).rejects.toThrow('VIDEO_QUOTE_DRAFT_CLOSED');
    await confirm(revised.id, 2);
    const independent = await create([{ ...item(1, '鼓风机'), newVideo: true }]);
    expect((await daily()).filter((row: { title: string }) => row.title === '鼓风机')).toHaveLength(2);
    expect(independent.pendingItemNumbers).toEqual([1]);
    const updatedIndependent = await create([item(1, '鼓风机')]);
    expect(updatedIndependent.items[0].videoId).toBe(independent.items[0].videoId);
    await create([{ ...item(1, '鼓风机'), newVideo: true }]);
    await expect(create([item(1, '鼓风机')])).rejects.toThrow('VIDEO_QUOTE_REPLACEMENT_AMBIGUOUS');
  } finally {
    await ledger.close();
  }
});

test('successful remakes keep one sequence and receive v2 and v3 output names', async () => {
  const { workflow, say, platforms, model } = await setup();
  try {
    for (let count = 1; count <= 3; count += 1) {
      await say('按工具替换做两条，用 Wan 3.0，480P，帮我报价');
      await say('先生成第一条，4.50元我确认');
      const jobs = await drain(workflow, (rows) => rows.length === count && rows.every((job) => job.state === 'SAVED'));
      const files = jobs.map((job) => path.basename(job.filePath)).sort();
      expect(files).toEqual(Array.from({ length: count }, (_, index) => '1-满院落叶清扫-v' + (index + 1) + '.mp4'));
      expect(jobs.every((job) => job.sequenceNo === 1 && job.plannedFilePath === null)).toBe(true);
    }
    expect(platforms.creates).toHaveLength(3);
  } finally {
    await workflow.close();
    await platforms.close();
    await model.close();
  }
});

test('a missing platform receipt can be associated with the original task without another submission', async () => {
  const { workflow, say, platforms, model } = await setup();
  try {
    platforms.mode = 'drop';
    await say('按工具替换做两条，用 Wan 3.0，480P，帮我报价');
    await say('先生成第一条，4.50元我确认');
    const [unknown] = await drain(workflow, (jobs) => jobs.length === 1 && jobs[0].state === 'UNKNOWN');
    const attach = (taskId: string) => workflow.call('videoAttachTask', { jobId: unknown.id, taskId });
    await expect(attach('not-a-real-task-id')).rejects.toThrow('VIDEO_PLATFORM_TASK_NOT_FOUND');
    expect(await workflow.call('videoJob', { jobId: unknown.id })).toMatchObject({ state: 'UNKNOWN', taskId: null });
    const [taskId] = platforms.tasks.keys();
    expect(taskId).toBeTruthy();
    await attach(taskId!);
    const [saved] = await drain(workflow, (jobs) => jobs[0]?.state === 'SAVED');
    expect(saved).toMatchObject({ id: unknown.id, state: 'SAVED', taskId });
    expect(platforms.creates).toHaveLength(1);
    await expect(attach(taskId!)).rejects.toThrow('VIDEO_JOB_STATE_CONFLICT');
    await expect(workflow.call('videoMarkNotCreated', { jobId: saved.id, note: '人工核对' })).rejects.toThrow('VIDEO_JOB_STATE_CONFLICT');

    await say('第二条也可以，开始生成');
    const jobs = await drain(workflow, (list) => list.length === 2 && list.some((job) => job.state === 'UNKNOWN'));
    const other = jobs.find((job) => job.state === 'UNKNOWN');
    await expect(workflow.call('videoAttachTask', { jobId: other.id, taskId })).rejects.toThrow('VIDEO_TASK_ID_IN_USE');
    expect(platforms.creates).toHaveLength(2);
  } finally {
    await workflow.close();
    await platforms.close();
    await model.close();
  }
});

test('marking a verified missing task releases its slot and preserves the original record', async () => {
  const { workflow, say, platforms, model } = await setup();
  try {
    const { settings } = await workflow.call('videoSettings');
    await workflow.call('saveVideoSettings', { ...settings, concurrency: { wan: 1 } });
    platforms.mode = 'server500';
    await say('按工具替换做两条，用 Wan 3.0，480P，帮我报价');
    await say('先生成第一条，4.50元我确认');
    const [unknown] = await drain(workflow, (jobs) => jobs.length === 1 && jobs[0].state === 'UNKNOWN');
    platforms.mode = 'ok';
    await say('第二条也可以，开始生成');
    const waiting = await drain(workflow, (jobs) => jobs.some((job) => job.state === 'APPROVED'));
    expect(waiting).toHaveLength(2);
    expect(platforms.creates).toHaveLength(1);
    expect(platforms.tasks.size).toBe(0);
    const note = '核对百炼业务空间的任务管理记录，确认没有这条任务。';
    await workflow.call('videoMarkNotCreated', { jobId: unknown.id, note });
    const jobs = await drain(workflow, (list) => list.some((job) => job.state === 'SAVED'));
    expect(jobs).toContainEqual(expect.objectContaining({ id: unknown.id, state: 'VOID_NOT_CREATED', errorMessage: note }));
    expect(jobs.find((job) => job.state === 'SAVED')).toMatchObject({ itemNo: 2 });
    expect(platforms.creates).toHaveLength(2);
    expect(platforms.tasks.size).toBe(1);
  } finally {
    await workflow.close();
    await platforms.close();
    await model.close();
  }
});

test("quote in chat → only the user's real reply confirms → one submission per item → download into the folder rules", async () => {
  const { f, model, platforms, workflow, say, project } = await setup();
  try {
    // 1. Quote. Nothing is submitted.
    let chat = await say('按工具替换做两条，用 Wan 3.0，480P，帮我报价');
    expect(chat.videoQuotes).toHaveLength(1);
    const quote = chat.videoQuotes[0];
    expect(quote).toMatchObject({ modelId: 'wan-3.0', resolution: '480p', totalFen: 900, status: 'OPEN' });
    expect(quote.items.map((i: any) => i.amountFen)).toEqual([450, 450]);
    expect(platforms.creates).toHaveLength(0);
    const dailyKey = { projectId: project.id, quoteId: quote.id, itemNo: 1 };
    const before = await workflow.call('dailyRows', { projectId: project.id });
    expect(before.rows).toHaveLength(2);
    expect(before.rows[0]).toMatchObject({ title: '满院落叶清扫', progress: 'pending', jobId: null });
    await workflow.call('dailyEdit', { ...dailyKey, change: { field: 'title', value: '扫完满院落叶' } });
    await expect(
      workflow.call('dailyEdit', { ...dailyKey, projectId: 'fanying', change: { field: 'progress', value: 'published' } }),
    ).rejects.toThrow('DAILY_ROW_NOT_IN_PROJECT');

    // 2. The AI tries to confirm although the user only asked a question → refused.
    chat = await say('这个报价看起来怎么样？');
    expect(chat.messages.at(-1).text).toContain('VIDEO_CONFIRM_NOT_EXPLICIT');
    // 3. The user names a different amount → refused.
    chat = await say('费用9.99元我确认，开始生成');
    expect(chat.messages.at(-1).text).toContain('VIDEO_CONFIRM_AMOUNT_MISMATCH');
    // 4. Negation wins even with a confirm word in the sentence.
    chat = await say('先不要生成，我确认一下剧情');
    expect(chat.messages.at(-1).text).toContain('VIDEO_CONFIRM_NOT_EXPLICIT');
    expect(await workflow.call('videoJobs')).toHaveLength(0);
    await workflow.call('videoTick');
    expect(platforms.creates).toHaveLength(0);

    // 5. Real confirmation for the first item only.
    chat = await say('先生成第一条，4.50元我确认');
    expect(chat.messages.at(-1).text).toContain('"confirmed":true');
    const confirmed = chat.videoQuotes[0];
    expect(confirmed.confirmations).toHaveLength(1);
    expect(confirmed.confirmations[0]).toMatchObject({ userText: '先生成第一条，4.50元我确认', amountFen: 450, source: 'built-in-chat' });
    expect(confirmed.status).toBe('OPEN'); // item 2 still awaits confirmation

    const jobs = await drain(workflow, (all) => all.every((j) => j.state === 'SAVED'));
    expect(jobs).toHaveLength(1);
    expect(platforms.creates).toHaveLength(1);
    const sent = platforms.creates[0]!.body;
    expect(sent.model).toBe('wan3.0-video');
    expect(sent.input.prompt).toBe(PROMPT);
    expect(sent.parameters).toMatchObject({ resolution: '480P', ratio: '9:16', duration: 15, prompt_extend: false });
    expect(sent.input.media).toHaveLength(2);
    expect(sent.input.media[0].url.startsWith('data:image/jpeg;base64,')).toBe(true);
    expect(sent.input.media[1].url.startsWith('data:image/png;base64,')).toBe(true);

    // Saved per the storage rules: <M月D日>-Wan3.0\<剧情类别>\<序号>-<视频名>-v1.mp4 with 原片/废片 folders.
    const created = new Date(jobs[0].createdAt);
    const folder = path.join(f.dir, 'videos', `${created.getMonth() + 1}月${created.getDate()}日-Wan3.0`, '工具替换');
    expect(jobs[0].filePath).toBe(path.join(folder, '1-满院落叶清扫-v1.mp4'));
    expect(existsSync(path.join(folder, '原片'))).toBe(true);
    expect(existsSync(path.join(folder, '废片'))).toBe(true);
    expect(jobs[0].sha256).toBe(createHash('sha256').update(video).digest('hex'));
    expect(readFileSync(jobs[0].filePath).equals(video)).toBe(true);

    // 6. Confirming the same item again cannot create a second job.
    chat = await say('先生成第一条，4.50元我确认，开始生成');
    expect(chat.messages.at(-1).text).toContain('VIDEO_ITEM_ALREADY_CONFIRMED');
    // 7. The second item, confirmed later, gets the next sequence number in the same group.
    chat = await say('第二条也可以，开始生成');
    const all = await drain(workflow, (list) => list.length === 2 && list.every((j) => j.state === 'SAVED'));
    expect(all.map((j: any) => path.basename(j.filePath)).sort()).toEqual(['1-满院落叶清扫-v1.mp4', '2-屋顶积叶-v1.mp4']);
    expect(platforms.creates).toHaveLength(2);
    expect(chat.videoQuotes[0].status).toBe('CONFIRMED');
    expect(model.calls).toBeGreaterThan(0);
    const first = all.find((job) => job.itemNo === 1);
    expect(first.publishTitle).toBe('扫完满院落叶');
    const derivative = path.join(folder, '1-满院落叶清扫-v1-剪辑.mp4');
    writeFileSync(derivative, Buffer.from('edited evidence'));
    await workflow.call('videoSaveAccounts', { accounts: [{ name: '发布测试', suffix: 'TEST' }] });
    await workflow.call('dailyEdit', { ...dailyKey, change: { field: 'account', value: 'TEST' } });
    const sync = () => workflow.call('dailySync', { projectId: project.id, rows: [{ quoteId: quote.id, itemNo: 1 }] });
    expect((await sync()).results[0].status).toBe('updated');
    const published = path.join(folder, '1-满院落叶清扫-v1-剪辑-TEST.mp4');
    const archived = path.join(folder, '原片', '1-满院落叶清扫-v1.mp4');
    expect(readFileSync(published).toString()).toBe('edited evidence');
    expect(readFileSync(archived)).toEqual(video);
    expect((await workflow.call('dailyRows', { projectId: project.id })).rows[0]).toMatchObject({
      sequenceNo: 1,
      progress: 'published',
      cloudState: 'SAVED',
      filePath: archived,
      derivativePaths: [published],
    });
    writeFileSync(derivative, Buffer.from('a different cut'));
    expect((await sync()).results[0]).toMatchObject({ status: 'error', code: 'DAILY_AMBIGUOUS_FILES' });
    expect(readFileSync(published).toString()).toBe('edited evidence');
    unlinkSync(derivative);
    await workflow.call('dailyEdit', { ...dailyKey, change: { field: 'progress', value: 'discarded' } });
    expect((await sync()).results[0].status).toBe('updated');
    const discarded = path.join(folder, '废片', '1-满院落叶清扫-v1.mp4');
    expect(readFileSync(discarded)).toEqual(video);
    await workflow.call('dailyEdit', { ...dailyKey, change: { field: 'progress', value: 'succeeded' } });
    expect((await sync()).results[0].status).toBe('updated');
    expect(existsSync(discarded)).toBe(true);
    await workflow.call('dailyEdit', { ...dailyKey, change: { field: 'account', value: 'TEST' } });
    expect((await sync()).results[0].status).toBe('updated');
    expect(readFileSync(archived)).toEqual(video);
    expect(readFileSync(published).toString()).toBe('edited evidence');
    expect(platforms.creates).toHaveLength(2);
  } finally {
    await workflow.close();
    await platforms.close();
    await model.close();
  }
});

test('lost reply stays UNKNOWN across restart and is never resent; a definite 401 is recorded as rejected', async () => {
  const { f, model, platforms, workflow: first, say, approvalKey, configure } = await setup();
  let workflow = first;
  try {
    await say('按工具替换做两条，帮我报价');
    platforms.mode = 'drop';
    await say('先生成第一条，确认');
    let jobs = await drain(workflow, (list) => list.length === 1 && list[0].state === 'UNKNOWN');
    expect(platforms.tasks.size).toBe(1); // the platform DID create it — so it may be charged
    platforms.mode = 'ok';

    await workflow.close();
    workflow = await startWorkflow(f.dir, approvalKey);
    await configure(workflow);
    for (let i = 0; i < 5; i++) await workflow.call('videoTick');
    jobs = await workflow.call('videoJobs');
    expect(jobs).toHaveLength(1);
    expect(jobs[0].state).toBe('UNKNOWN');
    expect(platforms.creates).toHaveLength(1);

    // Rejection: the platform refuses with 401 → not created, not charged.
    platforms.mode = 'reject401';
    const project = (await workflow.call('overview')).projects[0];
    const chats = (await workflow.call('overview')).chats.filter((c: any) => c.projectId === project.id);
    await workflow.call('chat', { projectId: project.id, id: chats[0].id, text: '第二条可以，开始生成' });
    jobs = await drain(workflow, (list) => list.length === 2 && list.some((j) => j.state === 'REJECTED'));
    expect(jobs.find((j: any) => j.state === 'REJECTED')).toMatchObject({ errorCode: 'InvalidApiKey' });
    expect(platforms.tasks.size).toBe(1);
  } finally {
    platforms.mode = 'ok';
    await workflow.close();
    await platforms.close();
    await model.close();
  }
});

test('same-day multi-batch folder rules support batchDate auto-increment (-2/-3), newBatch, explicit batchNo, and DailyPanel grouping', async () => {
  const { f, model, platforms, workflow } = await setup();
  const sessionKey = randomUUID();
  const mcp = (tool: string, args: object) => workflow.call('mcpCall', { sessionKey, client: 'codex', tool, args });
  try {
    // Simulate an existing batch 1 folder on disk for 2026-12-03 under fanying video root.
    const fanyingRoot = path.join(f.dir, 'videos', '凡应');
    mkdirSync(path.join(fanyingRoot, '12月3日-Wan3.0', '工具替换'), { recursive: true });

    // 1. Quoting with batchDate='2026-12-03' detects existing batch 1 on disk and auto-assigns batchNo=2 (12月3日-Wan3.0-2).
    const quote2 = await mcp('lumi_quote_create', {
      project: 'fanying',
      modelId: 'wan-3.0',
      resolution: '480p',
      batchDate: '2026-12-03',
      items: [
        {
          title: '压路机压碎石',
          publishTitle: '双钢轮压路机一趟压平院子！',
          storyId: 'tool-replace',
          prompt: PROMPT,
          durationSeconds: 13,
          aspectRatio: '9:16',
          roles: ['guga', 'leina'],
        },
        {
          title: '旋耕机翻硬地',
          publishTitle: '旋耕拖拉机一趟翻透硬菜地！',
          storyId: 'tool-replace',
          prompt: PROMPT,
          durationSeconds: 13,
          aspectRatio: '9:16',
          roles: ['guga', 'leina'],
        },
      ],
    });
    expect(quote2).toMatchObject({
      batchDate: '2026-12-03',
      batchNo: 2,
      batchFolder: '12月3日-Wan3.0-2',
    });

    // Confirm item 1 first, then item 2 separately — both share 12月3日-Wan3.0-2 and number sequentially from 1-.
    const confirmed1 = await mcp('lumi_quote_confirm', {
      quoteId: quote2.quoteId,
      itemNumbers: [1],
      userConfirmation: '第1条我确认，开始生成',
    });
    expect(confirmed1).toMatchObject({ batchDate: '2026-12-03', batchNo: 2, batchFolder: '12月3日-Wan3.0-2' });
    const batch2Folder = path.join(fanyingRoot, '12月3日-Wan3.0-2', '工具替换');
    expect(existsSync(path.join(batch2Folder, '原片'))).toBe(true);
    expect(existsSync(path.join(batch2Folder, '废片'))).toBe(true);

    await drain(workflow, (jobs) => jobs.length === 1 && jobs.every((j) => j.state === 'SAVED'));
    await mcp('lumi_quote_confirm', {
      quoteId: quote2.quoteId,
      itemNumbers: [2],
      userConfirmation: '第2条我也确认，开始生成',
    });
    const batch2Jobs = await drain(workflow, (jobs) => jobs.length === 2 && jobs.every((j) => j.state === 'SAVED'));
    expect(batch2Jobs.map((j: any) => j.filePath).sort()).toEqual([
      path.join(batch2Folder, '1-压路机压碎石-v1.mp4'),
      path.join(batch2Folder, '2-旋耕机翻硬地-v1.mp4'),
    ]);

    // Daily rows expose batchDate='2026-12-03' and batchNo=2 so DailyPanel groups them under 2026-12-03 with a 第2批 badge.
    const daily = (await workflow.call('dailyRows', { projectId: 'fanying' })).rows;
    expect(daily).toHaveLength(2);
    expect(daily.every((row: any) => row.batchDate === '2026-12-03' && row.batchNo === 2)).toBe(true);

    // 2. Explicit remake in batch 2 (batchDate + batchNo: 2) stays in 12月3日-Wan3.0-2 and receives -v2.
    const remake = await mcp('lumi_quote_create', {
      project: 'fanying',
      modelId: 'wan-3.0',
      resolution: '480p',
      batchDate: '2026-12-03',
      batchNo: 2,
      items: [
        {
          title: '压路机压碎石',
          storyId: 'tool-replace',
          prompt: PROMPT,
          durationSeconds: 13,
          aspectRatio: '9:16',
          roles: ['guga', 'leina'],
        },
      ],
    });
    expect(remake).toMatchObject({ batchDate: '2026-12-03', batchNo: 2, batchFolder: '12月3日-Wan3.0-2' });
    await mcp('lumi_quote_confirm', { quoteId: remake.quoteId, userConfirmation: '确认重做，开始生成' });
    const afterRemake = await drain(workflow, (jobs) => jobs.length === 3 && jobs.every((j) => j.state === 'SAVED'));
    expect(afterRemake.map((j: any) => j.filePath)).toContain(path.join(batch2Folder, '1-压路机压碎石-v2.mp4'));

    // 3. Another new batch on the same date (newBatch: true) automatically allocates batch 3 (12月3日-Wan3.0-3) starting at 1-.
    const quote3 = await mcp('lumi_quote_create', {
      project: 'fanying',
      modelId: 'wan-3.0',
      resolution: '480p',
      batchDate: '2026-12-03',
      newBatch: true,
      items: [
        {
          title: '压路机压碎石',
          storyId: 'tool-replace',
          prompt: PROMPT,
          durationSeconds: 13,
          aspectRatio: '9:16',
          roles: ['guga', 'leina'],
        },
      ],
    });
    expect(quote3).toMatchObject({ batchDate: '2026-12-03', batchNo: 3, batchFolder: '12月3日-Wan3.0-3' });
    await mcp('lumi_quote_confirm', { quoteId: quote3.quoteId, userConfirmation: '第3批我确认，开始生成' });
    const afterBatch3 = await drain(workflow, (jobs) => jobs.length === 4 && jobs.every((j) => j.state === 'SAVED'));
    const batch3Folder = path.join(fanyingRoot, '12月3日-Wan3.0-3', '工具替换');
    expect(afterBatch3.map((j: any) => j.filePath)).toContain(path.join(batch3Folder, '1-压路机压碎石-v1.mp4'));

    // 4. Conflicting batchNo + newBatch is rejected.
    await expect(
      mcp('lumi_quote_create', {
        project: 'fanying',
        modelId: 'wan-3.0',
        resolution: '480p',
        batchNo: 2,
        newBatch: true,
        items: [
          {
            title: '冲突测试',
            storyId: 'tool-replace',
            prompt: PROMPT,
            durationSeconds: 13,
            aspectRatio: '9:16',
            roles: ['guga', 'leina'],
          },
        ],
      }),
    ).rejects.toThrow('VIDEO_BATCH_ARGS_CONFLICT');

    // 5. HappyWan uses the same Alibaba Bailian key/workspace, separates its folder (12月3日-HappyWan),
    // supports up to 45s, and sends a clean HappyWan payload without legacy prompt_extend/negative_prompt.
    const hwModels = await mcp('lumi_video_models', {});
    expect(hwModels.models.map((m: { modelId: string }) => m.modelId)).toEqual(['wan-3.0', 'happywan']);
    const hwQuote = await mcp('lumi_quote_create', {
      project: 'fanying',
      modelId: 'happywan',
      resolution: '480p',
      batchDate: '2026-12-03',
      items: [
        {
          title: '雪球机狂喷雪球',
          storyId: 'tool-replace',
          prompt: PROMPT,
          durationSeconds: 45,
          aspectRatio: '9:16',
          roles: ['guga', 'luohua'],
        },
      ],
    });
    expect(hwQuote).toMatchObject({
      model: 'HappyWan',
      total: '¥13.50',
      batchDate: '2026-12-03',
      batchNo: 1,
      batchFolder: '12月3日-HappyWan',
    });
    await mcp('lumi_quote_confirm', { quoteId: hwQuote.quoteId, userConfirmation: '开始制作' });
    const afterHw = await drain(workflow, (jobs) => jobs.length === 5 && jobs.every((j) => j.state === 'SAVED'));
    const hwFolder = path.join(fanyingRoot, '12月3日-HappyWan', '工具替换');
    expect(afterHw.map((j: any) => j.filePath)).toContain(path.join(hwFolder, '1-雪球机狂喷雪球-v1.mp4'));
    const hwSent = platforms.creates.at(-1)!.body as any;
    expect(hwSent.model).toBe('happywan');
    expect(hwSent.input.negative_prompt).toBeUndefined();
    expect(hwSent.parameters.prompt_extend).toBeUndefined();
    expect(hwSent.parameters).toMatchObject({ reference_task_type: 'auto', resolution: '480P', duration: 45, audio: true, watermark: false });
  } finally {
    await workflow.close();
    await platforms.close();
    await model.close();
  }
});
