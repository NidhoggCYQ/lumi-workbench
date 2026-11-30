import {createContext,useContext,useEffect,useRef,useState} from 'react';
import type {ProjectSnapshotDocument} from '@/core/projects/project-snapshot';
import {buildCanvasOperations} from '@/core/commands/canvas-diff';
export type LumiResult = { id: string; canvasNodeId: string; title: string };
export const LumiResultsContext = createContext<LumiResult[]>([]);
export type LumiPersistence={
 documentId:string;revision:number;snapshot:ProjectSnapshotDocument;
 writable:()=>boolean;
 save:(input:unknown)=>Promise<{revision:number;snapshot:ProjectSnapshotDocument;receipt:any}>;
 receipt:(operationId:string)=>Promise<any>;
 status:(state:string,detail?:string)=>void;
 registerFlush:(flush:(()=>Promise<number>)|null)=>void;
 prepareQuote:(draft:{canvasNodeId:string; title:string; prompt:string; ratio:string; duration:string|number})=>Promise<void>;
};
export const LumiPersistenceContext=createContext<LumiPersistence|null>(null);
export function useLumiSnapshotLifecycle(input:{isCanvasReady:boolean;changeSignal:unknown;build:()=>ProjectSnapshotDocument;restore:(snapshot:ProjectSnapshotDocument)=>void;allowEmpty:boolean}){
 const adapter=useContext(LumiPersistenceContext);
 const [ready,setReady]=useState(false);
 const build=useRef(input.build);build.current=input.build;
 const restore=useRef(input.restore);restore.current=input.restore;
 const revision=useRef(adapter?.revision??0),saved=useRef(adapter?.snapshot??null);
 const active=useRef(true),saving=useRef<Promise<number>|null>(null),hydrating=useRef(false);
 const allowEmpty=useRef(input.allowEmpty);allowEmpty.current=input.allowEmpty;
 const key='lumi-canvas-draft:'+adapter?.documentId;
 const journalKey='lumi-canvas-command:'+adapter?.documentId;
 const flush=async():Promise<number>=>{
  if(!adapter||!ready||!adapter.writable())return revision.current;
  if(saving.current)return saving.current;
  const run=async()=>{
   for(;;){
    const snapshot=build.current();
    const operations=buildCanvasOperations(saved.current,snapshot,allowEmpty.current);
    if(!operations.length){adapter.status('saved');return revision.current;}
    localStorage.setItem(key,JSON.stringify({baseRevision:revision.current,snapshot}));
    const pending=localStorage.getItem(journalKey);
    const command=pending?JSON.parse(pending):{documentId:adapter.documentId,operationId:crypto.randomUUID(),expectedRevision:revision.current,command:{type:'canvas.apply',operations}};
    localStorage.setItem(journalKey,JSON.stringify(command));adapter.status('saving');
    const result=await adapter.save(command);
    revision.current=result.revision;saved.current=result.snapshot;
    localStorage.removeItem(journalKey);
    if(JSON.stringify(snapshot)===JSON.stringify(build.current())){
     // The editor already has this version. Rehydrating on each keystroke/save
     // would clear its selection, prompt focus and undo history.
     localStorage.removeItem(key);adapter.status('saved');return revision.current;
    }
   }
  };
  saving.current=run().catch(error=>{adapter.status('error',error.message);throw error;}).finally(()=>{saving.current=null;});
  return saving.current;
 };
 const flushRef=useRef(flush);flushRef.current=flush;
 useEffect(()=>{
  active.current=true;return()=>{active.current=false;adapter?.registerFlush(null);};
 },[adapter]);
 useEffect(()=>{
  if(!adapter||!input.isCanvasReady||hydrating.current)return;
  hydrating.current=true;
  void(async()=>{
   let snapshot=adapter.snapshot;
   const stored=localStorage.getItem(key),pending=localStorage.getItem(journalKey);
   if(stored&&adapter.writable()){
    const draft=JSON.parse(stored);
    const receipt=pending?await adapter.receipt(JSON.parse(pending).operationId):null;
    if(draft.baseRevision!==adapter.revision&&receipt?.revision!==adapter.revision)throw new Error('CANVAS_LOCAL_DRAFT_CONFLICT');
    if(receipt)localStorage.removeItem(journalKey);
    snapshot=draft.snapshot;
   }
   if(!active.current)return;
   restore.current(snapshot);setReady(true);adapter.status(adapter.writable()?'saved':'paused');
  })().catch(error=>adapter.status('error',error.message));
 },[adapter,input.isCanvasReady,key,journalKey]);
 useEffect(()=>{
  if(!adapter||!ready)return;
  adapter.registerFlush(()=>flushRef.current());
  if(!adapter.writable())return;
  const snapshot=build.current();
  if(JSON.stringify(snapshot)===JSON.stringify(saved.current))return;
  try{localStorage.setItem(key,JSON.stringify({baseRevision:revision.current,snapshot}));adapter.status('dirty');}
  catch(error){adapter.status('error',error instanceof Error?error.message:'LOCAL_DRAFT_STORAGE_FAILED');return;}
  const timer=setTimeout(()=>void flushRef.current().catch(()=>{}),250);
  return()=>clearTimeout(timer);
 },[adapter,ready,input.changeSignal,input.build,key]);
 return {controlled:Boolean(adapter),ready};
}
