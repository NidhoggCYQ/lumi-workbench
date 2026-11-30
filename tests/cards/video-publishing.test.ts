import { randomBytes, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test } from 'vitest';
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
