/** Lumi's controlled media entry. Embedded draft editing uses applyUi below.
 * Actual BeatDesign documents and command kernel remain authoritative for media.
 * This module grants no video permission and has no provider/network interface.
 */
import { randomUUID, createHash } from 'node:crypto';
import { and, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { getDb } from '@/core/workspace-lib/db-adapter';
import { createProject, loadProjectWithLatestSnapshot, saveProjectSnapshot } from '@/core/projects/projects';
import { executeBeatDesignCommand } from '@/core/commands/executor';
import { applyCanvasOperations, type CanvasOperation } from '@/core/commands/canvas-commands';
import { beatDesignCommandSchema } from '@/core/commands/schema';
import { lumiDocumentBinding, lumiDocumentLease, lumiMediaReceipt, lumiDocumentEvent } from '@/config/db/schema';
import type { ProjectSnapshotDocument } from '@/core/projects/project-snapshot';

const Id = z.string().min(1).max(128).regex(/^[a-zA-Z0-9_-]+$/);
const NodeId = z.string().min(1).max(200).regex(/^[a-zA-Z0-9:_-]+$/);
const Frame = z.object({ x:z.number().int().min(-1000000).max(1000000), y:z.number().int().min(-1000000).max(1000000), w:z.number().int().min(80).max(4000), h:z.number().int().min(80).max(4000) }).strict();
const Owner = z.object({ kind:z.enum(['ui','agent']), id:Id }).strict();
export type DocumentOwner = z.infer<typeof Owner>;
const Operation = z.discriminatedUnion('type',[
  z.object({ type:z.literal('createDraftNode'), nodeId:NodeId, title:z.string().min(1).max(120), prompt:z.string().max(12000), frame:Frame }).strict(),
  z.object({ type:z.literal('moveNode'), nodeId:NodeId, frame:Frame }).strict(),
  z.object({ type:z.literal('connectNodes'), nodeId:NodeId, sourceNodeIds:z.array(NodeId).max(20) }).strict(),
  z.object({ type:z.literal('renameNode'), nodeId:NodeId, title:z.string().min(1).max(120) }).strict(),
  z.object({ type:z.literal('removeNode'), nodeId:NodeId }).strict(),
]);
const MediaCommand = z.object({ documentId:Id, operationId:z.string().uuid(), expectedRevision:z.number().int().positive(), leaseEpoch:z.number().int().positive(), operations:z.array(Operation).min(1).max(100) }).strict();
export type LumiMediaCommand = z.infer<typeof MediaCommand>;
export class LumiDocumentError extends Error {
  constructor(readonly code:string, readonly details:Record<string,unknown> = {}) { super(code); this.name='LumiDocumentError'; }
}
function fail(code:string, details:Record<string,unknown> = {}):never { throw new LumiDocumentError(code,details); }
const leaseMs = 30000;
const initialization = new WeakMap<object,Promise<void>>();
let pending:Promise<unknown> = Promise.resolve();
function exclusive<T>(action:()=>Promise<T>):Promise<T> { const next=pending.catch(()=>undefined).then(action);pending=next;return next; }

// Additive setup for this new product's owned development database only. These
// tables are also in the fork's schema, so db:push cannot mistake them for debris.
async function ready() {
  if (!process.env.BEATDESIGN_DATA_DIR) fail('EXPLICIT_MEDIA_HOME_REQUIRED');
  const db=await getDb();
  if(!initialization.has(db)) initialization.set(db,(async()=>{
    await db.run(sql`CREATE TABLE IF NOT EXISTS lumi_document_binding (lumi_project_id TEXT PRIMARY KEY NOT NULL, document_id TEXT NOT NULL UNIQUE REFERENCES project(id), created_at INTEGER NOT NULL)`);
    await db.run(sql`CREATE TABLE IF NOT EXISTS lumi_document_lease (document_id TEXT PRIMARY KEY NOT NULL REFERENCES project(id), holder TEXT, actor_kind TEXT, epoch INTEGER NOT NULL DEFAULT 0, lease_until INTEGER NOT NULL DEFAULT 0)`);
    await db.run(sql`CREATE TABLE IF NOT EXISTS lumi_media_receipt (id TEXT PRIMARY KEY NOT NULL, document_id TEXT NOT NULL REFERENCES project(id), operation_id TEXT NOT NULL, payload_hash TEXT NOT NULL, result_json TEXT NOT NULL, created_at INTEGER NOT NULL, UNIQUE(document_id,operation_id))`);
    await db.run(sql`CREATE TABLE IF NOT EXISTS lumi_document_event (sequence INTEGER PRIMARY KEY AUTOINCREMENT, document_id TEXT NOT NULL REFERENCES project(id), type TEXT NOT NULL, actor TEXT NOT NULL, epoch INTEGER NOT NULL, revision INTEGER NOT NULL, created_at INTEGER NOT NULL)`);
  })());
  await initialization.get(db);return db;
}
async function binding(tx:any,lumiProjectId:string) {
  const rows=await tx.select().from(lumiDocumentBinding).where(eq(lumiDocumentBinding.lumiProjectId,lumiProjectId)).limit(1);
  if(!rows[0])return fail('DOCUMENT_NOT_FOUND');return rows[0];
}
async function state(tx:any,projectId:string) {
  const row=await loadProjectWithLatestSnapshot({projectId,database:tx});
  if(!row) return fail('DOCUMENT_NOT_FOUND');return row;
}
async function lease(tx:any,documentId:string) {
  const rows=await tx.select().from(lumiDocumentLease).where(eq(lumiDocumentLease.documentId,documentId)).limit(1);
  if(!rows[0])return fail('DOCUMENT_LEASE_MISSING');return rows[0];
}
async function event(tx:any,documentId:string,type:string,owner:DocumentOwner,epoch:number,revision:number,now:number) {
  await tx.insert(lumiDocumentEvent).values({documentId,type,actor:owner.kind+':'+owner.id,epoch,revision,createdAt:now});
}
function assertOwner(current:any,owner:DocumentOwner,epoch:number,now:number) {
  if(current.holder!==owner.id || current.actorKind!==owner.kind || current.epoch!==epoch)fail('LEASE_LOST');
  if(current.leaseUntil<=now)fail('LEASE_EXPIRED');
}
function canonical(value:unknown):string {
  if(Array.isArray(value))return '['+value.map(canonical).join(',')+']';
  if(value && typeof value==='object')return '{'+Object.entries(value).sort(([a],[b])=>a<b?-1:a>b?1:0).map(([k,v])=>JSON.stringify(k)+':'+canonical(v)).join(',')+'}';
  return JSON.stringify(value);
}
function translate(source:ProjectSnapshotDocument,operations:LumiMediaCommand['operations']) {
  const converted:CanvasOperation[]=[];let snapshot=source;
  for(const op of operations) {
    const existing=snapshot.cards.find(card=>card.id===op.nodeId);let next:CanvasOperation;
    if(op.type==='createDraftNode') {
      if(existing)fail('NODE_ALREADY_EXISTS');
      next={type:'upsert_card',frame:op.frame,card:{id:op.nodeId,kind:'generation',type:'image',name:op.title,prompt:op.prompt,url:null,referenceCardIds:[],workflowTemplateId:null,status:'idle',error:null,modelId:'',aspectRatio:'9:16',outputQuality:'1k',duration:'5s',mode:'quality',variant:'standard',quality:'standard',sourceGenerationId:null}};
    } else {
      if(!existing)fail('NODE_NOT_FOUND');
      if(op.type==='moveNode') next={type:'move_card',cardId:op.nodeId,frame:op.frame};
      else if(op.type==='connectNodes') {
        if(op.sourceNodeIds.some(id=>id===op.nodeId || !snapshot.cards.some(card=>card.id===id)))fail('REFERENCE_NODE_NOT_FOUND');
        next={type:'set_references',cardId:op.nodeId,referenceCardIds:[...new Set(op.sourceNodeIds)]};
      } else if(op.type==='renameNode') next={type:'upsert_card',card:{...existing!,name:op.title}};
      else next={type:'remove_card',cardId:op.nodeId};
    }
    converted.push(next);snapshot=applyCanvasOperations(snapshot,[next]).document;
  }
  return converted;
}

/** Caller binds owner from its trusted UI/Agent session, never model arguments.
 * The embedded editor routes local draft writes here. Unconnected production,
 * resource and timeline routes remain disabled; no legacy Web server is exposed.
 */
export function createLumiDocumentGateway(options:{ now?:()=>number; afterSnapshotForTest?:()=>void|Promise<void> }={}) {
  const now=options.now??Date.now;
  const transaction=<T>(action:(tx:any)=>Promise<T>)=>exclusive(async()=>{const db=await ready();return db.transaction(action);});
  return {
    ensure: (projectId:string,name:string)=>transaction(async tx=>{
      Id.parse(projectId);z.string().min(1).max(80).parse(name);
      const found=await tx.select().from(lumiDocumentBinding).where(eq(lumiDocumentBinding.lumiProjectId,projectId)).limit(1);
      if(found[0])return {documentId:found[0].documentId,created:false};
      const created=await createProject({name,database:tx});
      await tx.insert(lumiDocumentBinding).values({lumiProjectId:projectId,documentId:created.id,createdAt:now()});
      await tx.insert(lumiDocumentLease).values({documentId:created.id,epoch:0,leaseUntil:0});
      return {documentId:created.id,created:true};
    }),
    inspect: (projectId:string)=>transaction(async tx=>{
      const b=await binding(tx,Id.parse(projectId)),s=await state(tx,b.documentId),l=await lease(tx,b.documentId);
      return {documentId:b.documentId,revision:s.snapshotVersion,snapshot:s.snapshot,lease:l};
    }),
    acquire: (projectId:string,rawOwner:DocumentOwner,expectedEpoch:number)=>transaction(async tx=>{
      const owner=Owner.parse(rawOwner);z.number().int().nonnegative().parse(expectedEpoch);
      const b=await binding(tx,Id.parse(projectId)),s=await state(tx,b.documentId),l=await lease(tx,b.documentId),time=now();
      if(l.epoch!==expectedEpoch)fail('LEASE_EPOCH_CONFLICT',{epoch:l.epoch});
      const owned=l.holder===owner.id && l.actorKind===owner.kind;
      if(l.holder && l.leaseUntil>time && !owned)fail('EDIT_BUSY',{actorKind:l.actorKind,leaseUntil:l.leaseUntil});
      const epoch=owned && l.leaseUntil>time?l.epoch:l.epoch+1;
      await tx.update(lumiDocumentLease).set({holder:owner.id,actorKind:owner.kind,epoch,leaseUntil:time+leaseMs}).where(eq(lumiDocumentLease.documentId,b.documentId));
      await event(tx,b.documentId,epoch===l.epoch?'EDIT_RENEWED':'EDIT_ACQUIRED',owner,epoch,s.snapshotVersion,time);
      return {documentId:b.documentId,epoch,revision:s.snapshotVersion,leaseUntil:time+leaseMs};
    }),
    release: (projectId:string,rawOwner:DocumentOwner,epoch:number,savedRevision:number)=>transaction(async tx=>{
      const owner=Owner.parse(rawOwner),b=await binding(tx,Id.parse(projectId)),s=await state(tx,b.documentId),l=await lease(tx,b.documentId);
      assertOwner(l,owner,epoch,now());
      if(savedRevision!==s.snapshotVersion)fail('REVISION_CONFLICT',{revision:s.snapshotVersion});
      await tx.update(lumiDocumentLease).set({holder:null,actorKind:null,leaseUntil:0}).where(eq(lumiDocumentLease.documentId,b.documentId));
      await event(tx,b.documentId,'EDIT_PAUSED',owner,epoch,s.snapshotVersion,now());
      return {released:true,revision:s.snapshotVersion,epoch};
    }),
    receipt: (projectId:string,operationId:string)=>transaction(async tx=>{
      const b=await binding(tx,Id.parse(projectId));z.string().uuid().parse(operationId);
      const rows=await tx.select().from(lumiMediaReceipt).where(and(eq(lumiMediaReceipt.documentId,b.documentId),eq(lumiMediaReceipt.operationId,operationId))).limit(1);
      return rows[0]?.resultJson??null;
    }),
    applyUi: (projectId:string,rawOwner:DocumentOwner,input:unknown)=>transaction(async tx=>{
      const owner=Owner.parse(rawOwner);
      if(owner.kind!=='ui')fail('UI_ACTOR_REQUIRED');
      const request=z.object({documentId:Id,operationId:z.string().uuid(),expectedRevision:z.number().int().positive(),leaseEpoch:z.number().int().positive(),command:z.unknown()}).strict().parse(input);
      const command=beatDesignCommandSchema.parse(request.command);
      if(command.type!=='canvas.apply')fail('MEDIA_OPERATION_NOT_AVAILABLE');
      // The editor can edit local drafts/layout, never invent generated media,
      // cloud identities, imported files, finished results or workflow grants.
      for(const op of command.operations){
        if(op.type==='upsert_card'){
          const c=op.card;
          if(c.kind!=='generation'||c.status!=='idle'||c.url||c.assetId||c.sourceGenerationId||c.generationRunId||c.sourceConfigCardId||c.generationSnapshot||c.resultText||c.pinnedOutputId||c.error)fail('MEDIA_PROJECTION_REQUIRED');
        }else if(!['move_card','remove_card','set_references','set_camera','set_workflow'].includes(op.type))fail('MEDIA_OPERATION_NOT_AVAILABLE');
        if(op.type==='set_workflow'&&op.activeTemplate)fail('WORKFLOW_ADOPTION_NOT_AVAILABLE');
      }
      const b=await binding(tx,Id.parse(projectId));
      if(request.documentId!==b.documentId)fail('DOCUMENT_NOT_IN_PROJECT');
      const payloadHash=createHash('sha256').update(canonical({documentId:b.documentId,expectedRevision:request.expectedRevision,command})).digest('hex');
      const cached=await tx.select().from(lumiMediaReceipt).where(and(eq(lumiMediaReceipt.documentId,b.documentId),eq(lumiMediaReceipt.operationId,request.operationId))).limit(1);
      if(cached[0]){if(cached[0].payloadHash!==payloadHash)fail('OPERATION_ID_CONFLICT');return cached[0].resultJson;}
      const l=await lease(tx,b.documentId);assertOwner(l,owner,request.leaseEpoch,now());
      const s=await state(tx,b.documentId);
      if(s.snapshotVersion!==request.expectedRevision)fail('REVISION_CONFLICT',{revision:s.snapshotVersion});
      const applied=executeBeatDesignCommand({envelope:{commandId:request.operationId,projectId:b.documentId,origin:'ui',expectedRevision:request.expectedRevision,idempotencyKey:request.operationId,command},documents:{canvas:s.snapshot}});
      if(!applied.ok)fail(applied.code);if(!applied.data.canvas)fail('CANVAS_RESULT_MISSING');
      const ids=new Set(applied.data.canvas.cards.map(c=>c.id));
      for(const c of applied.data.canvas.cards)if(c.referenceCardIds.some(id=>!ids.has(id)||id===c.id))fail('REFERENCE_NODE_NOT_FOUND');
      const saved=await saveProjectSnapshot({projectId:b.documentId,document:applied.data.canvas,baseVersion:request.expectedRevision,allowEmpty:command.operations.some(op=>op.type==='remove_card'),database:tx});
      await options.afterSnapshotForTest?.();assertOwner(l,owner,request.leaseEpoch,now());
      const receipt={documentId:b.documentId,operationId:request.operationId,revision:saved.version,changedIds:applied.changedIds,payloadHash,videoRequests:0};
      await tx.insert(lumiMediaReceipt).values({id:randomUUID(),documentId:b.documentId,operationId:request.operationId,payloadHash,resultJson:receipt,createdAt:now()});
      await event(tx,b.documentId,'MEDIA_SAVED',owner,request.leaseEpoch,saved.version,now());
      return receipt;
    }),
    apply: (projectId:string,rawOwner:DocumentOwner,input:unknown)=>transaction(async tx=>{
      const owner=Owner.parse(rawOwner),command=MediaCommand.parse(input),b=await binding(tx,Id.parse(projectId));
      if(command.documentId!==b.documentId)fail('DOCUMENT_NOT_IN_PROJECT');
      // Lease renewal changes authority, not the original operation identity.
      const payloadHash=createHash('sha256').update(canonical({documentId:b.documentId,expectedRevision:command.expectedRevision,operations:command.operations})).digest('hex');
      const cached=await tx.select().from(lumiMediaReceipt).where(and(eq(lumiMediaReceipt.documentId,b.documentId),eq(lumiMediaReceipt.operationId,command.operationId))).limit(1);
      if(cached[0]){if(cached[0].payloadHash!==payloadHash)fail('OPERATION_ID_CONFLICT');return cached[0].resultJson;}
      const l=await lease(tx,b.documentId);assertOwner(l,owner,command.leaseEpoch,now());
      const s=await state(tx,b.documentId);
      if(s.snapshotVersion!==command.expectedRevision)fail('REVISION_CONFLICT',{revision:s.snapshotVersion});
      const operations=translate(s.snapshot,command.operations);
      const applied=executeBeatDesignCommand({envelope:{commandId:command.operationId,projectId:b.documentId,origin:owner.kind==='ui'?'ui':'mcp',expectedRevision:command.expectedRevision,idempotencyKey:command.operationId,command:{type:'canvas.apply',operations}},documents:{canvas:s.snapshot}});
      if(!applied.ok)fail(applied.code);if(!applied.data.canvas)fail('CANVAS_RESULT_MISSING');
      const saved=await saveProjectSnapshot({projectId:b.documentId,document:applied.data.canvas!,baseVersion:command.expectedRevision,allowEmpty:operations.some(op=>op.type==='remove_card'),database:tx});
      await options.afterSnapshotForTest?.();
      assertOwner(l,owner,command.leaseEpoch,now());
      const receipt={documentId:b.documentId,operationId:command.operationId,revision:saved.version,changedIds:applied.changedIds,payloadHash,videoRequests:0};
      await tx.insert(lumiMediaReceipt).values({id:randomUUID(),documentId:b.documentId,operationId:command.operationId,payloadHash,resultJson:receipt,createdAt:now()});
      await event(tx,b.documentId,'MEDIA_SAVED',owner,command.leaseEpoch,saved.version,now());
      return receipt;
    }),
  };
}
