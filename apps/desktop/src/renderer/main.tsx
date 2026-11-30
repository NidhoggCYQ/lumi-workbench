import { SimulationReviewPanel } from './SimulationReviewPanel.js';
import { ProductionPlanCard, sampleRequest } from './ProductionPlanCard.js';
import type { ProductionPlan } from '../../../../packages/contracts/src/production-plan.js';
import { CanvasPanel, type CanvasHandle } from './CanvasPanel.js';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import '../../../../packages/ui/src/tokens.css';
import './workbench.css';
import { Icon, Status, ResultStorage, Empty, tabs, shortId, type Tab, type Overview, type WorkspaceChat, type Material, type BatchDetail } from './ui.js';
import { ToolActivity } from './ToolActivity.js';
import { BatchCard } from './BatchCard.js';
import { TaskPanel } from './TaskPanel.js';
import { LibraryPanel } from './LibraryPanel.js';
import { SettingsPanel } from './SettingsPanel.js';

declare global { interface Window { lumi: { call: (method: string, params?: unknown) => Promise<any> } } }
const initialOverview: Overview = { projects: [], chats: [], batches: [], counters: {}, fakeStats: {}, production: false };
function useMedia(query: string) {
  const [matches, setMatches] = useState(() => matchMedia(query).matches);
  useEffect(() => { const media = matchMedia(query); const update = () => setMatches(media.matches); media.addEventListener('change', update); update(); return () => media.removeEventListener('change', update); }, [query]);
  return matches;
}
function ProjectDialog({ onClose, onCreate }: { onClose: () => void; onCreate: (name: string) => Promise<void> }) {
  const [name, setName] = useState(''), [busy, setBusy] = useState(false), [error, setError] = useState('');
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    ref.current?.querySelector('input')?.focus();
    return () => previous?.focus();
  }, []);
  return <div className="modal-backdrop" onMouseDown={event => { if (event.target === event.currentTarget && !busy) onClose(); }}><div className="project-dialog card" role="dialog" aria-modal="true" aria-labelledby="project-dialog-title" ref={ref} onKeyDown={event => {
    if (event.key === 'Escape' && !busy) onClose();
    if (event.key === 'Tab') {
      const nodes = [...ref.current!.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled)')];
      const first = nodes[0], last = nodes.at(-1);
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
      if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
    }
  }}><header className="row-between"><h2 id="project-dialog-title">新建项目</h2><button className="icon-button" aria-label="关闭新建项目" onClick={onClose} disabled={busy}><Icon name="close"/></button></header><p>项目内的对话和制作批次各自保存，不继承其他项目的费用批准。</p><form onSubmit={event => { event.preventDefault(); if (!name.trim() || busy) return; setBusy(true); void onCreate(name.trim()).catch(e => { setError(e.message); setBusy(false); }); }}><label className="form-label" htmlFor="project-name">项目名称</label><input id="project-name" maxLength={80} value={name} onChange={event => setName(event.target.value)} placeholder="例如：咕嘎的短片计划" disabled={busy}/>{error && <p role="alert" className="field-error">{error}</p>}<footer><button type="button" onClick={onClose} disabled={busy}>取消</button><button className="primary" disabled={!name.trim() || busy}>{busy ? '创建中…' : '创建项目'}</button></footer></form></div></div>;
}

