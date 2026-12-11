import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createConnection } from 'node:net';
import { createInterface } from 'node:readline';

const [option, connectionFile, ...extra] = process.argv.slice(2);
if (option !== '--connection' || !connectionFile || extra.length) {
  console.error('用法：node lumi-mcp.mjs --connection <connection.json>');
  process.exit(2);
}

const packageInfo = new URL('../../package.json', import.meta.url);
const { version } = JSON.parse(await readFile(packageInfo, 'utf8'));
const unavailable = 'MCP_WORKBENCH_UNAVAILABLE';
const requestTimeout = 10 * 60 * 1000;
const sessionKey = randomUUID();
let clientName = '外部 AI';
let sequence = 0;
let connection;
let connecting;
let stopped = false;

async function connect() {
  if (connection) return connection;
  connecting ??= openConnection().finally(() => {
    connecting = undefined;
  });
  return connecting;
}

async function openConnection() {
  let settings;
  try {
    settings = JSON.parse(await readFile(connectionFile, 'utf8'));
    const prefix = '\\\\.\\pipe\\lumi-workbench-';
    if (
      typeof settings.pipe !== 'string' ||
      !settings.pipe.startsWith(prefix) ||
      !/^[a-f0-9]{16}$/.test(settings.pipe.slice(prefix.length)) ||
      typeof settings.token !== 'string' ||
      !/^[a-f0-9]{64}$/.test(settings.token) ||
      stopped
    ) {
      throw new Error(unavailable);
    }
  } catch {
    throw new Error(unavailable);
  }

  return new Promise((resolve, reject) => {
    const socket = createConnection(settings.pipe);
    const pending = new Map();
    const active = { socket, pending };
    const lines = createInterface({ input: socket, crlfDelay: Infinity });
    const handshake = setTimeout(() => socket.destroy(), 5000);
    socket.once('connect', () => socket.write(JSON.stringify({ type: 'hello', token: settings.token }) + '\n'));
    socket.on('error', () => socket.destroy());
    socket.once('close', () => {
      clearTimeout(handshake);
      lines.close();
      if (connection === active) connection = undefined;
      reject(new Error(unavailable));
      for (const entry of pending.values()) {
        clearTimeout(entry.timer);
        entry.reject(new Error('MCP_PIPE_INTERRUPTED'));
      }
      pending.clear();
    });
    lines.on('line', (line) => {
      let message;
      try {
        message = JSON.parse(line);
      } catch {
        socket.destroy();
        return;
      }
      if (connection !== active) {
        if (message?.type !== 'ready' || stopped) {
          socket.destroy();
          return;
        }
        clearTimeout(handshake);
        connection = active;
        resolve(active);
        return;
      }
      const entry = pending.get(message?.id);
      if (!entry) return;
      pending.delete(message.id);
      clearTimeout(entry.timer);
      if (message.error) entry.reject(new Error(message.error));
      else entry.resolve(message.result);
    });
  });
}

async function pipeRequest(method, params) {
  const { socket, pending } = await connect();
  if (socket.destroyed) throw new Error(unavailable);
  const id = String(++sequence);
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      pending.delete(id);
      reject(new Error('MCP_REQUEST_TIMEOUT'));
    }, requestTimeout);
    pending.set(id, { resolve, reject, timer });
    socket.write(JSON.stringify({ id, method, params }) + '\n');
  });
}

function explain(error) {
  const message = error instanceof Error ? error.message : '';
  const code = /^[A-Z][A-Z0-9_]{2,80}$/.test(message) ? message : /"code":/.test(message) ? 'MCP_INVALID_ARGUMENTS' : 'MCP_CALL_FAILED';
  const explanations = {
    MCP_WORKBENCH_UNAVAILABLE: '噜咪工作台没有打开。请先打开工作台，再重试。',
    MCP_PIPE_INTERRUPTED: '连接中断。请先在工作台核对报价或任务状态。',
    MCP_REQUEST_TIMEOUT: '工作台响应超时。请先核对报价或任务状态。',
    MCP_INVALID_ARGUMENTS: '工具参数不完整或格式不正确。',
    VIDEO_SPEC_LOCKED: '新视频固定为阿里云百炼 480p（Wan 3.0 / HappyWan），请重新报价并确认。',
    VIDEO_CONFIRM_NOT_EXPLICIT: '请等用户在对话里明确回复确认，再转交用户原话。',
    VIDEO_CONFIRM_AMOUNT_MISMATCH: '用户确认的金额与报价不一致。',
    VIDEO_DAILY_LIMIT_EXCEEDED: '这次确认会超过每日生成上限。',
  };
  return { code, text: (explanations[code] ?? '工作台无法完成这次请求。') + '（' + code + '）' };
}

const write = (message) => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...message }) + '\n');
const rpcError = (id, code, message) => write({ id, error: { code, message } });
const content = (text) => [{ type: 'text', text }];

async function receive(line) {
  let request;
  try {
    request = JSON.parse(line);
  } catch {
    rpcError(null, -32700, '无法解析 JSON。');
    return;
  }
  const id = request?.id;
  if (
    request?.jsonrpc !== '2.0' ||
    typeof request.method !== 'string' ||
    (id !== undefined && typeof id !== 'number' && typeof id !== 'string')
  ) {
    rpcError(null, -32600, '无效的 JSON-RPC 请求。');
    return;
  }
  if (id === undefined) return;

  const { method, params } = request;
  const reply = (result) => write({ id, result });
  if (method === 'initialize') {
    if (typeof params?.protocolVersion !== 'string') {
      rpcError(id, -32602, '缺少协议版本。');
      return;
    }
    if (typeof params.clientInfo?.name === 'string' && params.clientInfo.name.trim()) {
      clientName = params.clientInfo.name.trim().slice(0, 60);
    }
    reply({ protocolVersion: params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: 'lumi-workbench', version } });
  } else if (method === 'ping') {
    reply({});
  } else if (method === 'tools/list') {
    try {
      reply({ tools: await pipeRequest('tools') });
    } catch (error) {
      rpcError(id, -32000, explain(error).text);
    }
  } else if (method === 'tools/call') {
    if (typeof params?.name !== 'string') {
      rpcError(id, -32602, '缺少工具名称。');
      return;
    }
    try {
      const result = await pipeRequest('call', { sessionKey, client: clientName, tool: params.name, args: params.arguments ?? {} });
      reply({ content: content(JSON.stringify(result, null, 2)) });
    } catch (error) {
      reply({ content: content(explain(error).text), isError: true });
    }
  } else {
    rpcError(id, -32601, '不支持这个方法。');
  }
}

const stdin = createInterface({ input: process.stdin, crlfDelay: Infinity });
stdin.on('line', (line) => {
  void receive(line).catch(() => console.error('无法处理 MCP 请求。'));
});
stdin.once('close', () => {
  stopped = true;
  connection?.socket.destroy();
});
