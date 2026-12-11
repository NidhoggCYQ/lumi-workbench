import { randomBytes, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test } from 'vitest';
import { isBillableVideo, type VideoJob } from '../../apps/desktop/src/renderer/VideoQuoteCard.js';
import { FakeVideoPlatforms } from '../fakes/video-platforms.js';
import { fixture } from '../helpers.js';
import { startWorkflow } from '../workflow-process.js';

test('isBillableVideo only counts actually generated videos and excludes failed/void/in-progress jobs', () => {
  const mk = (state: string) => ({ state }) as VideoJob;
  expect(isBillableVideo(mk('SAVED'))).toBe(true);
  expect(isBillableVideo(mk('SUCCEEDED'))).toBe(true);
  expect(isBillableVideo(mk('FAILED'))).toBe(false);
  expect(isBillableVideo(mk('REJECTED'))).toBe(false);
  expect(isBillableVideo(mk('VOID_NOT_CREATED'))).toBe(false);
  expect(isBillableVideo(mk('CANCELLED'))).toBe(false);
  expect(isBillableVideo(mk('EXPIRED'))).toBe(false);
  expect(isBillableVideo(mk('RUNNING'))).toBe(false);
  expect(isBillableVideo(mk('APPROVED'))).toBe(false);
});

test('videoBilling aggregates daily/category/today totals from generated jobs only and excludes failed jobs', async () => {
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

    // Day 1: 1 saved (10s = 300 fen)
    const q1 = await mcp('lumi_quote_create', {
      project: 'fanying',
      modelId: 'wan-3.0',
      resolution: '480p',
      batchDate: '2026-12-09',
      batchNo: 1,
      items: [
        {
          title: '计费成功条一',
          storyId: 'giant-chase',
          prompt: '大型物体追测试成功一条。',
          durationSeconds: 10,
          aspectRatio: '9:16',
          roles: [],
        },
      ],
    });
    await mcp('lumi_quote_confirm', { quoteId: q1.quoteId, userConfirmation: '我确认费用，开始生成' });
    await expect
      .poll(
        async () => {
          await workflow.call('videoTick');
          return (await workflow.call('videoJobs'))[0]?.state;
        },
        { timeout: 5000 },
      )
      .toBe('SAVED');

    // Day 2: 1 saved (15s = 450 fen) + 1 rejected/failed (13s = 390 fen, must NOT be billed)
    const q2 = await mcp('lumi_quote_create', {
      project: 'fanying',
      modelId: 'wan-3.0',
      resolution: '480p',
      batchDate: '2026-12-10',
      batchNo: 1,
      items: [
        {
          title: '计费成功条二',
          storyId: 'guga-singing',
          prompt: '咕嘎唱歌测试成功一条。',
          durationSeconds: 15,
          aspectRatio: '9:16',
          roles: [],
        },
      ],
    });
    await mcp('lumi_quote_confirm', { quoteId: q2.quoteId, userConfirmation: '我确认费用，开始生成' });
    await expect
      .poll(
        async () => {
          await workflow.call('videoTick');
          const jobs = await workflow.call('videoJobs');
          return jobs.find((j: { title: string }) => j.title === '计费成功条二')?.state;
        },
        { timeout: 5000 },
      )
      .toBe('SAVED');

    // Force upstream failure on a second job on Day 2 so it lands in FAILED/REJECTED
    await workflow.call('setSecrets', { aiKeys: {}, videoKeys: { wan: 'wrong-key' } });
    const q3 = await mcp('lumi_quote_create', {
      project: 'fanying',
      modelId: 'wan-3.0',
      resolution: '480p',
      batchDate: '2026-12-10',
      batchNo: 1,
      items: [
        {
          title: '计费失败不计费条',
          storyId: 'tool-replace',
          prompt: '工具替换测试失败一条。',
          durationSeconds: 13,
          aspectRatio: '9:16',
          roles: [],
        },
      ],
    });
    await mcp('lumi_quote_confirm', { quoteId: q3.quoteId, userConfirmation: '我确认费用，开始生成' });
    await expect
      .poll(
        async () => {
          await workflow.call('videoTick');
          const jobs = await workflow.call('videoJobs');
          return jobs.find((j: { title: string }) => j.title === '计费失败不计费条')?.state;
        },
        { timeout: 5000 },
      )
      .toBe('REJECTED');

    const all = await workflow.call('videoBilling', { sinceDay: null, todayDay: '2026-12-10' });
    expect(all.totals.generatedCount).toBe(2);
    expect(all.totals.generatedFen).toBe(750);
    expect(all.totals.failedCount).toBe(1);
    expect(all.totals.failedFen).toBe(390);
    expect(all.today).toMatchObject({
      day: '2026-12-10',
      generatedCount: 1,
      generatedFen: 450,
      durationSeconds: 15,
      failedCount: 1,
      failedFen: 390,
    });
    expect(all.daily.map((d: { day: string; generatedFen: number }) => [d.day, d.generatedFen])).toEqual([
      ['2026-12-09', 300],
      ['2026-12-10', 450],
    ]);
    expect(all.byCategory).toHaveLength(2);

    const onlyToday = await workflow.call('videoBilling', { sinceDay: '2026-12-10', todayDay: '2026-12-10' });
    expect(onlyToday.totals.generatedCount).toBe(1);
    expect(onlyToday.totals.generatedFen).toBe(450);
    expect(onlyToday.daily).toHaveLength(1);
  } finally {
    await workflow.close();
    await platforms.close();
  }
});
