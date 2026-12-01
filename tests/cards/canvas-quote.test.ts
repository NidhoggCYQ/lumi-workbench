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
    const image = {
      name: '机械火龙.png',
      base64: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aF1sAAAAASUVORK5CYII=',
    };
    const uploaded = await workflow.call('videoImportReference', { projectId, chatId, ...image });
    expect(uploaded.id).toBe('custom-' + uploaded.sha256);
    await expect(workflow.call('videoImportReference', { projectId, chatId, name: '错误.jpg', base64: image.base64 })).rejects.toThrow(
      'VIDEO_REFERENCE_INVALID_FILE',
    );
    const args = {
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
          roles: ['guga', 'muscle-dog', uploaded.id],
        },
      ],
    };
    const quote = await workflow.call('videoCanvasQuote', args);
    expect(quote.total).toBe('¥1.50');
    const fan = projects.find((project: { name: string }) => project.name === '凡应');
    const { id: fanChat } = await workflow.call('newChat', { projectId: fan.id });
    const otherArgs = { ...args, projectId: fan.id, chatId: fanChat, items: [{ ...args.items[0], roles: ['guga', uploaded.id] }] };
    await expect(workflow.call('videoCanvasQuote', otherArgs)).rejects.toThrow('VIDEO_REFERENCE_NOT_IN_PROJECT');
    const chat = await workflow.call('getChat', { projectId, id: chatId });
    expect(chat.videoQuotes).toMatchObject([{ id: quote.quoteId, canvasNodeId, jobs: [] }]);
    expect(await workflow.call('videoJobs')).toEqual([]);
    expect(await workflow.call('videoCanvasResults', { projectId })).toEqual([]);
    await expect(workflow.call('videoCanvasQuote', { projectId, chatId: 'unrelated', canvasNodeId })).rejects.toThrow();
  } finally {
    await workflow.close();
  }
});