function App() {
  const [overview, setOverview] = useState<Overview>(initialOverview);
  const [projectId, setProjectId] = useState('');
  const [chat, setChat] = useState<WorkspaceChat | null>(null);
  const [tab, setTab] = useState<Tab>('chat');
  const [settings, setSettings] = useState(false);
  const [text, setText] = useState('');
  const [search, setSearch] = useState('');
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [error, setError] = useState('');
  const [connected, setConnected] = useState(false);
  const [loading, setLoading] = useState(true);
  const [newProject, setNewProject] = useState(false);
  const [confirmingPlan,setConfirmingPlan]=useState<string|null>(null);
  const [operationBusy, setOperationBusy] = useState(false);
  const [busyChats, setBusyChats] = useState<Set<string>>(new Set());
  const [draftState, setDraftState] = useState('');
  const [reviewBatch,setReviewBatch] = useState<string|null>(null);
  const [selectedTask, setSelectedTask] = useState<string | null>(null);
  const [detail, setDetail] = useState<BatchDetail | null>(null);
  const [ackLoss, setAckLoss] = useState(false);
  const [reviewExpanded, setReviewExpanded] = useState(false);
  const [materials, setMaterials] = useState<Material[]>([]);
  const [paths, setPaths] = useState<{ source: string; cache: string; profile: string } | null>(null);
  const [theme, setTheme] = useState(localStorage.getItem('theme') ?? 'system');
  const [glass, setGlass] = useState(localStorage.getItem('glass') !== 'off');
  const [highContrast, setHighContrast] = useState(localStorage.getItem('contrast') === 'high');
  const [fontScale, setFontScale] = useState(localStorage.getItem('font-scale') ?? '1');
  const [rightOpen, setRightOpen] = useState(localStorage.getItem('right-open') !== 'off');
  const [statusDrawer, setStatusDrawer] = useState(false);
  const [sideDrawer, setSideDrawer] = useState(false);
  const compact = useMedia('(max-width: 1219px)'), narrow = useMedia('(max-width: 899px)');
  const projectRef = useRef(''), chatRef = useRef<string | null>(null);
  const textRef = useRef('');
  const draftTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const draftPending = useRef<{ projectId: string; id: string; text: string } | null>(null);
  const booted = useRef(false);
  const messagesRef = useRef<HTMLDivElement>(null), nearBottom = useRef(true);
  const searchRef = useRef<HTMLInputElement>(null);
  const sendLocks = useRef(new Set<string>());
  const navigationVersion = useRef(0);
  const canvasRef = useRef<CanvasHandle>(null);
  const [canvasOpened,setCanvasOpened] = useState(false);

  const refresh = useCallback(async () => {
    const next = await window.lumi.call('overview') as Overview;
    setOverview(next); setConnected(true); return next;
  }, []);
  const report = (value: unknown) => setError(value instanceof Error ? value.message : String(value));
  const flushDraft = useCallback(async () => {
    if (draftTimer.current) clearTimeout(draftTimer.current);
    const pending = draftPending.current;
    if (!pending) return;
    draftPending.current = null;
    try {
      await window.lumi.call('saveDraft', pending);
      if (localStorage.getItem('unsaved-chat:' + pending.id) === pending.text) localStorage.removeItem('unsaved-chat:' + pending.id);
      if (chatRef.current === pending.id && !draftPending.current) setDraftState('草稿已保存');
    } catch (e) {
      // Preserve unsaved text locally as well, but never auto-send it.
      if (localStorage.getItem('unsaved-chat:' + pending.id) === null) localStorage.setItem('unsaved-chat:' + pending.id, pending.text);
      if (chatRef.current === pending.id) setDraftState('草稿暂存于本机');
      report(e);
    }
  }, []);
  const updateText = (value: string) => {
    setText(value); textRef.current = value;
    if (!chatRef.current) { localStorage.setItem('unsent:' + projectRef.current, value); setDraftState(value ? '草稿暂存于本机' : ''); return; }
    localStorage.setItem('unsaved-chat:' + chatRef.current, value);
    draftPending.current = { projectId: projectRef.current, id: chatRef.current, text: value };
    setDraftState('保存中…');
    if (draftTimer.current) clearTimeout(draftTimer.current);
    draftTimer.current = setTimeout(() => void flushDraft(), 350);
  };
  const openChat = async (pid: string, id: string | null) => {
    const navigation = ++navigationVersion.current;
    await canvasRef.current?.flush();
    await flushDraft();
    if (pid !== projectRef.current) setCanvasOpened(false);
    if (navigation !== navigationVersion.current) return;
    projectRef.current = pid; chatRef.current = id;
    setProjectId(pid); setTab('chat'); setSettings(false); setSideDrawer(false); setError(''); setSelectedTask(null); setDetail(null);
    localStorage.setItem('active-project', pid);
    if (id) localStorage.setItem('active-chat:' + pid, id); else localStorage.removeItem('active-chat:' + pid);
    setChat(null); setLoading(!!id); setReviewExpanded(false); nearBottom.current = true;
    if (!id) {
      const value = localStorage.getItem('unsent:' + pid) ?? '';
      setText(value); textRef.current = value; setDraftState(value ? '草稿暂存于本机' : ''); return;
    }
    try {
      const next = await window.lumi.call('getChat', { projectId: pid, id }) as WorkspaceChat;
      if (projectRef.current !== pid || chatRef.current !== id) return;
      const recovery = localStorage.getItem('unsaved-chat:' + id);
      const value = recovery ?? next.draft;
      setChat(next); setText(value); textRef.current = value; setDraftState(recovery !== null ? '草稿暂存于本机' : value ? '草稿已保存' : '会话已保存');
    } finally { if (chatRef.current === id) setLoading(false); }
  };
  const activateProject = async (pid: string, data = overview) => {
    const last = localStorage.getItem('active-chat:' + pid);
    await openChat(pid, data.chats.find(item => item.projectId === pid && item.id === last)?.id ?? null);
  };
  const createChat = async () => {
    const pid = projectRef.current;
    if (!pid) return;
    await flushDraft();
    const next = await window.lumi.call('newChat', { projectId: pid }) as WorkspaceChat;
    await refresh(); await openChat(pid, next.id);
  };
  const perform = async (action: () => Promise<unknown>) => {
    setError('');
    try { return await action(); } catch (e) { report(e); return undefined; }
  };
  const boot = async () => {
    const next = await refresh();
    const preferred = localStorage.getItem('active-project');
    const pid = next.projects.find(p => p.id === preferred)?.id ?? next.projects[0]?.id;
    if (pid) await activateProject(pid, next);
    const [locations, resources] = await Promise.all([window.lumi.call('paths'), window.lumi.call('materials')]);
    setPaths(locations); setMaterials(resources); setLoading(false); booted.current = true;
  };
  useEffect(() => {
    void boot().catch(e => { report(e); setConnected(false); setLoading(false); });
    let inFlight = false;
    const timer = setInterval(() => {
      if (!booted.current || inFlight) return;
      inFlight = true;
      const pid = projectRef.current, id = chatRef.current;
      void refresh().then(async () => {
        if (!id) return;
        const next = await window.lumi.call('getChat', { projectId: pid, id });
        if (projectRef.current === pid && chatRef.current === id) setChat(next);
      }).catch(() => setConnected(false)).finally(() => { inFlight = false; });
    }, 2000);
    return () => { clearInterval(timer); if (draftTimer.current) clearTimeout(draftTimer.current); };
  }, []);
  useEffect(() => {
    const media = matchMedia('(prefers-color-scheme: dark)');
    const apply = () => document.documentElement.classList.toggle('dark', theme === 'dark' || theme === 'system' && media.matches);
    apply(); media.addEventListener('change', apply); localStorage.setItem('theme', theme);
    return () => media.removeEventListener('change', apply);
  }, [theme]);
  useEffect(() => {
    document.documentElement.classList.toggle('solid', !glass);
    document.documentElement.classList.toggle('high-contrast', highContrast);
    document.documentElement.style.setProperty('--font-scale', fontScale);
    localStorage.setItem('glass', glass ? 'on' : 'off'); localStorage.setItem('contrast', highContrast ? 'high' : 'normal'); localStorage.setItem('font-scale', fontScale);
  }, [glass, highContrast, fontScale]);
  useEffect(() => { localStorage.setItem('right-open', rightOpen ? 'on' : 'off'); }, [rightOpen]);
  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') { event.preventDefault(); if (narrow) setSideDrawer(true); setTimeout(() => searchRef.current?.focus(), 0); }
      if (event.key === 'Escape') { setSideDrawer(false); setStatusDrawer(false); }
    };
    window.addEventListener('keydown', key); return () => window.removeEventListener('keydown', key);
  }, [narrow]);
  useEffect(() => {
    const drawer = sideDrawer && narrow ? document.querySelector<HTMLElement>('.sidebar') : statusDrawer && compact ? document.querySelector<HTMLElement>('.project-state') : null;
    if (!drawer) return;
    const previous = document.activeElement as HTMLElement | null;
    const nodes = () => [...drawer.querySelectorAll<HTMLElement>('button:not(:disabled),input,select,[tabindex="0"]')].filter(el => el.offsetParent !== null);
    nodes()[0]?.focus();
    const trap = (event: KeyboardEvent) => {
      if (event.key !== 'Tab') return;
      const items = nodes(), first = items[0], last = items.at(-1);
      if (event.shiftKey && (document.activeElement === first || !drawer.contains(document.activeElement))) { event.preventDefault(); last?.focus(); }
      if (!event.shiftKey && (document.activeElement === last || !drawer.contains(document.activeElement))) { event.preventDefault(); first?.focus(); }
    };
    window.addEventListener('keydown', trap);
    return () => { window.removeEventListener('keydown', trap); previous?.focus(); };
  }, [sideDrawer, statusDrawer, narrow, compact]);
  useEffect(() => {
    if (nearBottom.current && messagesRef.current) messagesRef.current.scrollTop = messagesRef.current.scrollHeight;
  }, [chat?.messages.at(-1)?.id, chat?.messages.at(-1)?.text, chat?.messages.at(-1)?.pending, tab]);

  const project = overview.projects.find(item => item.id === projectId);
  const rows = overview.batches.filter(item => item.projectId === projectId);
  const detailTarget = tab === 'chat' ? chat?.boundBatchId : selectedTask;
  useEffect(() => {
    let current = true; setDetail(null);
    if (detailTarget && !detailTarget.startsWith('synthetic-')) {
      void window.lumi.call('inspectBatch', { projectId, batchId: detailTarget }).then(value => { if (current) setDetail(value); }).catch(e => { if (current) report(e); });
    }
    return () => { current = false; };
  }, [detailTarget, projectId, overview.service?.cursor]);

  const send = async () => {
    const pid = projectRef.current, prompt = textRef.current.trim();
    const initialKey = chatRef.current ?? 'new:' + pid;
    if (!pid || !prompt || !connected || sendLocks.current.has(initialKey)) return;
    sendLocks.current.add(initialKey);
    let target = chat;
    try {
      await flushDraft();
      if (!target) {
        target = await window.lumi.call('newChat', { projectId: pid }) as WorkspaceChat;
        if (projectRef.current === pid && !chatRef.current) {
          chatRef.current = target.id; localStorage.setItem('active-chat:' + pid, target.id); setChat(target);
        }
      }
      sendLocks.current.add(target.id); setBusyChats(new Set(sendLocks.current));
      const id = target.id;
      if (chatRef.current === id) {
        setChat({ ...target, messages: [...target.messages, { id: 'local-user', role: 'user', text: prompt, pending: false, createdAt: Date.now() }, { id: 'local-assistant', role: 'assistant', text: '', pending: true, createdAt: Date.now() }] });
        setText(''); textRef.current = ''; setDraftState('本次回复进行中'); setReviewExpanded(false); nearBottom.current = true;
      }
      localStorage.removeItem('unsent:' + pid); localStorage.removeItem('unsaved-chat:' + id);
      const result = await window.lumi.call('chat', { projectId: pid, id, text: prompt });
      if (projectRef.current === pid && chatRef.current === id) { setChat(result); setDraftState('会话已保存'); }
      await refresh();
    } catch (e) {
      report(e);
      if (target) {
        const id = target.id;
        try {
          const saved = await window.lumi.call('getChat', { projectId: pid, id }) as WorkspaceChat;
          if (projectRef.current === pid && chatRef.current === id) setChat(saved);
          const submitted = saved.messages[target.messages.length];
          if (submitted?.role !== 'user' || submitted.text !== prompt) {
            localStorage.setItem('unsaved-chat:' + id, prompt);
            if (chatRef.current === id) updateText(prompt);
          }
        } catch { localStorage.setItem('unsaved-chat:' + id, prompt); }
      }
    } finally {
      sendLocks.current.delete(initialKey); if (target) sendLocks.current.delete(target.id);
      setBusyChats(new Set(sendLocks.current));
    }
  };
  const chatBusy = busyChats.has(chat?.id ?? 'new:' + projectId) || !!chat?.messages.some(message => message.pending);
  const bind = (batchId: string) => perform(async () => {
    if (!chat) return;
    try {
      const next = await window.lumi.call('bindBatch', { projectId, id: chat.id, batchId: batchId || null, expectedRevision: chat.bindingRevision });
      if (chatRef.current === next.id) setChat(next); await refresh();
    } catch (e) {
      const current = await window.lumi.call('getChat', { projectId, id: chat.id });
      if (chatRef.current === current.id) setChat(current);
      throw e;
    }
  });
  const confirmPlan = (plan:ProductionPlan) => perform(async () => {
    if (!chat || confirmingPlan) return;
    const {id,projectId:pid,bindingRevision} = chat;
    setConfirmingPlan(plan.id);
    try {
      const result = await window.lumi.call('confirmProductionPlan',{
        projectId:pid,id,planId:plan.id,planHash:plan.planHash,expectedBindingRevision:bindingRevision,
      });
      if (projectRef.current===pid && chatRef.current===id) {
        setChat(result.chat);
        if (result.chat.boundBatchId===result.batchId) setReviewExpanded(true);
      }
      await refresh();
    } finally { setConfirmingPlan(null); }
  });
  const openResult = (batchId:string) => {
    setReviewBatch(batchId);
    setTab('review');
    setError('');
  };
  const createDraft = () => perform(async () => {
    if (operationBusy) return;
    setOperationBusy(true);
    try {
      const result = await window.lumi.call('demoDraft', { projectId, sourceEventId: crypto.randomUUID() });
      await refresh(); setSelectedTask(result.batchId); setTab('tasks');
    } finally { setOperationBusy(false); }
  });
  const batchOperation = (method: string) => perform(async () => {
    if (!detail || operationBusy) return;
    const target = detail.batch.id, pid = projectId;
    setOperationBusy(true);
    try {
      const result = await window.lumi.call(method, { projectId, batchId: detail.batch.id, ...(method === 'approveDemo' ? { ackLoss } : {}) });
      if (result?.message) setError(result.message);
      await refresh();
      if (method==='receiveSimulationResult' && projectRef.current===pid) openResult(target);
    } finally { setOperationBusy(false); }
  });
  const setWorkspaceTab = (value: Tab) => { if(value==='canvas')setCanvasOpened(true); void flushDraft(); setTab(value); setSettings(false); setError(''); };
  const filteredProjects = overview.projects.filter(p => !search || p.name.includes(search) || overview.chats.some(c => c.projectId === p.id && c.title.includes(search)));
  const panelShown = compact ? statusDrawer : rightOpen;
  const linked = !!chat?.boundBatchId;

  return <div className={'workbench ' + (panelShown && !compact && !settings ? 'with-status ' : '') + (sideDrawer ? 'sidebar-open ' : '')}>
    {narrow && sideDrawer && <button className="drawer-overlay" aria-label="关闭项目侧栏遮罩" onClick={() => setSideDrawer(false)}/>}
    <aside className="sidebar" aria-label="项目与会话"><div className="brand"><span className="brand-mark">噜</span><strong>噜咪工作台</strong><span className="version">1.0</span>{narrow && <button className="icon-button" aria-label="关闭项目侧栏" onClick={() => setSideDrawer(false)}><Icon name="close"/></button>}</div><label className="search-field"><Icon name="search" size={16}/><input ref={searchRef} value={search} onChange={event => setSearch(event.target.value)} placeholder="搜索项目 / 会话" aria-label="搜索项目或会话"/><kbd>Ctrl K</kbd></label><button className="new-project" onClick={() => setNewProject(true)} disabled={!connected}><Icon name="plus"/>新建项目</button><div className="sidebar-section-label">我的项目<span>{overview.projects.length}</span></div><nav className="project-tree" aria-label="项目列表">{filteredProjects.map(p => <section key={p.id} className={'project-group ' + (projectId === p.id ? 'current' : '')}><div className="project-row"><button className="tree-toggle" aria-label={(collapsed.has(p.id) ? '展开' : '折叠') + p.name} aria-expanded={!collapsed.has(p.id)} onClick={() => setCollapsed(previous => { const next = new Set(previous); next.has(p.id) ? next.delete(p.id) : next.add(p.id); return next; })}><Icon name={collapsed.has(p.id) ? 'chevron' : 'down'} size={13}/></button><button className="project-name" aria-current={projectId === p.id ? 'true' : undefined} onClick={() => void perform(() => activateProject(p.id))}><Icon name="folder" size={16}/><span>{p.name}</span></button><span className="project-count">{overview.chats.filter(c => c.projectId === p.id).length}</span></div>{(!collapsed.has(p.id) || search) && <div className="project-chats">{overview.chats.filter(c => c.projectId === p.id && (!search || p.name.includes(search) || c.title.includes(search))).map(c => <button key={c.id} className={'chat-link ' + (chat?.id === c.id && !settings ? 'active' : '')} aria-current={chat?.id === c.id ? 'page' : undefined} onClick={() => void perform(() => openChat(p.id, c.id))}><Icon name="chat" size={14}/><span>{c.title}</span>{c.boundBatchId && <i className="dot brand" title="已关联原批次"/>}</button>)}<button className="chat-link new-chat" onClick={() => void perform(async () => { if (projectId !== p.id) await activateProject(p.id); await createChat(); })} disabled={!connected}><Icon name="plus" size={14}/>新建会话</button></div>}</section>)}{search && !filteredProjects.length && <p className="sidebar-empty">没有匹配的项目或会话。</p>}</nav><div className="sidebar-footer"><div className="dispatcher-card"><div className="row-between"><span className="title-with-icon"><i className={'dot ' + (!connected ? 'error' : 'idle')}/>{connected ? (overview.counters.dispatcher === 'RUNNING' ? '派发器运行中' : '派发器已停止') : '业务服务未连接'}</span><Icon name="pause" size={13}/></div><dl><dt>云端已受理</dt><dd>{overview.counters.cloudActive ?? 0} / 5</dd><dt>本地未知保留</dt><dd>{overview.counters.unknownReservations ?? 0}</dd></dl><p>打开应用不会自动提交任务。</p></div><button className={'settings-button ' + (settings ? 'active' : '')} onClick={() => { void flushDraft(); setSettings(true); setSideDrawer(false); }}><Icon name="settings"/>设置与存储</button><div className="build-note">开发验证版 · 本地假模型<br/>关闭窗口将退出开发服务</div></div></aside>

    <main className="workspace"><header className="workspace-header"><div className="workspace-heading">{narrow && <button className="icon-button" aria-label="打开项目侧栏" onClick={() => setSideDrawer(true)}><Icon name="folder"/></button>}<div><div className="breadcrumb">{project?.name ?? '读取项目…'}<Icon name="chevron" size={11}/><span>{settings ? '设置' : '工作区'}</span></div><h1>{settings ? '设置与存储' : chat?.title ?? '开始新的创作'}</h1><p>{linked && !settings ? '已关联原批次 ' + shortId(chat!.boundBatchId!) + ' · 切换会话不改变批准' : '聊天、制作和媒体工作区，共用同一份项目记录。'}</p></div></div><div className="header-actions"><span className="tag local-tag">本地实验 · 真实费用 ¥0.00</span><button className="icon-button" aria-label="切换明暗主题" title="切换明暗主题" onClick={() => setTheme(document.documentElement.classList.contains('dark') ? 'light' : 'dark')}><span aria-hidden="true">◐</span></button><button className={'icon-button ' + (panelShown ? 'active' : '')} aria-label="切换项目状态栏" aria-pressed={panelShown} onClick={() => compact ? setStatusDrawer(value => !value) : setRightOpen(value => !value)}><Icon name="panel"/></button></div></header>
      {!settings && <nav className="workspace-tabs" role="tablist" aria-label="工作区">{tabs.map((item,index) => <button key={item.id} id={item.id + '-tab'} role="tab" aria-selected={tab === item.id} aria-controls={item.id + '-panel'} tabIndex={tab === item.id ? 0 : -1} onClick={() => setWorkspaceTab(item.id)} onKeyDown={event => { let next: number | undefined; if (event.key === 'ArrowRight') next = (index + 1) % tabs.length; if (event.key === 'ArrowLeft') next = (index + tabs.length - 1) % tabs.length; if (event.key === 'Home') next = 0; if (event.key === 'End') next = tabs.length - 1; if (next !== undefined) { event.preventDefault(); const target = tabs[next]!; setWorkspaceTab(target.id); document.getElementById(target.id + '-tab')?.focus(); } }}><Icon name={item.icon} size={16}/>{item.label}{item.id === 'tasks' && rows.length > 0 && <span className="tab-count">{rows.length}</span>}</button>)}</nav>}
      {!connected && !loading && <div className="connection-notice" role="status"><Icon name="info"/><span>暂时无法连接业务服务，保留上次显示。新的提交已停用。</span><button onClick={() => void perform(boot)}>重新连接</button></div>}
      {error && <div role="alert" className="error-banner"><span><strong>操作未完成</strong><code>{error}</code></span><button className="icon-button" aria-label="关闭错误提示" onClick={() => setError('')}><Icon name="close" size={15}/></button></div>}
      {canvasOpened && project && <CanvasPanel key={project.id} ref={canvasRef} projectId={project.id} chatId={chat?.id ?? null} visible={!settings && tab==='canvas'}/>}
      {settings ? <section className="workspace-content"><button className="text-button back-link" onClick={() => setSettings(false)}>← 返回工作区</button><SettingsPanel theme={theme} onTheme={setTheme} glass={glass} onGlass={setGlass} highContrast={highContrast} onHighContrast={setHighContrast} fontScale={fontScale} onFontScale={setFontScale} paths={paths}/></section> : <section id={tab + '-panel'} hidden={tab==='canvas'} className={'workspace-content ' + (tab === 'chat' ? 'chat-panel' : '')} role="tabpanel" aria-labelledby={tab + '-tab'}>
        {tab === 'chat' && <><div className="batch-binding"><div className="binding-label"><Icon name="link" size={15}/><span>继续原批次</span></div><select aria-label="关联原批次" value={chat?.boundBatchId ?? ''} disabled={!chat || !connected} onChange={event => void bind(event.target.value)}><option value="">{chat ? '尚未关联 · 不自动新建' : '先开始会话，再选择原批次'}</option>{rows.map(row => <option key={row.id} value={row.id}>本地实验 · {shortId(row.id)}</option>)}</select><span className="binding-caption">关联只选目标，不触发生成</span></div><div className="chat-scroll" ref={messagesRef} onScroll={() => { const el = messagesRef.current; if (el) nearBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 64; }}>
          {loading ? <div className="loading-panel" role="status">正在读取原会话…</div> : !chat?.messages.length ? <div className="welcome"><span className="assistant-symbol">噜</span><h2>这次，想做什么作品？</h2><p>从一个想法开始。剧情、素材、制作与审核，都留在这个项目里。</p><div className="welcome-actions"><button onClick={() => updateText(sampleRequest)}><Icon name="chat"/>试做一份制作方案<Icon name="chevron" size={14}/></button><button onClick={() => setWorkspaceTab('library')}><Icon name="library"/>查看五套共用剧情<Icon name="chevron" size={14}/></button><button onClick={() => setWorkspaceTab('tasks')}><Icon name="tasks"/>跟进已有制作批次<Icon name="chevron" size={14}/></button></div><div className="welcome-note"><Icon name="info" size={15}/>当前使用本地假模型。正式模型和视频制作尚未开放。</div></div> : <div className="conversation">{chat.messages.map(message => <article key={message.id} className={'message ' + message.role}><div className="message-avatar" aria-hidden="true">{message.role === 'user' ? '你' : '噜'}</div><div className="message-content"><header><strong>{message.role === 'user' ? '你' : '噜咪'}</strong>{message.role === 'assistant' && <span>DSH · 本地验证</span>}</header><div className="message-text">{message.pending ? <span className="reply-pending" role="status"><i/><i/><i/><span>正在回复…</span></span> : message.text}</div>{(chat.productionPlans ?? []).filter(plan=>plan.assistantId===message.id).map(plan=><ProductionPlanCard key={plan.id} plan={plan} busy={confirmingPlan!==null || chatBusy} onConfirm={()=>void confirmPlan(plan)} onViewBatch={()=>{setSelectedTask(plan.batchId);setWorkspaceTab('tasks');}}/>)}{message.role === 'assistant' && <ToolActivity traces={(chat.toolTraces ?? []).filter(trace => trace.assistantId === message.id)}/>} {message.role === 'assistant' && !message.pending && <details className="message-details"><summary><Icon name="check" size={12}/>会话已保存 · 查看来源</summary><dl><dt>本条消息</dt><dd className="mono">{message.id}</dd><dt>DSH 会话</dt><dd className="mono">{chat.sessionId}</dd><dt>运行范围</dt><dd>本地假模型回复；未调用视频生成工具。</dd></dl></details>}</div></article>)}</div>}
          {detail && <div className="chat-review"><button className="bound-review-toggle" aria-expanded={reviewExpanded} aria-controls="chat-review-package" onClick={() => setReviewExpanded(value => !value)}><Icon name="review" size={16}/><span>已关联原批次 · {shortId(detail.batch.id)}</span><span className="muted">{reviewExpanded ? '收起审阅包' : '查看完整审阅包'}</span><Icon name={reviewExpanded ? 'down' : 'chevron'} size={14}/></button>{reviewExpanded && <div id="chat-review-package"><BatchCard detail={detail} ackLoss={ackLoss} setAckLoss={setAckLoss} onApprove={() => void batchOperation('approveDemo')} onReconcile={() => void batchOperation('reconcileDemo')} onRenewQuote={() => void batchOperation('renewSimulationQuote')} onReceive={() => void batchOperation('receiveSimulationResult')} onReview={() => detail && openResult(detail.batch.id)} busy={operationBusy || !connected}/></div>}</div>}
        </div></>}
        {tab === 'tasks' && <TaskPanel overview={overview} rows={rows} selected={selectedTask} onSelect={setSelectedTask} detail={detail} onCreate={() => void createDraft()} onApprove={() => void batchOperation('approveDemo')} onReconcile={() => void batchOperation('reconcileDemo')} onRenewQuote={() => void batchOperation('renewSimulationQuote')} onReceive={() => void batchOperation('receiveSimulationResult')} onReview={() => detail && openResult(detail.batch.id)} ackLoss={ackLoss} setAckLoss={setAckLoss} busy={operationBusy || !connected}/>}
        {tab === 'library' && <LibraryPanel materials={materials}/>}

        {tab === 'review' && <SimulationReviewPanel
          key={projectId}
          results={(overview.simulationResults ?? []).filter(result=>result.projectId===projectId)}
          selected={reviewBatch}
          onSelect={setReviewBatch}
          onChange={refresh}
        />}
      </section>}
      {!settings && tab === 'chat' && <div className="composer-area"><div className="composer"><textarea aria-label="发送给噜咪的消息" placeholder={chatBusy ? '本次回复进行中…可以切换到其他会话' : '描述你的想法，或继续讨论这次创作…'} value={text} maxLength={12000} onBlur={() => void flushDraft()} onChange={event => updateText(event.target.value)} onKeyDown={event => { if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); if (!chatBusy) void send(); } }}/><footer><div className="composer-context"><span><i className="dot brand"/>DSH · 本地假模型</span><span className="draft-status" role="status">{draftState}</span></div><button className="primary send-button" aria-label="发送消息" disabled={chatBusy || !text.trim() || !connected || loading} onClick={() => void send()}><Icon name="send" size={16}/>{chatBusy ? '回复中' : '发送'}</button></footer></div><p className="composer-note">Enter 发送 · Shift + Enter 换行　<span>会话文字不会代替费用批准</span></p></div>}
      <footer className="statusbar"><span><i className={'dot ' + (connected ? 'ok' : 'error')}/>{connected ? '业务服务已连接' : '等待连接'}<span className="cursor-label">事件游标 {overview.service?.cursor ?? '—'}</span></span><span>{overview.counters.unknownReservations ? '原请求待核实 · 不自动重发' : '开发验证 · 正式生成未启用'}</span></footer>
    </main>

    {!settings && panelShown && <>{compact && <button className="drawer-overlay status-overlay" aria-label="关闭项目状态遮罩" onClick={() => setStatusDrawer(false)}/>}<aside className={'project-state ' + (compact ? 'as-drawer' : '')} aria-label="当前项目状态"><header className="row-between"><h2>当前项目</h2><button className="icon-button" aria-label="关闭项目状态" onClick={() => compact ? setStatusDrawer(false) : setRightOpen(false)}><Icon name="close" size={15}/></button></header><div className="context-card"><strong>{project?.name ?? '—'}</strong><p>{overview.chats.filter(c => c.projectId === projectId).length} 条会话 · {rows.length} 个本地实验</p><code>{shortId(projectId)}</code></div><h3>角色与剧情</h3><div className="context-card"><div className="role-avatars"><img src="materials/guga.jpg" alt="咕嘎参考图"/><img src="materials/muscle-dog.png" alt="筋肉狗参考图"/><div><strong>咕嘎 / 筋肉狗</strong><span>2 份正式参考文件</span></div></div><p>5 套共用剧情已登记。尚未确认本次分支与通道绑定。</p><button className="text-button" onClick={() => { setWorkspaceTab('library'); setStatusDrawer(false); }}>查看剧情与来源<Icon name="chevron" size={13}/></button></div><h3>当前批次</h3><div className="context-card">{detail ? <><code>{shortId(detail.batch.id)}</code><div className="context-status"><span>生成</span><Status state={detail.attempt?.state ?? 'DRAFT'}/></div><div className="context-status"><span>批准</span><span>{detail.approval ? detail.approval.expiresAt > Date.now() ? '已记录' : '已到期' : '尚未批准'}</span></div><div className="context-status"><span>落盘</span><ResultStorage result={detail.result}/></div><div className="context-status"><span>检查</span><Status axis="review" state={detail.result?.review ?? "NOT_CHECKED"}/></div></> : <><p>尚未选择原批次。</p><button className="text-button" onClick={() => { setWorkspaceTab('tasks'); setStatusDrawer(false); }}>查看制作任务<Icon name="chevron" size={13}/></button></>}</div><h3>保存与恢复</h3><div className="context-card sync-facts"><p><Icon name="check" size={14}/>会话与草稿在本机保存</p><p><Icon name="review" size={14}/>业务状态以任务账本为准</p><p><Icon name="refresh" size={14}/>重启先恢复，不自动重发</p><small>对话摘要不能代替云端受理证据。</small></div></aside></>}
    {newProject && <ProjectDialog onClose={() => setNewProject(false)} onCreate={async name => { const created = await window.lumi.call('createProject', { name }); const next = await refresh(); await activateProject(created.id, next); setNewProject(false); setSearch(''); }}/>}
  </div>;
}

createRoot(document.getElementById('root')!).render(<App/>);
