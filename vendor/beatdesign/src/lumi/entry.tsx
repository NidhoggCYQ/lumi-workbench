import React,{useEffect,useMemo,useRef,useState} from 'react';
import {createRoot} from 'react-dom/client';
import {QueryClient,QueryClientProvider} from '@tanstack/react-query';
import {Toaster} from 'sonner';
import {BeatCanvasShell} from '@/components/beatcanvas/beatcanvas-shell';
import {LumiPersistenceContext,LumiResultsContext,type LumiPersistence,type LumiResult} from './controlled-snapshot';
import {setLocale} from '@/paraglide/runtime';
import './styles.css';
import '@/styles/react-flow-beatcanvas.css';
import '@lumi/tokens';
import './embed.css';

setLocale('zh',{reload:false});
const channel=location.hash.slice(1);
if(!/^[a-f0-9-]{36}$/.test(channel))throw new Error('CANVAS_PARENT_CHANNEL_REQUIRED');
const waiting=new Map<string,{resolve:(value:any)=>void;reject:(error:Error)=>void;timer:ReturnType<typeof setTimeout>}>();
const call=(action:string,params:unknown={})=>new Promise<any>((resolve,reject)=>{
 const id=crypto.randomUUID(),timer=setTimeout(()=>{waiting.delete(id);reject(new Error('CANVAS_RESPONSE_TIMEOUT_DRAFT_PRESERVED'));},20000);
 waiting.set(id,{resolve,reject,timer});parent.postMessage({kind:'lumi-canvas-request',channel,id,action,params},'*');
});
window.addEventListener('message',event=>{
 if(event.source!==parent||event.data?.channel!==channel)return;
 if(event.data.kind==='lumi-canvas-response'){
  const pending=waiting.get(event.data.id);if(!pending)return;clearTimeout(pending.timer);waiting.delete(event.data.id);
  event.data.error?pending.reject(new Error(event.data.error)):pending.resolve(event.data.result);
 }
});
// No legacy REST listener exists. Any accidental legacy read/write is denied
// locally and by Electron's network boundary; it cannot reach a provider.
window.fetch=async()=>new Response(JSON.stringify({code:-1,error:'LUMI_FEATURE_NOT_CONNECTED',message:'此功能尚未接通噜咪业务服务'}),{status:409,headers:{'content-type':'application/json'}});
const queryClient=new QueryClient({defaultOptions:{queries:{retry:false,refetchOnWindowFocus:false}}});
function App(){
 const [boot,setBoot]=useState<any>(null),[generation,setGeneration]=useState(0);
 const [phase,setPhase]=useState('loading'),[message,setMessage]=useState('正在读取媒体文档…'),[busy,setBusy]=useState(false);
 const [results, setResults] = useState<LumiResult[]>([]);
 const flush=useRef<(()=>Promise<number>)|null>(null),current=useRef<any>(null),writable=useRef(false),busyRef=useRef(false);
 // Inert blocks pointer interaction; this also blocks the editor's window-level
 // keyboard shortcuts while the UI has handed its lease to the current chat.
 useEffect(()=>{
  const guard=(event:KeyboardEvent)=>{if(!writable.current||busyRef.current){if(event.target instanceof Element&&event.target.closest('.lumi-canvas-bar'))return;event.stopImmediatePropagation();if(event.key!=='Tab')event.preventDefault();}};
  window.addEventListener('keydown',guard,true);return()=>window.removeEventListener('keydown',guard,true);
 },[]);
 const applyBoot=(data:any)=>{current.current=data;writable.current=data.control?.mode==='UI_EDITING';setBoot(data);setGeneration(n=>n+1);setPhase(writable.current?'saved':'paused');setMessage('');};
 useEffect(()=>{void call('open').then(applyBoot).catch(e=>{setPhase('error');setMessage(e.message);});},[]);
 const adapter=useMemo<LumiPersistence|null>(()=>boot?{
  documentId:boot.documentId,revision:boot.revision,snapshot:boot.snapshot,writable:()=>writable.current,
  save:async command=>{const result=await call('save',{command});current.current=result;return result;},
  receipt:operationId=>call('receipt',{operationId}),
  status:(status,detail)=>{setPhase(status);setMessage(detail??'');parent.postMessage({kind:'lumi-canvas-state',channel,status,detail},'*');},
  registerFlush:handler=>{flush.current=handler;},
  prepareQuote: (draft) => call('prepareQuote', draft),
 }:null,[boot]);
 useEffect(() => {
  let active = true;
  const refresh = async () => {
   try {
    const value = await call('generationResults');
    if (active) setResults(value);
   } catch { /* Keep last known results while the workbench reconnects. */ }
  };
  void refresh();
  const interval = setInterval(() => { void refresh(); }, 2500);
  return () => { active = false; clearInterval(interval); };
 }, []);
 useEffect(()=>{
  if(!boot)return;
  const timer=setInterval(()=>{
   if(busyRef.current)return;
   if(writable.current)void call('heartbeat').catch(e=>{writable.current=false;setPhase('error');setMessage(e.message);});
   else void call('inspect').then(data=>{if(data.revision!==current.current?.revision)applyBoot(data);}).catch(e=>setMessage(e.message));
  },7000);return()=>clearInterval(timer);
 },[Boolean(boot)]);
 useEffect(()=>{
  const handler=async(event:MessageEvent)=>{
   if(event.source!==parent||event.data?.channel!==channel||event.data.kind!=='lumi-canvas-control')return;
   try{const revision=await flush.current?.();parent.postMessage({kind:'lumi-canvas-control-result',channel,id:event.data.id,result:{revision}},'*');}
   catch(e){parent.postMessage({kind:'lumi-canvas-control-result',channel,id:event.data.id,error:e instanceof Error?e.message:'CANVAS_FLUSH_FAILED'},'*');}
  };
  window.addEventListener('message',handler);return()=>window.removeEventListener('message',handler);
 },[]);
 const perform=async(action:'pause'|'resume')=>{
  busyRef.current=true;setBusy(true);setMessage('');
  try{if(action==='pause'){const revision=await flush.current?.();if(!revision)throw new Error('CANVAS_NOT_READY');applyBoot(await call('pause',{revision}));}
   else applyBoot(await call('resume'));
  }catch(e){setPhase('error');setMessage(e instanceof Error?e.message:'CANVAS_OPERATION_FAILED');}
  finally{setBusy(false);busyRef.current=false;}
 };
 const recoverDraft=async()=>{
  if(!boot)return;
  try{
   const draft='lumi-canvas-draft:'+boot.documentId,journal='lumi-canvas-command:'+boot.documentId;
   // An explicit UI choice retains both old records before adopting the current
   // document. Conflicts are never silently merged or discarded.
   localStorage.setItem('lumi-canvas-conflict:'+boot.documentId+':'+crypto.randomUUID(),JSON.stringify({draft:localStorage.getItem(draft),command:localStorage.getItem(journal),at:Date.now()}));
   localStorage.removeItem(draft);localStorage.removeItem(journal);
   applyBoot(await call('inspect'));
  }catch(e){setMessage(e instanceof Error?e.message:'DRAFT_RECOVERY_FAILED');}
 };
 const paused=!writable.current;
 return <main className="lumi-canvas-host lumi-canvas-theme">
  <header className="lumi-canvas-bar"><div><strong>媒体画布</strong><span>{phase==='loading'?'正在打开…':phase==='error'?'需要处理':phase==='saving'||phase==='dirty'?'保存中…':paused?'已暂停手动编辑':'修改已保存'}</span></div><div><small>从提示词节点发起报价，在对话中确认</small>{boot&&<button disabled={busy||phase==='loading'} onClick={()=>void perform(paused?'resume':'pause')}>{busy?'处理中…':paused?'恢复手动编辑':'保存并交给当前对话'}</button>}</div></header>
  {message&&<div className="lumi-canvas-notice" role="alert">{message==='CANVAS_CHAT_REQUIRED'?'请先在当前项目新建会话，再把画布交给该会话。':message==='CANVAS_RESPONSE_TIMEOUT_DRAFT_PRESERVED'?'保存回执暂未收到，本地草稿和原操作已保留。':message}{message==='CANVAS_LOCAL_DRAFT_CONFLICT'&&<button onClick={()=>void recoverDraft()}>保留冲突草稿并读取当前版本</button>}{message==='CANVAS_RESPONSE_TIMEOUT_DRAFT_PRESERVED'&&writable.current&&<button onClick={()=>void flush.current?.().catch(()=>{})}>核对原操作并保存</button>}{message.includes('MEDIA_PROCESS_')&&<button onClick={()=>void call('open').then(applyBoot).catch(e=>setMessage(e.message))}>重新连接画布</button>}</div>}
  {paused&&boot&&<div className="lumi-canvas-notice">画布已保存。可回到当前对话请求 AI 编辑；点击“恢复手动编辑”后可继续拖动和修改。</div>}
  {adapter?<div className="lumi-editor-surface" inert={paused||busy}><LumiResultsContext.Provider value={results}><LumiPersistenceContext.Provider value={adapter}><BeatCanvasShell key={generation} projectId={boot.documentId} projectPath={location.pathname} initialProjectSnapshot={boot.snapshot} initialProjectSnapshotVersion={boot.revision} initialTarget="image" initialModelId={null} initialPrompt={null} initialFocusCardId={null}/></LumiPersistenceContext.Provider></LumiResultsContext.Provider></div>:<div className="lumi-canvas-loading">{phase==='error'?'画布未能打开，请保留错误信息。':'正在准备画布…'}</div>}
  <Toaster theme="dark" position="bottom-center"/>
 </main>;
}
createRoot(document.getElementById('root')!).render(<QueryClientProvider client={queryClient}><App/></QueryClientProvider>);
