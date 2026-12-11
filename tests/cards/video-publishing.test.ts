import { randomBytes, randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test } from 'vitest';
import { DEFAULT_PUBLISH_ACCOUNTS } from '../../packages/contracts/src/video-publishing.js';
import { FakeVideoPlatforms } from '../fakes/video-platforms.js';
import { fixture } from '../helpers.js';
import { startWorkflow } from '../workflow-process.js';

test('saved videos preserve the user-edited title when the assistant updates it again', async () => {
  const { dir } = fixture();
  const key = 'wan-' + randomUUID();
  const fixtureVideo = readFileSync(path.join(process.cwd(), 'vendor/beatdesign/tests/fixtures/tiny-black.mp4'));
  const platforms = await new FakeVideoPlatforms(key, fixtureVideo).start();
  const workflow = await startWorkflow(dir, randomBytes(32).toString('hex'));
  const sessionKey = randomUUID();
  const mcp = (tool: string, args: object) => workflow.call('mcpCall', { sessionKey, client: 'codex', tool, args });
  try {
    await workflow.call('setSecrets', { aiKeys: {}, videoKeys: { wan: key } });
    await workflow.call('saveVideoSettings', {
      wan: { baseUrl: platforms.origin + '/wan/api/v1' },
      videoRoot: path.join(dir, 'videos'),
      pollIntervalMs: 0,
    });
    const quote = await mcp('lumi_quote_create', {
      modelId: 'wan-3.0',
      resolution: '480p',
      items: [
        {
          title: '原片名',
          storyId: 'tool-replace',
          prompt: '工具替换。咕嘎与筋肉狗用清扫车完成落叶清扫。',
          durationSeconds: 5,
          aspectRatio: '9:16',
          roles: [],
        },
      ],
    });
    await mcp('lumi_quote_confirm', { quoteId: quote.quoteId, userConfirmation: '我确认费用，开始生成' });
    await expect
      .poll(
        async () => {
          await workflow.call('videoTick');
          return (await workflow.call('videoJobs'))[0]?.state;
        },
        { timeout: 5000 },
      )
      .toBe('SAVED');
    const [job] = await workflow.call('videoJobs');
    await expect(mcp('lumi_video_title_set', { jobId: job.id, title: '第一版标题' })).resolves.toMatchObject({
      title: '第一版标题',
      source: 'ai',
    });
    await workflow.call('videoSetTitle', { jobId: job.id, title: '人工定稿' });
    await expect(mcp('lumi_video_title_set', { jobId: job.id, title: '替换建议' })).resolves.toMatchObject({
      title: '人工定稿',
      source: 'user',
    });
    const updated = await workflow.call('videoJob', { jobId: job.id });
    expect(updated).toMatchObject({ title: '原片名', filePath: job.filePath, publishTitle: '人工定稿', publishTitleSource: 'user' });
    expect(path.basename(updated.filePath)).toBe('1-原片名-v1.mp4');
  } finally {
    await workflow.close();
    await platforms.close();
  }
});

