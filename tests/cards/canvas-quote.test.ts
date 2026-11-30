import { randomBytes } from 'node:crypto';
import { expect, test } from 'vitest';
import { fixture } from '../helpers.js';
import { startWorkflow } from '../workflow-process.js';

test('a canvas quote belongs to the active chat and creates no generation jobs', async () => {
  const { dir } = fixture();
  const workflow = await startWorkflow(dir, randomBytes(32).toString('hex'));
  try {
    const { projects } = await workflow.call('overview');
    const projectId = projects[0].id;
    const { id: chatId } = await workflow.call('newChat', { projectId });
    const canvasNodeId = 'shape:sample';
    const quote = await workflow.call('videoCanvasQuote', {
      projectId,
      chatId,
      canvasNodeId,
      modelId: 'wan-3.0',
      resolution: '480p',
      items: [
        {
          title: '画布提示词',
          storyId: 'tool-replace',
          prompt: '工具替换。场景为院子，咕嘎与筋肉狗用清扫车清扫。',
          durationSeconds: 5,
          aspectRatio: '9:16',
          roles: ['guga'],
        },
      ],
    });
    expect(quote.total).toBe('¥1.50');
    const chat = await workflow.call('getChat', { projectId, id: chatId });
    expect(chat.videoQuotes).toMatchObject([{ id: quote.quoteId, canvasNodeId, jobs: [] }]);
    expect(await workflow.call('videoJobs')).toEqual([]);
    expect(await workflow.call('videoCanvasResults', { projectId })).toEqual([]);
    await expect(workflow.call('videoCanvasQuote', { projectId, chatId: 'unrelated', canvasNodeId })).rejects.toThrow();
  } finally {
    await workflow.close();
  }
});
