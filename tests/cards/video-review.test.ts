import { randomBytes, randomUUID } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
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