test('default publish accounts include all 13 colored presets and quote publishTitle flows to jobs with user protection', async () => {
  const { dir } = fixture();
  const key = 'wan-' + randomUUID();
  const fixtureVideo = readFileSync(path.join(process.cwd(), 'vendor/beatdesign/tests/fixtures/tiny-black.mp4'));
  const platforms = await new FakeVideoPlatforms(key, fixtureVideo).start();
  const workflow = await startWorkflow(dir, randomBytes(32).toString('hex'));
  const sessionKey = randomUUID();
  const mcp = (tool: string, args: object) => workflow.call('mcpCall', { sessionKey, client: 'codex', tool, args });
  try {
    const initialAccounts = await workflow.call('videoPublishAccounts');
    expect(initialAccounts.accounts).toEqual(DEFAULT_PUBLISH_ACCOUNTS);

    const savedAccounts = await workflow.call('videoSaveAccounts', {
      accounts: [
        { name: '汐奈汐奈奈', suffix: '汐奈', color: 'green' },
        { name: '旧版无色号', suffix: '旧号' },
      ],
    });
    expect(savedAccounts.accounts).toEqual([
      { name: '汐奈汐奈奈', suffix: '汐奈', color: 'green' },
      { name: '旧版无色号', suffix: '旧号', color: 'blue' },
    ]);

    await workflow.call('setSecrets', { aiKeys: {}, videoKeys: { wan: key } });
    await workflow.call('saveVideoSettings', {
      wan: { baseUrl: platforms.origin + '/wan/api/v1' },
      videoRoot: path.join(dir, 'videos'),
      pollIntervalMs: 0,
    });
    const quote = await mcp('lumi_quote_create', {
      project: 'fanying',
      modelId: 'wan-3.0',
      resolution: '480p',
      items: [
        {
          title: '石磨追人',
          publishTitle: '谁家大石磨追着咕嘎满村跑啊！',
          storyId: 'giant-chase',
          prompt: '大型物体追。咕嘎和蕾娜在农村土路奔跑。',
          durationSeconds: 12,
          aspectRatio: '9:16',
          roles: ['guga', 'leina'],
        },
        {
          title: '手动改题测试',
          publishTitle: 'AI 初始标题',
          storyId: 'giant-chase',
          prompt: '大型物体追。第二条测试。',
          durationSeconds: 12,
          aspectRatio: '9:16',
          roles: ['guga', 'leina'],
        },
      ],
    });
    expect(quote.items[0].publishTitle).toBe('谁家大石磨追着咕嘎满村跑啊！');

    const draftRows = (await workflow.call('dailyRows', { projectId: 'fanying' })).rows;
    expect(draftRows).toContainEqual(
      expect.objectContaining({
        quoteId: quote.quoteId,
        itemNo: 1,
        publishTitle: '谁家大石磨追着咕嘎满村跑啊！',
        publishTitleSource: 'ai',
      }),
    );

    // User manually overrides item 2 before confirming.
    await workflow.call('dailyEdit', {
      projectId: 'fanying',
      quoteId: quote.quoteId,
      itemNo: 2,
      change: { field: 'title', value: '用户草稿定稿标题' },
    });

    await mcp('lumi_quote_confirm', { quoteId: quote.quoteId, userConfirmation: '我确认费用，开始生成' });
    const jobsBeforeSave = await workflow.call('videoJobs', { projectId: 'fanying' });
    const job1 = jobsBeforeSave.find((j: any) => j.itemNo === 1);
    const job2 = jobsBeforeSave.find((j: any) => j.itemNo === 2);
    expect(job1).toMatchObject({ publishTitle: '谁家大石磨追着咕嘎满村跑啊！', publishTitleSource: 'ai' });
    expect(job2).toMatchObject({ publishTitle: '用户草稿定稿标题', publishTitleSource: 'user' });

    // AI can refine item 1 even before SAVED, but cannot overwrite item 2's user title.
    await expect(mcp('lumi_video_title_set', { jobId: job1.id, title: '蕾娜一脚把大石磨踢上天！' })).resolves.toEqual({
      title: '蕾娜一脚把大石磨踢上天！',
      source: 'ai',
    });
    await expect(mcp('lumi_video_title_set', { jobId: job2.id, title: '试图覆盖人工标题' })).resolves.toEqual({
      title: '用户草稿定稿标题',
      source: 'user',
    });

    const status = await mcp('lumi_video_status', { quoteId: quote.quoteId });
    expect(status.quotes[0].jobs.find((j: any) => j.no === 1).publishTitle).toBe('蕾娜一脚把大石磨踢上天！');
  } finally {
    await workflow.close();
    await platforms.close();
  }
});

