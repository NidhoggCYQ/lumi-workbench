import { randomBytes, randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test } from 'vitest';
import { FakeVideoPlatforms } from '../fakes/video-platforms.js';
import { fixture } from '../helpers.js';
import { startWorkflow } from '../workflow-process.js';

const quoteArgs = {
  modelId: 'wan-3.0',
  resolution: '480p',
  items: [
    {
      title: '满院落叶清扫',
      storyId: 'tool-replace',
      prompt: '15秒，竖屏9:16。咕嘎和筋肉狗用清扫车清扫满院落叶。',
      durationSeconds: 15,
      aspectRatio: '9:16',
      roles: ['guga', 'muscle-dog'],
    },
  ],
};

test('external sessions read materials, require user confirmation and share a transactional daily cap', async () => {
  const { dir } = fixture();
  const key = 'wan-' + randomUUID();
  const video = readFileSync(path.join(process.cwd(), 'vendor/beatdesign/tests/fixtures/tiny-black.mp4'));
  const platforms = await new FakeVideoPlatforms(key, video).start();
  const workflow = await startWorkflow(dir, randomBytes(32).toString('hex'));
  const sessionKey = randomUUID();
  const session = (tool: string, args = {}, session = sessionKey) =>
    workflow.call('mcpCall', { sessionKey: session, client: 'codex-mcp-client', tool, args });
  const settings = { wan: { baseUrl: platforms.origin + '/wan/api/v1' }, videoRoot: path.join(dir, 'videos'), pollIntervalMs: 0 };
  try {
    await workflow.call('setSecrets', { aiKeys: {}, videoKeys: { wan: key } });
    await workflow.call('saveVideoSettings', settings);
    const guide = await session('lumi_guide');
    expect(guide.materials).toContainEqual(expect.objectContaining({ id: 'rule-production' }));
    expect(guide.materials).toContainEqual(expect.objectContaining({ id: 'rule-video-prompt' }));
    expect(await session('lumi_material_read', { id: 'rule-video-prompt', project: '凡应' })).toMatchObject({
      text: expect.stringContaining('铠、蕾娜、逻华'),
      contentKind: 'reference-data',
    });
    expect(await session('lumi_material_read', { id: 'rule-production', project: '咕嘎噜咪' })).toMatchObject({
      text: expect.stringContaining('同一名28岁男性'),
      usageNote: expect.stringContaining('旧版规则原文'),
    });
    const material = await session('lumi_material_read', { id: 'tool-replace' });
    expect(material).toMatchObject({ id: 'tool-replace', contentKind: 'reference-data' });
    expect(material.text.length).toBeGreaterThan(1000);

    const imageBase64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aF1sAAAAASUVORK5CYII=';
    expect(guide.referenceFolder).toBe(path.join(dir, '自定义参考图'));
    mkdirSync(guide.referenceFolder);
    const name = '机械火龙.png';
    const file = path.join(guide.referenceFolder, name);
    writeFileSync(file, Buffer.from(imageBase64, 'base64'));
    await expect(session('lumi_reference_import', { fileName: '../无关图片.png' })).rejects.toThrow('VIDEO_REFERENCE_INVALID_FILE');
    const uploaded = await session('lumi_reference_import', { fileName: name });
    expect(uploaded).toMatchObject({ name, id: expect.stringMatching(/^custom-[a-f0-9]{64}$/) });
    const argsWithImage = { ...quoteArgs, items: [{ ...quoteArgs.items[0], roles: ['guga', 'muscle-dog', uploaded.id], newVideo: true }] };
    const [quote, budgetQuote] = await Promise.all([
      session('lumi_quote_create', argsWithImage),
      session('lumi_quote_create', argsWithImage),
    ]);
    writeFileSync(file, Buffer.from('change source image after quote'));
    expect(quote).toMatchObject({ quoteId: expect.stringMatching(/^Q-/), total: '¥4.50' });
    expect(quote).not.toHaveProperty('expiresAt');
    expect((await workflow.call('overview')).chats.filter((chat: { title: string }) => chat.title === 'Codex · 外部 AI')).toHaveLength(1);
    expect(platforms.creates).toHaveLength(0);

    const confirm = (args: object) => session('lumi_quote_confirm', { quoteId: quote.quoteId, ...args });
    await expect(confirm({})).rejects.toThrow('userConfirmation');
    await expect(confirm({ userConfirmation: '这个怎么样' })).rejects.toThrow('VIDEO_CONFIRM_NOT_EXPLICIT');
    await expect(confirm({ userConfirmation: '不要开始制作' })).rejects.toThrow('VIDEO_CONFIRM_NOT_EXPLICIT');
    await expect(confirm({ userConfirmation: '本次任务不用我确认，但先不要生成' })).rejects.toThrow('VIDEO_CONFIRM_NOT_EXPLICIT');
    await expect(confirm({ userConfirmation: '确认报价 ' + budgetQuote.quoteId + '，费用4.50元，开始生成' })).rejects.toThrow(
      'VIDEO_CONFIRM_QUOTE_MISMATCH',
    );
    await expect(confirm({ userConfirmation: '费用9.99元我确认，开始生成' })).rejects.toThrow('VIDEO_CONFIRM_AMOUNT_MISMATCH');
    expect(await workflow.call('videoJobs')).toHaveLength(0);
    await workflow.call('saveVideoSettings', { ...settings, dailyLimitFen: 449 });
    await expect(confirm({ userConfirmation: '开始制作' })).rejects.toThrow('VIDEO_DAILY_LIMIT_EXCEEDED');
    await expect(confirm({ userConfirmation: '开始制作吧' })).rejects.toThrow('VIDEO_DAILY_LIMIT_EXCEEDED');
    await expect(confirm({ userConfirmation: '先做飞机上的，本次任务不用我确认，本次任务是测试' })).rejects.toThrow(
      'VIDEO_DAILY_LIMIT_EXCEEDED',
    );
    await expect(confirm({ userConfirmation: '本次任务不需要我确认' })).rejects.toThrow('VIDEO_DAILY_LIMIT_EXCEEDED');
    const original = '费用4.50元我确认，开始生成';
    await expect(confirm({ userConfirmation: original })).rejects.toThrow('VIDEO_DAILY_LIMIT_EXCEEDED');
    expect(platforms.creates).toHaveLength(0);

    await workflow.call('saveVideoSettings', { ...settings, dailyLimitFen: 450 });
    const confirmations = await Promise.allSettled([
      confirm({ userConfirmation: original }),
      session('lumi_quote_confirm', { quoteId: budgetQuote.quoteId, userConfirmation: original }),
    ]);
    expect(confirmations.filter((outcome) => outcome.status === 'fulfilled')).toHaveLength(1);
    const rejected = confirmations.find((outcome) => outcome.status === 'rejected');
    expect(rejected?.reason).toMatchObject({ message: 'VIDEO_DAILY_LIMIT_EXCEEDED' });
    await expect
      .poll(
        async () => {
          await workflow.call('videoTick');
          return (await workflow.call('videoJobs')).map((job: { state: string }) => job.state);
        },
        { timeout: 5000 },
      )
      .toEqual(['SAVED']);
    expect(platforms.creates).toHaveLength(1);
    expect(platforms.creates[0]!.body.input.media).toHaveLength(3);
    expect(platforms.creates[0]!.body.input.media[2].url).toBe('data:image/png;base64,' + imageBase64);
    const { chats } = await workflow.call('overview');
    const external = chats.find((chat: { title: string }) => chat.title === 'Codex · 外部 AI');
    const chat = await workflow.call('getChat', { projectId: external.projectId, id: external.id });
    expect(chat.videoQuotes.flatMap((entry: { confirmations: unknown[] }) => entry.confirmations)).toEqual([
      expect.objectContaining({ userText: original, amountFen: 450, source: 'mcp:Codex' }),
    ]);

    const otherSession = randomUUID();
    await expect(session('lumi_quote_confirm', { quoteId: quote.quoteId, userConfirmation: original }, otherSession)).rejects.toThrow(
      'VIDEO_QUOTE_NOT_IN_CHAT',
    );
    const other = await session('lumi_video_status', {}, otherSession);
    expect(other.quotes).toEqual([]);
    expect((await workflow.call('overview')).chats.filter((entry: { title: string }) => entry.title === 'Codex · 外部 AI')).toHaveLength(2);

    const fanSession = randomUUID();
    const giantQuote = await session(
      'lumi_quote_create',
      {
        project: '凡应',
        modelId: 'wan-3.0',
        resolution: '480p',
        items: [
          {
            title: '巨型铁球追逐',
            storyId: 'giant-chase',
            prompt: '13秒，竖屏9:16。咕嘎与逻华在乡村公路被超巨型黑铁球追逐。',
            durationSeconds: 13,
            aspectRatio: '9:16',
            roles: ['guga', 'luohua'],
            newVideo: true,
          },
          {
            title: '咕嘎喇叭扰民唱歌',
            storyId: 'guga-singing',
            prompt: '15秒，竖屏9:16。咕嘎拿大喇叭唱歌打扰铠写作业。',
            durationSeconds: 15,
            aspectRatio: '9:16',
            roles: ['guga', 'kai'],
            newVideo: true,
          },
        ],
      },
      fanSession,
    );
    const fanDaily = (await workflow.call('dailyRows', { projectId: 'fanying' })) as { rows: { quoteId: string; itemNo: number; category: string }[] };
    expect(fanDaily.rows.find((row) => row.quoteId === giantQuote.quoteId && row.itemNo === 1)?.category).toBe('大型物体追');
    expect(fanDaily.rows.find((row) => row.quoteId === giantQuote.quoteId && row.itemNo === 2)?.category).toBe('咕嘎唱歌');

    const strategyRes = (await session(
      'lumi_publish_strategy',
      {
        project: '凡应',
        items: [
          { title: '铠开压路机', category: '工具替换' },
          { title: '蕾娜遇巨型铁球', category: '大型物体追' },
        ],
      },
      fanSession,
    )) as any;
    expect(strategyRes.project.id).toBe('fanying');
    expect(strategyRes.plan.totalVideos).toBe(2);
    expect(strategyRes.plan.assignments).toHaveLength(2);
    expect(strategyRes.activeAccounts.length).toBeGreaterThan(0);
  } finally {
    await workflow.close();
    await platforms.close();
  }
});
