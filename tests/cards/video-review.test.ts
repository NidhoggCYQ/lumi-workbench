import { randomBytes, randomUUID } from 'node:crypto';
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test } from 'vitest';
import { FakeVideoPlatforms } from '../fakes/video-platforms.js';
import { fixture } from '../helpers.js';
import { startWorkflow } from '../workflow-process.js';

test('review moves original bytes, replaces account suffix, and refuses a changed file', async () => {
  const { dir } = fixture();
  const key = 'wan-' + randomUUID();
  const video = readFileSync(path.join(process.cwd(), 'vendor/beatdesign/tests/fixtures/tiny-black.mp4'));
  const platforms = await new FakeVideoPlatforms(key, video).start();
  const workflow = await startWorkflow(dir, randomBytes(32).toString('hex'));
  const sessionKey = randomUUID();
  const mcp = (tool: string, args: object) => workflow.call('mcpCall', { sessionKey, client: 'codex', tool, args });
  try {
    await workflow.call('setSecrets', { aiKeys: {}, videoKeys: { wan: key } });
    const { settings } = await workflow.call('videoSettings');
    await workflow.call('saveVideoSettings', {
      ...settings,
      wan: { baseUrl: platforms.origin + '/wan/api/v1' },
      videoRoot: path.join(dir, 'videos'),
      pollIntervalMs: 0,
    });
    const quote = await mcp('lumi_quote_create', {
      modelId: 'wan-3.0',
      resolution: '480p',
      items: [
        {
          title: '审核测试',
          storyId: 'tool-replace',
          prompt: '工具替换。咕嘎和筋肉狗用清扫车完成落叶清扫。',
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
    await workflow.call('videoSaveAccounts', {
      accounts: [
        { name: '一号', suffix: '一号' },
        { name: '二号', suffix: '二号' },
      ],
    });
    const approve = (account: string, heard = true) =>
      workflow.call('videoReview', { jobId: job.id, action: 'approve', account, watched: true, heard });
    await expect(approve('一号', false)).rejects.toThrow('VIDEO_REVIEW_INCOMPLETE');
    const first = await approve('一号');
    expect(first.reviewStatus).toBe('APPROVED');
    expect(path.basename(first.filePath)).toBe('1-审核测试-v1-一号.mp4');
    expect(existsSync(job.filePath)).toBe(false);
    const second = await approve('二号');
    expect(path.basename(second.filePath)).toBe('1-审核测试-v1-二号.mp4');
    expect(existsSync(first.filePath)).toBe(false);
    const discard = () => workflow.call('videoReview', { jobId: job.id, action: 'discard', watched: true, heard: false });
    const damaged = Buffer.from(video);
    damaged[0] = damaged[0]! ^ 0xff;
    writeFileSync(second.filePath, damaged);
    await expect(discard()).rejects.toThrow('VIDEO_REVIEW_FILE_CHANGED');
    expect(readFileSync(second.filePath)).toEqual(damaged);
    const expected = path.join(path.dirname(job.filePath), '废片', path.basename(second.filePath));
    expect(existsSync(expected)).toBe(false);
    writeFileSync(second.filePath, video);
    const moved = await discard();
    expect(moved).toMatchObject({ reviewStatus: 'DISCARDED', filePath: expected });
    expect(readFileSync(expected)).toEqual(video);
    expect(existsSync(second.filePath)).toBe(false);
    const record = await workflow.call('videoReviewRecord', { jobId: job.id });
    expect(record.actions.at(0)).toMatchObject({ action: 'REVIEW_DISCARD', detail: { watched: true, heard: false } });
  } finally {
    await workflow.close();
    await platforms.close();
  }
});

test('daily sync precreates folders, archives raw on edited cut without account, handles reverse naming, account switch, and manual discard of raw or edited cut', async () => {
  const { dir } = fixture();
  const key = 'wan-' + randomUUID();
  const video = readFileSync(path.join(process.cwd(), 'vendor/beatdesign/tests/fixtures/tiny-black.mp4'));
  const platforms = await new FakeVideoPlatforms(key, video).start();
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
          title: '剪辑归档测试',
          publishTitle: '剪辑版归档测试标题',
          storyId: 'giant-chase',
          prompt: '大型物体追测试一。',
          durationSeconds: 12,
          aspectRatio: '9:16',
          roles: ['guga', 'leina'],
        },
        {
          title: '逆序剪辑换号',
          publishTitle: '先选号再剪辑导出测试',
          storyId: 'giant-chase',
          prompt: '大型物体追测试二。',
          durationSeconds: 12,
          aspectRatio: '9:16',
          roles: ['guga', 'leina'],
        },
        {
          title: '原片拖废片测试',
          publishTitle: '原片手动拖入废片测试',
          storyId: 'giant-chase',
          prompt: '大型物体追测试三。',
          durationSeconds: 12,
          aspectRatio: '9:16',
          roles: ['guga', 'leina'],
        },
      ],
    });

    // Confirm quote: folders 原片/ and 废片/ are pre-created immediately even before saving files.
    await mcp('lumi_quote_confirm', { quoteId: quote.quoteId, userConfirmation: '确认费用，开始生成' });
    const createdJobs = await workflow.call('videoJobs', { projectId: 'fanying' });
    const created = new Date(createdJobs[0].createdAt);
    const categoryDir = path.join(dir, 'videos', '凡应', `${created.getMonth() + 1}月${created.getDate()}日-Wan3.0`, '大型物体追');
    expect(existsSync(path.join(categoryDir, '原片'))).toBe(true);
    expect(existsSync(path.join(categoryDir, '废片'))).toBe(true);

    // Wait for all 3 jobs to save.
    await expect
      .poll(
        async () => {
          await workflow.call('videoTick');
          const jobs = await workflow.call('videoJobs', { projectId: 'fanying' });
          return jobs.length === 3 && jobs.every((j: any) => j.state === 'SAVED');
        },
        { timeout: 8000 },
      )
      .toBe(true);

    const rows = () => workflow.call('dailyRows', { projectId: 'fanying' }).then((r: any) => r.rows);
    const syncRow = (itemNo: number) =>
      workflow.call('dailySync', { projectId: 'fanying', rows: [{ quoteId: quote.quoteId, itemNo }] });

    // Case 1: Edited cut placed in root WITHOUT selecting any account -> raw archives to 原片/, edited stays in root.
    const row1Before = (await rows()).find((r: any) => r.itemNo === 1);
    const base1 = path.parse(row1Before.filePath).name;
    const edited1 = path.join(categoryDir, `${base1}-剪辑.mp4`);
    writeFileSync(edited1, Buffer.from('edited-cut-1'));
    expect((await syncRow(1)).results[0].status).toBe('updated');
    const archived1 = path.join(categoryDir, '原片', `${base1}.mp4`);
    expect(existsSync(archived1)).toBe(true);
    expect(existsSync(edited1)).toBe(true);
    expect((await rows()).find((r: any) => r.itemNo === 1)).toMatchObject({
      progress: 'succeeded',
      account: null,
      filePath: archived1,
      derivativePaths: [edited1],
    });
    // videoJob also exposes derivativePaths for revealVideo to target the edited cut.
    expect((await workflow.call('videoJob', { jobId: row1Before.jobId })).derivativePaths).toEqual([edited1]);

    // Select default account '汐奈' -> progress auto-switches to 'published'; sync appends '-汐奈' at end of edited file.
    await workflow.call('dailyEdit', {
      projectId: 'fanying',
      quoteId: quote.quoteId,
      itemNo: 1,
      change: { field: 'account', value: '汐奈' },
    });
    expect((await rows()).find((r: any) => r.itemNo === 1)).toMatchObject({ progress: 'published', account: '汐奈' });
    expect((await syncRow(1)).results[0].status).toBe('updated');
    const edited1Xina = path.join(categoryDir, `${base1}-剪辑-汐奈.mp4`);
    expect(existsSync(edited1Xina)).toBe(true);
    expect(existsSync(edited1)).toBe(false);
    expect(existsSync(archived1)).toBe(true);

    // Manually drag the EDITED cut into 废片/ -> sync auto-marks row as 'discarded', clears account, keeps cut in 废片/.
    const draggedCut = path.join(categoryDir, '废片', `${base1}-剪辑-汐奈.mp4`);
    renameSync(edited1Xina, draggedCut);
    expect((await syncRow(1)).results[0].status).toBe('updated');
    const discardedRaw1 = path.join(categoryDir, '废片', `${base1}.mp4`);
    const discardedCut1 = path.join(categoryDir, '废片', `${base1}-剪辑.mp4`);
    expect(existsSync(discardedRaw1)).toBe(true);
    expect(existsSync(discardedCut1)).toBe(true);
    expect(existsSync(edited1Xina)).toBe(false);
    expect((await rows()).find((r: any) => r.itemNo === 1)).toMatchObject({
      progress: 'discarded',
      account: null,
      filePath: discardedRaw1,
      derivativePaths: [discardedCut1],
    });

    // Case 2: Select account '海履' first (sync appends '-海履'), then export reverse-named '<base>-海履-剪辑.mp4', then switch account to '萌萌'.
    const row2Before = (await rows()).find((r: any) => r.itemNo === 2);
    const base2 = path.parse(row2Before.filePath).name;
    await workflow.call('dailyEdit', {
      projectId: 'fanying',
      quoteId: quote.quoteId,
      itemNo: 2,
      change: { field: 'account', value: '海履' },
    });
    expect((await syncRow(2)).results[0].status).toBe('updated');
    const raw2Hailv = path.join(categoryDir, `${base2}-海履.mp4`);
    expect(existsSync(raw2Hailv)).toBe(true);

    // Export reverse-named cut <base>-海履-剪辑.mp4, switch account to '萌萌' and sync.
    const reverseCut2 = path.join(categoryDir, `${base2}-海履-剪辑.mp4`);
    writeFileSync(reverseCut2, Buffer.from('reverse-cut-2'));
    await workflow.call('dailyEdit', {
      projectId: 'fanying',
      quoteId: quote.quoteId,
      itemNo: 2,
      change: { field: 'account', value: '萌萌' },
    });
    expect((await syncRow(2)).results[0].status).toBe('updated');
    const archived2 = path.join(categoryDir, '原片', `${base2}.mp4`);
    const normalizedCut2 = path.join(categoryDir, `${base2}-剪辑-萌萌.mp4`);
    expect(existsSync(archived2)).toBe(true);
    expect(existsSync(raw2Hailv)).toBe(false);
    expect(existsSync(normalizedCut2)).toBe(true);
    expect(readFileSync(normalizedCut2).toString()).toBe('reverse-cut-2');
    expect(existsSync(reverseCut2)).toBe(false);

    // Clear account -> progress automatically falls back from 'published' to 'succeeded'.
    await workflow.call('dailyEdit', {
      projectId: 'fanying',
      quoteId: quote.quoteId,
      itemNo: 2,
      change: { field: 'account', value: null },
    });
    expect((await rows()).find((r: any) => r.itemNo === 2)).toMatchObject({ progress: 'succeeded', account: null });

    // Case 3: Manually drag RAW file into 废片/ -> sync auto-marks row as 'discarded'.
    const row3Before = (await rows()).find((r: any) => r.itemNo === 3);
    const base3 = path.parse(row3Before.filePath).name;
    const draggedRaw3 = path.join(categoryDir, '废片', `${base3}.mp4`);
    renameSync(row3Before.filePath, draggedRaw3);
    expect((await syncRow(3)).results[0].status).toBe('updated');
    expect((await rows()).find((r: any) => r.itemNo === 3)).toMatchObject({
      progress: 'discarded',
      account: null,
      filePath: draggedRaw3,
    });
  } finally {
    await workflow.close();
    await platforms.close();
  }
});