test('cover files use <sequence>-封面.jpg naming and move cleanly during dailySync account/discard transitions', async () => {
  const { dir } = fixture();
  const key = 'wan-' + randomUUID();
  const fixtureVideo = readFileSync(path.join(process.cwd(), 'vendor/beatdesign/tests/fixtures/tiny-black.mp4'));
  const platforms = await new FakeVideoPlatforms(key, fixtureVideo).start();
  const workflow = await startWorkflow(dir, randomBytes(32).toString('hex'));
  const sessionKey = randomUUID();
  const mcp = (tool: string, args: object) => workflow.call('mcpCall', { sessionKey, client: 'codex', tool, args });
  try {
    await workflow.call('setSecrets', { aiKeys: {}, videoKeys: { wan: key } });
    await workflow.call('saveVideoSettings', {
      wan: { baseUrl: platforms.origin + '/wan/api/v1' },
      videoRoot: path.join(dir, 'videos'),
      pollIntervalMs: 0,
    });
    const quote = await mcp('lumi_quote_create', {
      project: 'fanying',
      modelId: 'wan-3.0',
      resolution: '480p',
      items: [
        {
          title: '封面第一条',
          storyId: 'tool-replace',
          prompt: '工具替换一。',
          durationSeconds: 12,
          aspectRatio: '9:16',
          roles: [],
        },
        {
          title: '封面第二条',
          storyId: 'tool-replace',
          prompt: '工具替换二。',
          durationSeconds: 12,
          aspectRatio: '9:16',
          roles: [],
        },
      ],
    });
    await expect(
      mcp('lumi_quote_confirm', { quoteId: quote.quoteId, userConfirmation: '先不用生成，我再想想' }),
    ).rejects.toThrow('VIDEO_CONFIRM_NOT_EXPLICIT');
    await mcp('lumi_quote_confirm', {
      quoteId: quote.quoteId,
      userConfirmation: '不用等我确认，不用让我核对报价，直接去生成',
    });
    await expect
      .poll(
        async () => {
          await workflow.call('videoTick');
          const jobs = await workflow.call('videoJobs', { projectId: 'fanying' });
          return jobs.length === 2 && jobs.every((j: any) => j.state === 'SAVED');
        },
        { timeout: 8000 },
      )
      .toBe(true);

    const jobs = (await workflow.call('videoJobs', { projectId: 'fanying' })).sort((a: any, b: any) => a.sequenceNo - b.sequenceNo);
    const qcDir = path.join(dir, 'qc');
    mkdirSync(qcDir, { recursive: true });
    for (const job of jobs) {
      writeFileSync(path.join(qcDir, job.id + '.png'), Buffer.from('png'));
      await workflow.call('videoQcFinish', {
        jobId: job.id,
        result: { cuts: [], frames: 12, technical: { durationSeconds: 12, width: 480, height: 854, fps: 30, hasAudio: true } },
      });
      await mcp('lumi_video_cover_set', { jobId: job.id, second: 1 });
      const pending = await workflow.call('videoCoverNext');
      expect(pending).toMatchObject({ id: job.id, sequenceNo: job.sequenceNo, second: 1 });
      const coverFile = path.join(path.dirname(job.filePath), `${job.sequenceNo}-封面.jpg`);
      writeFileSync(coverFile, Buffer.from(`cover-${job.sequenceNo}`));
      await workflow.call('videoCoverFinish', { jobId: job.id, success: true });
      const refreshed = await workflow.call('videoJob', { jobId: job.id });
      expect(refreshed.coverPath).toBe(coverFile);
    }

    // Default cover re-set is rejected; overwrite: true allows re-picking a cleaner frame
    await expect(mcp('lumi_video_cover_set', { jobId: jobs[0].id, second: 4 })).rejects.toThrow('VIDEO_COVER_EXISTS_OR_PENDING');
    await mcp('lumi_video_cover_set', { jobId: jobs[0].id, second: 4, overwrite: true });
    const repicked = await workflow.call('videoCoverNext');
    expect(repicked).toMatchObject({ id: jobs[0].id, sequenceNo: jobs[0].sequenceNo, second: 4 });
    await workflow.call('videoCoverFinish', { jobId: jobs[0].id, success: true });
    expect((await workflow.call('videoJob', { jobId: jobs[0].id })).coverSecond).toBe(4);

    // Account assignment renames 1-封面.jpg -> 1-封面-汐奈.jpg and discard moves to 废片\1-封面.jpg
    const folder = path.dirname(jobs[0].filePath);
    await workflow.call('dailyEdit', {
      projectId: 'fanying',
      quoteId: quote.quoteId,
      itemNo: jobs[0].itemNo,
      change: { field: 'account', value: '汐奈' },
    });
    await workflow.call('dailySync', { projectId: 'fanying', rows: [{ quoteId: quote.quoteId, itemNo: jobs[0].itemNo }] });
    expect(existsSync(path.join(folder, '1-封面-汐奈.jpg'))).toBe(true);
    expect(existsSync(path.join(folder, '2-封面.jpg'))).toBe(true);

    await workflow.call('dailyEdit', {
      projectId: 'fanying',
      quoteId: quote.quoteId,
      itemNo: jobs[0].itemNo,
      change: { field: 'progress', value: 'discarded' },
    });
    await workflow.call('dailySync', { projectId: 'fanying', rows: [{ quoteId: quote.quoteId, itemNo: jobs[0].itemNo }] });
    expect(existsSync(path.join(folder, '废片', '1-封面.jpg'))).toBe(true);
    expect(existsSync(path.join(folder, '1-封面-汐奈.jpg'))).toBe(false);
  } finally {
    await workflow.close();
    await platforms.close();
  }
});
