import { simulationDelivery } from './simulation-delivery.js';
import { ConfirmProductionPlan, type ProductionPlan } from '../../../packages/contracts/src/production-plan.js';
import { simulationQuote, simulationRoute } from './simulation-quote.js';
import { MediaClient } from './media-client.js';
import { z } from 'zod';
import { WorkspaceId } from '../../../packages/contracts/src/workspace.js';
import path from 'node:path';
import { mkdirSync, readFileSync, existsSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { createHash, randomUUID } from 'node:crypto';
import { Ledger } from './db/client.js';
import { dispatch } from './dispatch.js';
import { FakeVideoServer } from '../../../tests/fakes/video-server.js';
import { LocalTransport } from '../../../packages/providers/src/local-transport.js';
import type { Review } from '../../../packages/contracts/src/command.js';
import { ProjectInput, NewChatInput, ChatScope, ChatInput, DraftInput, BatchScope, BindBatchInput, DemoDraftInput } from '../../../packages/contracts/src/workspace.js';
import { readBridge } from './tools/read-bridge.js';
import { materialLibrary } from './materials.js';

let ledger: Ledger;
let fake: FakeVideoServer;
let delivery: ReturnType<typeof simulationDelivery>;
let config: { home: string; source: string; cacheRoot: string };
let library: ReturnType<typeof materialLibrary>;
let harness: any;
let media: MediaClient | undefined;
let mediaStarting: Promise<MediaClient> | undefined;
async function canvas(allowRestart=false) {
  if(media && !media.available){if(!allowRestart)throw new Error('MEDIA_PROCESS_UNAVAILABLE');mediaStarting=undefined;}
  if (!mediaStarting) {
    const instance = new MediaClient({cacheRoot:config.cacheRoot,home:path.join(config.home,'media')});
    media=instance;
    mediaStarting=instance.ready.then(()=>instance);
    mediaStarting.catch(()=>{mediaStarting=undefined;});
  }
  return mediaStarting;
}
const MediaView = z.object({projectId:WorkspaceId,viewId:z.string().uuid()}).strict();
async function mediaRequest(method:string,input:unknown) {
  const p = (method==='mediaSave' ? MediaView.extend({command:z.unknown()}).strict() :
    method==='mediaPause' ? MediaView.extend({chatId:WorkspaceId,revision:z.number().int().positive()}).strict() :
    method==='mediaReceipt' ? MediaView.extend({operationId:z.string().uuid()}).strict() : MediaView).parse(input);
  const project=await ledger.call('workspace.project',{projectId:p.projectId});
  if (method==='mediaPause') await ledger.call('workspace.getChat',{projectId:p.projectId,id:(p as any).chatId});
  const commands:Record<string,string>={mediaOpen:'open',mediaInspect:'inspect',mediaSave:'applyUi',mediaPause:'pause',mediaResume:'resume',mediaHeartbeat:'heartbeat',mediaReceipt:'receipt',mediaClose:'close'};
  const runtime=await canvas(method==='mediaOpen');
  return runtime.call(commands[method]!,method==='mediaOpen'?{...p,name:project.name}:p);
}
let tools: ReturnType<typeof readBridge>;
let harnessStarting: Promise<any> | undefined;
const busy = new Set<string>();
let simulationDispatching = false;
const sessions = new Map<string, any>();

// Concurrent conversations share one owned SDK process. Failed startup cannot
// accidentally spawn an additional runtime alongside another in-flight startup.
async function engine() {
  if (harness) return harness;
  if (!harnessStarting) {
    harnessStarting = (async () => {
      const runtime = await import(pathToFileURL(path.join(config.source, 'integrations/agent/dsh/runtime.mjs')).href);
      harness = await runtime.createIsolatedHarness({
        dependencyRoot: path.join(config.cacheRoot, 'dsh-runtime'),
        home: path.join(config.home, 'dsh'), workspace: path.join(config.home, 'workspace'),
        onToolRead: (request: unknown) => tools.dispatch(request),
      });
      return harness;
    })();
    harnessStarting.catch(() => { harnessStarting = undefined; });
  }
  return harnessStarting;
}

async function scopedBatch(input: unknown) {
  const p = BatchScope.parse(input);
  const batch = await ledger.call('getBatch', { batchId: p.batchId });
  if (batch.projectId !== p.projectId) throw new Error('BATCH_NOT_IN_PROJECT');
  return batch;
}

async function execute(method: string, input: any) {
  switch (method) {
    case 'init': {
      if (ledger) throw new Error('ALREADY_INITIALIZED');
      config = input;
      mkdirSync(config.home, { recursive: true });
      ledger = new Ledger(path.join(config.cacheRoot, 'build/db-worker.cjs'), path.join(config.home, 'ledger.sqlite'), input.approvalKey);
      await ledger.ready;
      const previousM0 = path.join(config.home, 'chats.json');
      const legacy = existsSync(previousM0) ? JSON.parse(readFileSync(previousM0, 'utf8')) : [];
      await ledger.call('workspace.bootstrap', { legacy });
      const fixture = readFileSync(path.join(config.source,'vendor/beatdesign/tests/fixtures/tiny-black.mp4'));
      if (createHash('sha256').update(fixture).digest('hex') !== 'e909da091f93670165236ae1c1a8c677ab687532951b2d2a285a41edeefaf99b') {
        throw new Error('SIMULATION_FIXTURE_INTEGRITY_MISMATCH');
      }
      fake = await new FakeVideoServer('accepted', path.join(config.home, 'fake-wire.jsonl'), path.join(config.home, 'fake-cloud.json'),fixture).start();
      delivery = simulationDelivery(ledger,config.home,config.cacheRoot,new LocalTransport(fake.origin));
      library = materialLibrary(config.source);
      tools = readBridge(ledger, library, {
        lookup:async projectId=>mediaStarting?(await mediaStarting).call('lookup',{projectId}):null,
        apply:async(scope,command)=>{
          if(!mediaStarting)throw new Error('CANVAS_PAUSE_REQUIRED');
          return (await mediaStarting).call('agentApply',{projectId:scope.projectId,chatId:scope.id,sessionId:scope.sessionId,command});
        },
      });
      return { ready: true };
    }
    case 'overview': {
      const workspace = await ledger.call('workspace.summary');
      return {
        ...workspace, simulationResults: await ledger.call('simulationResult.list'), batches: await ledger.call('list', { limit: 1000 }), counters: await ledger.call('counters'),
        fakeStats: fake.stats, service: { connectedAt: Date.now(), dsh: harness ? 'READY' : 'ON_DEMAND', activeChats: busy.size, ...(await ledger.call('eventHead')) },
        production: false,
      };
    }
    case 'mediaOpen': case 'mediaInspect': case 'mediaSave': case 'mediaPause': case 'mediaResume': case 'mediaHeartbeat': case 'mediaReceipt': case 'mediaClose': return mediaRequest(method,input);
    case 'createProject': return ledger.call('workspace.createProject', ProjectInput.parse(input));
    case 'newChat': return ledger.call('workspace.newChat', NewChatInput.parse(input));
    case 'getChat': return ledger.call('workspace.getChat', ChatScope.parse(input));
    case 'saveDraft': return ledger.call('workspace.saveDraft', DraftInput.parse(input));
    case 'bindBatch': return ledger.call('workspace.bindBatch', BindBatchInput.parse(input));
    case 'materials': return library.list();
    case 'material': return library.get(input.id);
    case 'chat': {
      const p = ChatInput.parse(input);
      if (busy.has(p.id)) throw new Error('CHAT_BUSY');
      busy.add(p.id);
      let turn: Record<string, any> | undefined;
      try {
        const started = await ledger.call('workspace.startTurn', p);
        turn = started;
        const h = await engine();
        let session = sessions.get(p.id);
        if (!session) {
          session = started.previousCount === 0 ? h.session(started.sessionId) : await h.resumeSession(started.sessionId);
          sessions.set(p.id, session);
        }
        const releaseTools = tools.bind({ projectId: p.projectId, id: p.id, sessionId: started.sessionId, assistantId: started.assistantId });
        let result;
        try { result = await session.run(p.text); } finally { await releaseTools(); }
        return await ledger.call('workspace.finishTurn', {
          projectId: p.projectId, id: p.id, assistantId: started.assistantId,
          text: result.finalResponse || '本次回复已结束，未返回文本。',
        });
      } catch (error) {
        if (turn) await ledger.call('workspace.finishTurn', {
          projectId: p.projectId, id: p.id, assistantId: turn.assistantId,
          text: '本次回复未完成：' + (error instanceof Error ? error.message : 'UNKNOWN_ERROR') + '。原会话已保留，没有自动重发。',
        });
        throw error;
      } finally { busy.delete(p.id); }
    }
    case 'confirmProductionPlan': {
      const confirmation = ConfirmProductionPlan.parse(input);
      const plan = await ledger.call<ProductionPlan>('workspace.getProductionPlan', confirmation);
      if (!plan.batchId) {
        for (const source of plan.sources) {
          if (library.get(source.id).sha256 !== source.sha256) throw new Error('PLAN_SOURCE_CHANGED');
        }
      }
      const result = await ledger.call('confirmProductionPlan',{confirmation,now:Date.now()});
      return {...result,chat:await ledger.call('workspace.getChat',confirmation)};
    }
    case 'renewSimulationQuote': {
      const p = BatchScope.parse(input);
      const detail = await ledger.call('describeBatch',{batchId:(await scopedBatch(p)).id});
      if (!detail.plan) throw new Error('PLAN_BATCH_REQUIRED');
      for (const source of (detail.plan as ProductionPlan).sources) {
        if (library.get(source.id).sha256 !== source.sha256) throw new Error('PLAN_SOURCE_CHANGED');
      }
      return ledger.call('renewSimulationQuote',{...p,now:Date.now()});
    }
    case 'receiveSimulationResult': return delivery.receive(input);
    case 'previewSimulationResult': return delivery.preview(input);
    case 'reviewSimulationResult': return delivery.review(input);
    case 'archiveSimulationResult': return delivery.archive(input);
    case 'inspectBatch': {
      const p = BatchScope.parse(input); await scopedBatch(p);
      return ledger.call('describeBatch', { batchId: p.batchId });
    }
    case 'demoDraft': {
      const p = DemoDraftInput.parse(input);
      await ledger.call('workspace.project', { projectId: p.projectId });
      // A duplicate source event uses exactly the existing development draft.
      const existing = await ledger.call('bySource', p);
      if (existing) return { batchId: existing.id };
      const id = randomUUID();
      const review: Review = {
        reviewId: 'rv-' + id, projectId: p.projectId, batchId: 'batch-' + id, creativeUnitId: 'unit-' + id,
        prompt: '【本地实验】咕嘎与筋肉狗交换工具。这是本地假平台请求，不会生成视频。', resources: [],
        route: simulationRoute,
        durationSeconds: 15, aspectRatio: '9:16', quantity: 1,
      };
      await ledger.call('create', { review, sourceEventId: p.sourceEventId });
      const quote = simulationQuote(review,id,Date.now());
      await ledger.call('requestQuote', { batchId: review.batchId, quoteRequestId: quote.quoteRequestId });
      await ledger.call('receiveQuote', { quote, now: Date.now() });
      return { batchId: review.batchId };
    }
    case 'challenge': {
      const b = await scopedBatch(input);
      const {quote} = await ledger.call('describeBatch',{batchId:b.id});
      if (!quote) throw new Error('QUOTE_REQUIRED');
      return ledger.call('challenge', { batchId: b.id, quoteId: quote.quoteId, now: Date.now() });
    }
    case 'approvedDemo': {
      const {projectId,batchId} = BatchScope.parse({projectId:input.projectId,batchId:input.batchId});
      if (simulationDispatching) throw new Error('SIMULATION_DISPATCH_BUSY');
      simulationDispatching = true;
      let started = false;
      try {
        await scopedBatch({projectId,batchId});
        const detail = await ledger.call('describeBatch',{batchId});
        if (detail.attempt) throw new Error('ATTEMPT_ALREADY_EXISTS');
        const plan = detail.plan as ProductionPlan|null;
        for (const source of plan?.sources ?? []) {
          if (library.get(source.id).sha256 !== source.sha256) throw new Error('PLAN_SOURCE_CHANGED');
        }
        await ledger.call('approve', { batchId, nonce: input.nonce, snapshotHash: input.snapshotHash, proof: input.proof, now: Date.now() });
        const lease = await ledger.call('lease', { batchId, holder: 'lumi-native-main', now: Date.now() });
        await ledger.call('dispatcher', { running: true });
        started = true;
        fake.scenario = input.ackLoss === true ? 'ack-loss' : 'accepted';
        return await dispatch(ledger, new LocalTransport(fake.origin), {
          batchId, attemptId: 'a-' + batchId, intentId: 'i-' + batchId,
          holder: 'lumi-native-main', epoch: lease.epoch, now: Date.now(),
        });
      } finally {
        try { if (started) await ledger.call('dispatcher', { running: false }); }
        finally { fake.scenario = 'accepted'; simulationDispatching = false; }
      }
    }
    case 'reconcileDemo': {
      const b = await scopedBatch(input);
      const a = await ledger.call('attempt', { attemptId: 'a-' + b.id });
      if (!a) throw new Error('ATTEMPT_NOT_FOUND');
      const task = [...fake.tasks.values()].find(t => t.attemptId === a.id);
      if (!task) return { status: 'unknown', message: '尚未找到原请求的受理证据；继续保留原请求，不重发。' };
      return ledger.call('receipt', { attemptId: a.id, provider: 'fake', accountScope: 'account-demo', region: 'local', providerTaskId: task.taskId });
    }
    case 'shutdown':
      if (harnessStarting) await harnessStarting.catch(() => undefined);
      if (harness) await harness.close();
      if (media) await media.close();
      if (fake) await fake.close();
      if (ledger) await ledger.close();
      return { closed: true };
    default: throw new Error('SERVICE_METHOD_DENIED');
  }
}

process.on('message', async (message: any) => {
  try {
    const result = await execute(message.method, message.params ?? {});
    process.send?.({ id: message.id, result });
    if (message.method === 'shutdown') process.disconnect?.();
  } catch (error) { process.send?.({ id: message.id, error: error instanceof Error ? error.message : 'SERVICE_ERROR' }); }
});
process.on('disconnect', () => {
  void (async () => {
    try { if (harness) await harness.close(); if (media) await media.close(); if (fake) await fake.close(); if (ledger) await ledger.close(); }
    finally { process.exit(0); }
  })();
});
