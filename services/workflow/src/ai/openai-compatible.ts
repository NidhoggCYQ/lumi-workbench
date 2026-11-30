/**
 * Minimal OpenAI-compatible chat client used for the built-in conversation model.
 * Runs in the workflow service (never in the DSH process, which has no network access).
 * The API key is only placed in the Authorization header and never logged or returned.
 */

/** Serialized DSH request forwarded by integrations/agent/dsh/model-router.mjs. */
export type RoutedBlock =
  | { type: 'text'; text: string }
  | { type: 'tool-call'; id: string; name: string; arguments: string }
  | { type: string; [key: string]: unknown };

export type RoutedMessage = {
  role: 'system' | 'developer' | 'user' | 'assistant' | 'tool';
  content: RoutedBlock[];
  toolCallId?: string;
  isError?: boolean;
};

export type RoutedRequest = {
  messages: RoutedMessage[];
  tools?: { name: string; description: string; parameters: Record<string, unknown> }[];
  system?: string;
  maxTokens?: number;
};

export type ModelReply = {
  text: string;
  toolCalls: { id: string; name: string; arguments: string }[];
  finish: 'stop' | 'tool-calls' | 'max-tokens';
  usage: { inputTokens: number; outputTokens: number };
};

export type Endpoint = { baseUrl: string; model: string; apiKey: string };

type ChatMessage =
  | { role: 'system' | 'user'; content: string }
  | {
      role: 'assistant';
      content: string | null;
      tool_calls?: { id: string; type: 'function'; function: { name: string; arguments: string } }[];
    }
  | { role: 'tool'; tool_call_id: string; content: string };

function textOf(blocks: RoutedBlock[]): string {
  return blocks
    .map((block) => {
      if (block.type === 'text') return String((block as { text: string }).text);
      if (block.type === 'image') return '[图片]';
      return '';
    })
    .join('');
}

export function toChatMessages(request: RoutedRequest): ChatMessage[] {
  const out: ChatMessage[] = [];
  if (request.system) out.push({ role: 'system', content: request.system });
  for (const message of request.messages) {
    switch (message.role) {
      case 'system': {
        const text = textOf(message.content);
        if (text) out.push({ role: 'system', content: text });
        break;
      }
      case 'developer':
        // Tool additions/removals: the complete active tool list is sent separately.
        break;
      case 'user':
        out.push({ role: 'user', content: textOf(message.content) });
        break;
      case 'assistant': {
        const calls = message.content
          .filter((block) => block.type === 'tool-call')
          .map((block) => {
            const call = block as { id: string; name: string; arguments: string };
            return { id: call.id, type: 'function' as const, function: { name: call.name, arguments: call.arguments || '{}' } };
          });
        const text = textOf(message.content);
        out.push(calls.length ? { role: 'assistant', content: text || null, tool_calls: calls } : { role: 'assistant', content: text });
        break;
      }
      case 'tool':
        out.push({
          role: 'tool',
          tool_call_id: String(message.toolCallId ?? ''),
          content: (message.isError ? '[工具出错] ' : '') + textOf(message.content),
        });
        break;
    }
  }
  return out;
}

function endpointUrl(baseUrl: string, path: string): string {
  return baseUrl.replace(/\/+$/, '') + path;
}

/** Turns provider HTTP failures into stable codes without echoing request data or the key. */
function httpFailure(status: number): Error {
  const known: Record<number, string> = {
    400: 'AI_REQUEST_REJECTED',
    401: 'AI_KEY_INVALID',
    402: 'AI_BALANCE_INSUFFICIENT',
    403: 'AI_PERMISSION_DENIED',
    404: 'AI_MODEL_OR_ENDPOINT_NOT_FOUND',
    429: 'AI_RATE_LIMITED',
  };
  return new Error(known[status] ?? (status >= 500 ? 'AI_PROVIDER_UNAVAILABLE' : 'AI_HTTP_' + status));
}

export async function completeChat(
  endpoint: Endpoint,
  request: RoutedRequest,
  options: { signal?: AbortSignal; timeoutMs?: number; fetchImpl?: typeof fetch } = {},
): Promise<ModelReply> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const timeout = AbortSignal.timeout(options.timeoutMs ?? 180_000);
  const signal = options.signal ? AbortSignal.any([options.signal, timeout]) : timeout;
  const body: Record<string, unknown> = {
    model: endpoint.model,
    messages: toChatMessages(request),
    stream: false,
  };
  if (request.tools?.length) {
    body.tools = request.tools.map((tool) => ({
      type: 'function',
      function: { name: tool.name, description: tool.description, parameters: tool.parameters },
    }));
  }
  if (request.maxTokens) body.max_tokens = request.maxTokens;

  let response: Response;
  try {
    response = await fetchImpl(endpointUrl(endpoint.baseUrl, '/chat/completions'), {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: 'Bearer ' + endpoint.apiKey },
      body: JSON.stringify(body),
      signal,
    });
  } catch (error) {
    if (timeout.aborted) throw new Error('AI_TIMEOUT');
    if (options.signal?.aborted) throw new Error('AI_ABORTED');
    throw new Error('AI_NETWORK_UNREACHABLE', { cause: error });
  }
  if (!response.ok) throw httpFailure(response.status);

  const json = (await response.json()) as {
    choices?: {
      finish_reason?: string;
      message?: {
        content?: string | null;
        tool_calls?: { id?: string; function?: { name?: string; arguments?: string } }[];
      };
    }[];
    usage?: { prompt_tokens?: number; completion_tokens?: number };
  };
  const choice = json.choices?.[0];
  if (!choice?.message) throw new Error('AI_RESPONSE_INVALID');
  const toolCalls = (choice.message.tool_calls ?? [])
    .filter((call) => call.function?.name)
    .map((call, index) => ({
      id: call.id || 'call-' + index,
      name: String(call.function!.name),
      arguments: call.function!.arguments || '{}',
    }));
  const finish = toolCalls.length ? 'tool-calls' : choice.finish_reason === 'length' ? 'max-tokens' : 'stop';
  return {
    text: choice.message.content ?? '',
    toolCalls,
    finish,
    usage: {
      inputTokens: Math.max(0, Math.round(json.usage?.prompt_tokens ?? 0)),
      outputTokens: Math.max(0, Math.round(json.usage?.completion_tokens ?? 0)),
    },
  };
}

/** Lists model ids. Used by "测试连接"; does not create any billable completion. */
export async function listModels(
  endpoint: Omit<Endpoint, 'model'>,
  options: { fetchImpl?: typeof fetch; timeoutMs?: number } = {},
): Promise<string[]> {
  const fetchImpl = options.fetchImpl ?? fetch;
  let response: Response;
  try {
    response = await fetchImpl(endpointUrl(endpoint.baseUrl, '/models'), {
      headers: { authorization: 'Bearer ' + endpoint.apiKey },
      signal: AbortSignal.timeout(options.timeoutMs ?? 20_000),
    });
  } catch (error) {
    throw new Error('AI_NETWORK_UNREACHABLE', { cause: error });
  }
  if (!response.ok) throw httpFailure(response.status);
  const json = (await response.json()) as { data?: { id?: string }[] };
  return (json.data ?? [])
    .map((item) => String(item.id ?? ''))
    .filter(Boolean)
    .sort();
}
