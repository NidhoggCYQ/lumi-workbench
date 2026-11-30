// Defense in the owned media process, not an OS sandbox. This development
// runtime has no Web/MCP listener and never needs a provider connection.
import net from 'node:net';
import tls from 'node:tls';
import http from 'node:http';
import https from 'node:https';
import dgram from 'node:dgram';
import { syncBuiltinESMExports } from 'node:module';
const denied = () => {
  throw new Error('LUMI_MEDIA_NETWORK_DISABLED');
};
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
