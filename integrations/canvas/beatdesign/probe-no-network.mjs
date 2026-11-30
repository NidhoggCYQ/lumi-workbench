// Probe defense, not an OS sandbox. TSX bootstrap named-pipe probes are also denied.
import net from 'node:net';
import tls from 'node:tls';
import http from 'node:http';
import https from 'node:https';
import dgram from 'node:dgram';
import { syncBuiltinESMExports } from 'node:module';
globalThis.__lumiProbeDeniedEgress = 0;
globalThis.__lumiProbeDeniedIpc = 0;
function denied(...args) {
  const target = typeof args[0] === 'string' ? args[0] : args[0]?.path;
  if (typeof target === 'string' && target.startsWith('\\\\?\\pipe\\')) globalThis.__lumiProbeDeniedIpc++;
  else globalThis.__lumiProbeDeniedEgress++;
  throw new Error('LUMI_PROBE_IO_DENIED');
}
net.connect = net.createConnection = denied;
net.Socket.prototype.connect = denied;
tls.connect = denied;
http.request = http.get = https.request = https.get = denied;
dgram.createSocket = denied;
globalThis.fetch = denied;
globalThis.WebSocket = class {
  constructor() {
    denied();
  }
};
syncBuiltinESMExports();
