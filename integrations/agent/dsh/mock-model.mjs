import { pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';
import { randomUUID } from 'node:crypto';
import { samplePlan, sampleRequest } from './sample-plan.mjs';
const req = createRequire(process.env.LUMI_DSH_DEPENDENCY_ANCHOR);
const { LlmAdapter } = await import(pathToFileURL(req.resolve('@deepseek-ai/dsh-llm')).href);
export class LocalModel extends LlmAdapter {
  async resolveModel(provider, model) {
    return { provider, id: model, name: model, contextWindow: 32000 };
  }
  async *stream(options) {
    const userMessages = options.messages.filter(
      (m) =>
        m.role === 'user' &&
        m.source?.kind !== 'runtime-context' &&
        !m.content?.some((b) => b.type === 'text' && b.text.startsWith('<system-reminder>')),
    );
    const memory = userMessages.map((m) => JSON.stringify(m.content)).join('\n');
    const latest = JSON.stringify(userMessages.at(-1)?.content ?? '');
    const tools = (options.tools ?? []).map((t) => t.name);
    if (tools.some((n) => /bash|pwsh|shell|exec|http|fetch|install|read_file/i.test(n))) throw new Error('LUMI_TOOL_WHITELIST_VIOLATION');
    const lastUser = options.messages.lastIndexOf(userMessages.at(-1));
    const result = options.messages
      .slice(lastUser + 1)
      .filter((m) => m.role === 'tool')
      .at(-1);
    let requested;
    const userText = userMessages
      .at(-1)
      ?.content?.filter((b) => b.type === 'text')
      .map((b) => b.text)
      .join('')
      .trim();
    const isSample = userText === sampleRequest;
    const canvasRequest = /在画布添加剧情节点/.test(latest);
    let toolValue;
    if (result)
      try {
        toolValue = JSON.parse(
          result.content
            .filter((b) => b.type === 'text')
            .map((b) => b.text)
            .join('\n'),
        );
      } catch {}
    if (isSample) {
      if (!result) requested = { name: 'lumi_context_read', args: { storyId: 'tool-replace' } };
      else if (toolValue?.data?.id === 'tool-replace' && toolValue.data.complete) {
        requested = { name: 'lumi_context_read', args: { storyId: 'baseline-rules' } };
      } else if (toolValue?.data?.id === 'baseline-rules' && toolValue.data.complete) {
        requested = { name: 'lumi_assets_search', args: {} };
      } else if (toolValue?.data?.items?.length === 2) {
        requested = { name: 'lumi_story_draft', args: samplePlan };
      }
    } else if (canvasRequest && !result) requested = { name: 'lumi_project_read', args: {} };
    else if (canvasRequest && toolValue?.data?.mediaDocument) {
      const doc = toolValue.data.mediaDocument;
      requested = {
        name: 'lumi_media_command',
        args: {
          documentId: doc.documentId,
          operationId: randomUUID(),
          expectedRevision: doc.revision,
          operations: [
            {
              type: 'createDraftNode',
              nodeId: 'draft-' + randomUUID(),
              title: 'AI 协作剧情草稿',
              prompt: '本地假模型示例：咕嘎与筋肉狗交换工具。仅编辑草稿，未提交视频。',
              frame: { x: 620, y: 80, w: 360, h: 300 },
            },
          ],
        },
      };
    }
    if (isSample) {
      // The sample uses only the specific tool sequence above.
    } else if (!canvasRequest && /剧情全文|读取.*剧情|工具替换全文|奶茶整蛊全文/.test(latest)) {
      const stories = [
        ['奶茶', 'milk-tea-prank'],
        ['开门', 'door-reveal'],
        ['捣乱', 'mischief'],
        ['大型', 'giant-chase'],
      ];
      requested = {
        name: 'lumi_context_read',
        args: { storyId: stories.find(([label]) => latest.includes(label))?.[1] ?? 'tool-replace' },
      };
    } else if (/当前项目|项目资料|查看项目/.test(latest)) requested = { name: 'lumi_project_read', args: {} };
    else if (/角色资料|参考图/.test(latest)) requested = { name: 'lumi_assets_search', args: {} };
    else if (/继续|原批次|任务状态/.test(latest)) requested = { name: 'lumi_batch_query', args: {} };
    if (requested && (!result || isSample || (canvasRequest && toolValue?.data?.mediaDocument)) && tools.includes(requested.name)) {
      const id = 'lumi-' + randomUUID(),
        argumentsJson = JSON.stringify(requested.args);
      yield { type: 'block-start', index: 0, blockType: 'tool-call' };
      yield { type: 'tool-call-delta', index: 0, id, name: requested.name, argumentsDelta: argumentsJson };
      yield { type: 'block-end', index: 0, block: { type: 'tool-call', id, name: requested.name, arguments: argumentsJson } };
      yield { type: 'finish', reason: { kind: 'tool-calls' } };
      return;
    }
    let text = `本地 DSH 验证会话已收到第 ${userMessages.length} 条消息。`;
    if (isSample) {
      text =
        toolValue?.authority === 'DRAFT_ONLY_NO_APPROVAL'
          ? '已保存「满院落叶清扫」制作方案。请在下方查看剧情分支、完整提示词和自查记录，确认后可查看模拟报价。'
          : '本地示例方案未能保存，请查看本轮工具记录。';
    } else if ((requested || canvasRequest) && result) {
      const body = result.content
        .filter((b) => b.type === 'text')
        .map((b) => b.text)
        .join('\n');
      let receipt;
      try {
        receipt = JSON.parse(body);
      } catch {
        receipt = null;
      }
      if (result.isError || !receipt?.ok)
        text += canvasRequest
          ? ' 本次画布修改未完成。请在媒体画布中保存并交给当前对话后再操作；未创建视频任务。'
          : ' 本次资料核对未完成；未创建任务或提交生成。';
      else if (canvasRequest && receipt.data.operationId)
        text += ' 本地画布节点已保存，版本 ' + receipt.data.revision + '。没有提交视频生成。';
      else if (canvasRequest && receipt.data.project) text += ' 当前项目尚未打开媒体画布。请打开画布并保存交给当前对话后再编辑。';
      else if (receipt.data.project) text += ' 已读取当前项目：' + receipt.data.project.name + '。项目资料来自本地业务服务。';
      else if (receipt.data.complete)
        text += ' 已读取「' + receipt.data.title + '」完整正文，版本 ' + receipt.data.version + '。尚未确认本次剧情分支或费用。';
      else if (receipt.data.items) text += ' 已核对 ' + receipt.data.items.length + ' 份正式角色参考图；尚未绑定制作通道。';
      else if (receipt.data.status === 'NOT_FOUND') text += ' 当前项目没有原批次。未新建任务、未提交生成。';
      else if (receipt.data.status === 'NEEDS_SELECTION')
        text += ' 找到 ' + receipt.data.candidates.length + ' 个候选原批次，请在关联原批次处明确选择。未新建或重发。';
      else text += ' 已核对原批次 ' + receipt.data.batchId + '，生成状态为 ' + receipt.data.generation + '。没有重新提交。';
    } else if (/记住/.test(latest)) text += ' 已将这条信息保存在本次会话中。';
    else if (/记忆|记得|之前/.test(latest))
      text += memory.includes('紫色纸飞机') ? ' 我在会话历史中找到了：紫色纸飞机。' : ' 当前会话中没有“紫色纸飞机”的记录。';
    else text += ' 可以先整理需求、剧情和提示词。本开发版使用固定的假模型回复，不会调用真实模型或生成视频。';
    if (/批准|扣费|生成|Key/i.test(latest)) text += ' 费用批准必须通过噜咪的可信确认窗口，聊天文字不能代替批准。';
    yield { type: 'block-start', index: 0, blockType: 'text' };
    yield { type: 'text-delta', index: 0, text };
    yield { type: 'block-end', index: 0, block: { type: 'text', text } };
    yield { type: 'usage', usage: { inputTokens: Math.ceil(memory.length / 2), outputTokens: Math.ceil(text.length / 2) } };
    yield { type: 'finish', reason: { kind: 'stop' } };
  }
}
export const name = 'lumi-local-model';
export const inject = ['llm'];
export function apply(ctx) {
  ctx.llm.registerAdapter(['lumi-local'], new LocalModel());
}
