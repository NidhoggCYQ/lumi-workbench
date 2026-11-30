/**
 * Local-only bridge for external AI apps (Codex, Claude Code, Gemini …).
 *
 * The running app listens on a Windows named pipe with a random name and token, written to
 * `<profile>/mcp/connection.json`. integrations/mcp/lumi-mcp.mjs (started by the external AI as an
 * MCP stdio server) reads that file and connects. Protocol: newline-delimited JSON.
 *   → {"type":"hello","token":"…"}                        ← {"type":"ready"}
 *   → {"id":"1","method":"tools"}                         ← {"id":"1","result":[…]}
 *   → {"id":"2","method":"call","params":{…}}             ← {"id":"2","result":…} | {"id":"2","error":"CODE"}
 * Only the two MCP commands are forwarded; nothing else in the service is reachable.
 */
import net from 'node:net';
import path from 'node:path';
import { mkdirSync, writeFileSync, renameSync, rmSync } from 'node:fs';
import { randomBytes, timingSafeEqual } from 'node:crypto';

const MAX_LINE = 4 * 1024 * 1024;

export function startMcpPipe(profile: string, call: (method: string, params?: unknown) => Promise<any>) {
  const token = randomBytes(32).toString('hex');
  const pipe = '\\\\.\\pipe\\lumi-workbench-' + randomBytes(8).toString('hex');
  const dir = path.join(profile, 'mcp');
  const file = path.join(dir, 'connection.json');
  const expected = Buffer.from(token);
  const sockets = new Set<net.Socket>();

  const server = net.createServer((socket) => {
    sockets.add(socket);
    socket.once('close', () => sockets.delete(socket));
    let buffer = '';
    let authed = false;
    socket.setEncoding('utf8');
    const send = (value: unknown) => socket.write(JSON.stringify(value) + '\n');
    socket.on('data', (chunk: string) => {
      buffer += chunk;
      if (buffer.length > MAX_LINE) return socket.destroy();
      let newline: number;
      while ((newline = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, newline);
        buffer = buffer.slice(newline + 1);
        let message: any;
        try {
          message = JSON.parse(line);
        } catch {
          return socket.destroy();
        }
        if (!authed) {
          const given = Buffer.from(String(message?.token ?? ''));
          if (message?.type !== 'hello' || given.length !== expected.length || !timingSafeEqual(given, expected)) return socket.destroy();
          authed = true;
          send({ type: 'ready' });
          continue;
        }
        const id = String(message?.id ?? '');
        const method = message?.method === 'tools' ? 'mcpTools' : message?.method === 'call' ? 'mcpCall' : null;
        if (!method) {
          send({ id, error: 'MCP_METHOD_DENIED' });
          continue;
        }
        call(method, message.params ?? {})
          .then((result) => send({ id, result }))
          .catch((error: unknown) => send({ id, error: error instanceof Error ? error.message : 'MCP_CALL_FAILED' }));
      }
    });
    socket.on('error', () => undefined);
  });

  server.listen(pipe, () => {
    mkdirSync(dir, { recursive: true });
    const temp = file + '.tmp';
    writeFileSync(temp, JSON.stringify({ pipe, token, pid: process.pid, startedAt: new Date().toISOString() }));
    renameSync(temp, file);
  });

  return {
    connectionFile: file,
    close: () => {
      server.close();
      for (const socket of sockets) socket.destroy();
      try {
        rmSync(file, { force: true });
      } catch {
        /* best effort */
      }
    },
  };
}
