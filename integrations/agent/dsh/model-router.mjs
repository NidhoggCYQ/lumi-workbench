// Conversation-model adapter for the 'lumi-local' route.
//
// This DSH process has no network access (see restricted-entry.mjs) and never holds an API key.
// Every model call is forwarded to the workflow service over the private host channel
// ('lumi/llm.complete'). The service either answers with the configured real model's reply
// or tells us to use the offline demo model (no key configured, or tests).
import { pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';
import { LocalModel } from './mock-model.mjs';

const req = createRequire(process.env.LUMI_DSH_DEPENDENCY_ANCHOR);
const { LlmAdapter } = await import(pathToFileURL(req.resolve('@deepseek-ai/dsh-llm')).href);

function serializeBlock(block) {
  if (block.type === 'text') return { type: 'text', text: block.text };
  if (block.type === 'tool-call') return { type: 'tool-call', id: block.id, name: block.name, arguments: block.arguments };
  if (block.type === 'image') return { type: 'image' };
  // Reasoning, files and tool-change blocks are not sent to the provider as content.
  return { type: block.type };
}

// DSH injects runtime-context reminders (e.g. the sandbox working directory) as user messages.
// They are irrelevant to our model and would leak local paths to the provider, so drop them.
function isRuntimeContext(message) {
  if (message.role !== 'user') return false;
  if (message.source?.kind === 'runtime-context') return true;
  return (message.content ?? []).some((block) => block.type === 'text' && String(block.text).startsWith('<system-reminder>'));
}

function serializeRequest(options) {
  return {
    messages: (options.messages ?? [])
      .filter((message) => !isRuntimeContext(message))
      .map((message) => ({
        role: message.role,
        content: (message.content ?? []).map(serializeBlock),
        ...(message.role === 'tool' ? { toolCallId: message.toolCallId, isError: message.isError === true } : {}),
      })),
    tools: (options.tools ?? []).map((tool) => ({
      name: tool.name,
      description: tool.description,
      parameters: tool.parameters,
    })),
    ...(options.system ? { system: options.system } : {}),
    ...(options.maxTokens ? { maxTokens: options.maxTokens } : {}),
  };
}

export class RoutedModel extends LlmAdapter {
  constructor(host) {
    super();
    this.host = host;
    this.offline = new LocalModel();
  }

  async resolveModel(provider, model) {
    return { provider, id: model, name: model, contextWindow: 128000 };
  }

  async *stream(options) {
    const reply = await this.host.model(
      { sessionId: options.sessionId ? String(options.sessionId) : null, request: serializeRequest(options) },
      options.signal,
    );
    if (reply?.mode === 'offline') {
      yield* this.offline.stream(options);
      return;
    }
    if (reply?.mode !== 'remote') throw new Error(reply?.code ?? 'LUMI_MODEL_ROUTE_FAILED');

    let index = 0;
    if (reply.text) {
      yield { type: 'block-start', index, blockType: 'text' };
      yield { type: 'text-delta', index, text: reply.text };
      yield { type: 'block-end', index, block: { type: 'text', text: reply.text } };
      index += 1;
    }
    for (const call of reply.toolCalls ?? []) {
      yield { type: 'block-start', index, blockType: 'tool-call' };
      yield { type: 'tool-call-delta', index, id: call.id, name: call.name, argumentsDelta: call.arguments };
      yield { type: 'block-end', index, block: { type: 'tool-call', id: call.id, name: call.name, arguments: call.arguments } };
      index += 1;
    }
    yield { type: 'usage', usage: { inputTokens: reply.usage?.inputTokens ?? 0, outputTokens: reply.usage?.outputTokens ?? 0 } };
    const kind = reply.finish === 'tool-calls' ? 'tool-calls' : reply.finish === 'max-tokens' ? 'max-tokens' : 'stop';
    yield { type: 'finish', reason: { kind } };
  }
}

export const name = 'lumi-model-router';
export const inject = ['llm', 'lumiBusinessHost'];
export function apply(ctx) {
  ctx.llm.registerAdapter(['lumi-local'], new RoutedModel(ctx.lumiBusinessHost));
}
