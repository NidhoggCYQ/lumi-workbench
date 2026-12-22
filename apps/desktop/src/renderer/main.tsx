import { SimulationReviewPanel } from './SimulationReviewPanel.js';
import { ProductionPlanCard, sampleRequest } from './ProductionPlanCard.js';
import type { ProductionPlan } from '../../../../packages/contracts/src/production-plan.js';
import { CanvasPanel, type CanvasHandle } from './CanvasPanel.js';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import '../../../../packages/ui/src/tokens.css';
import './workbench.css';
import './shell.css';
import {
  Icon,
  Status,
  ResultStorage,
  Empty,
  tabs,
  shortId,
  money,
  dateTime,
  type Tab,
  type Overview,
  type WorkspaceChat,
  type Material,
  type BatchDetail,
} from './ui.js';
import { ToolActivity } from './ToolActivity.js';
import { BatchCard } from './BatchCard.js';
import { TaskPanel } from './TaskPanel.js';
import { LibraryPanel } from './LibraryPanel.js';
import { SettingsPage, type AiSettingsView } from './SettingsPage.js';
import { VideoReviewPanel } from './VideoReviewPanel.js';
import { SoftwareUpdate } from './SoftwareUpdate.js';
import { BillingPage } from './BillingPage.js';
import { VideoQuoteCard, quickReplies, yuan, type VideoQuote } from './VideoQuoteCard.js';
import { VideoJobsPanel } from './VideoJobsPanel.js';
import { ChatContextMenu, ChatDeleteDialog, type ChatTarget } from './ChatActions.js';
import { DailyPanel } from './DailyPanel.js';
import { AnalysisPanel } from './AnalysisPanel.js';
import { WorkflowPanel } from './WorkflowPanel.js';
import { EpisodesPanel } from './EpisodesPanel.js';
import type { WorkflowTargetPage } from '../../../../packages/contracts/src/workflow-graph.js';
import './features.css';
import './studio.css';
import './angler.css';
import { FISHING_PROJECT_ID, type FishingStoryId } from '../../../../packages/contracts/src/project-library.js';

declare global {
  interface Window {
    lumi: { call: (method: string, params?: unknown) => Promise<any> };
  }
}
const initialOverview: Overview = { projects: [], chats: [], batches: [], counters: {}, fakeStats: {}, production: false };
function useMedia(query: string) {
  const [matches, setMatches] = useState(() => matchMedia(query).matches);
  useEffect(() => {
    const media = matchMedia(query);
    const update = () => setMatches(media.matches);
    media.addEventListener('change', update);
    update();
    return () => media.removeEventListener('change', update);
  }, [query]);
  return matches;
}
function ProjectDialog({ onClose, onCreate }: { onClose: () => void; onCreate: (name: string) => Promise<void> }) {
  const [name, setName] = useState(''),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    ref.current?.querySelector('input')?.focus();
    return () => previous?.focus();
  }, []);
  return (
    <div
      className="modal-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !busy) onClose();
      }}
    >
      <div
        className="project-dialog card"
        role="dialog"
        aria-modal="true"
        aria-labelledby="project-dialog-title"
        ref={ref}
        onKeyDown={(event) => {
          if (event.key === 'Escape' && !busy) onClose();
          if (event.key === 'Tab') {
            const nodes = [...ref.current!.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled)')];
            const first = nodes[0],
              last = nodes.at(-1);
            if (event.shiftKey && document.activeElement === first) {
              event.preventDefault();
              last?.focus();
            }
            if (!event.shiftKey && document.activeElement === last) {
              event.preventDefault();
              first?.focus();
            }
          }
        }}
      >
        <header className="row-between">
          <h2 id="project-dialog-title">新建项目</h2>
          <button className="icon-button" aria-label="关闭新建项目" onClick={onClose} disabled={busy}>
            <Icon name="close" />
          </button>
        </header>
        <p>项目内的对话和制作批次各自保存，不继承其他项目的费用批准。</p>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            if (!name.trim() || busy) return;
            setBusy(true);
            void onCreate(name.trim()).catch((e) => {
              setError(e.message);
              setBusy(false);
            });
          }}
        >
          <label className="form-label" htmlFor="project-name">
            项目名称
          </label>
          <input
            id="project-name"
            maxLength={80}
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="例如：咕嘎的短片计划"
            disabled={busy}
          />
          {error && (
            <p role="alert" className="field-error">
              {error}
            </p>
          )}
          <footer>
            <button type="button" onClick={onClose} disabled={busy}>
              取消
            </button>
            <button className="primary" disabled={!name.trim() || busy}>
              {busy ? '创建中…' : '创建项目'}
            </button>
          </footer>
        </form>
      </div>
    </div>
  );
}

function App() {
  const [overview, setOverview] = useState<Overview>(initialOverview);
  const [projectId, setProjectId] = useState('');
  const [chat, setChat] = useState<WorkspaceChat | null>(null);
  const [tab, setTab] = useState<Tab>('chat');
  type Page = 'workspace' | 'episodes' | 'workflow' | 'library' | 'billing' | 'settings' | 'daily' | 'analytics';
  const [page, setPage] = useState<Page>('episodes');
  const [studio, setStudio] = useState(true);
  const [fishingStart,setFishingStart]=useState<FishingStoryId|null>(null);
  const [libraryTarget, setLibraryTarget] = useState<string | null>(null);
  const [materialsTick, setMaterialsTick] = useState(0);
  // Any non-workspace page hides the chat composer, tabs and status panel.
  const settings = page !== 'workspace';
  const setSettings = (open: boolean) => setPage(open ? 'settings' : 'workspace');
  const [aiView, setAiView] = useState<AiSettingsView | null>(null);
  const [text, setText] = useState('');
  const [search, setSearch] = useState('');
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [error, setError] = useState('');
  const [connected, setConnected] = useState(false);
  const [loading, setLoading] = useState(true);
  const [newProject, setNewProject] = useState(false);
  const [chatMenu, setChatMenu] = useState<{ chat: ChatTarget; x: number; y: number } | null>(null);
  const [chatToDelete, setChatToDelete] = useState<ChatTarget | null>(null);
  const [confirmingPlan, setConfirmingPlan] = useState<string | null>(null);
  const [operationBusy, setOperationBusy] = useState(false);
  const [busyChats, setBusyChats] = useState<Set<string>>(new Set());
  const [draftState, setDraftState] = useState('');
  const [reviewBatch, setReviewBatch] = useState<string | null>(null);
  const [selectedTask, setSelectedTask] = useState<string | null>(null);
  const [detail, setDetail] = useState<BatchDetail | null>(null);
  const [ackLoss, setAckLoss] = useState(false);
  const [reviewExpanded, setReviewExpanded] = useState(false);
  const [materialState, setMaterials] = useState<{ projectId: string; items: Material[] } | null>(null);
  const materials = materialState?.projectId === projectId ? materialState.items : [];
  const [paths, setPaths] = useState<{ source: string; cache: string; profile: string; version: string } | null>(null);
  const [theme, setTheme] = useState(localStorage.getItem('theme') ?? 'system');
  const [glass, setGlass] = useState(localStorage.getItem('glass') !== 'off');
  const [highContrast, setHighContrast] = useState(localStorage.getItem('contrast') === 'high');
  const [fontScale, setFontScale] = useState(localStorage.getItem('font-scale') ?? '1');
  const [rightOpen, setRightOpen] = useState(localStorage.getItem('right-open') !== 'off');
  const [statusDrawer, setStatusDrawer] = useState(false);
  const [sideDrawer, setSideDrawer] = useState(false);
  const compact = useMedia('(max-width: 1219px)'),
    narrow = useMedia('(max-width: 899px)');
  const projectRef = useRef(''),
    chatRef = useRef<string | null>(null);
  const textRef = useRef('');
  const draftTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const draftPending = useRef<{ projectId: string; id: string; text: string } | null>(null);
  const booted = useRef(false);
  const messagesRef = useRef<HTMLDivElement>(null),
    nearBottom = useRef(true);
  const searchRef = useRef<HTMLInputElement>(null);
  const sendLocks = useRef(new Set<string>());
  const navigationVersion = useRef(0);
  const canvasRef = useRef<CanvasHandle>(null);
  const [canvasOpened, setCanvasOpened] = useState(false);

  const refresh = useCallback(async () => {
    const next = (await window.lumi.call('overview')) as Overview;
    setOverview(next);
    setConnected(true);
    return next;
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
    setText(value);
    textRef.current = value;
    if (!chatRef.current) {
      localStorage.setItem('unsent:' + projectRef.current, value);
      setDraftState(value ? '草稿暂存于本机' : '');
      return;
    }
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
    projectRef.current = pid;
    chatRef.current = id;
    setProjectId(pid);
    setTab('chat');
    if (!studio) setSettings(false);
    setSideDrawer(false);
    setError('');
    setSelectedTask(null);
    setDetail(null);
    localStorage.setItem('active-project', pid);
    if (id) localStorage.setItem('active-chat:' + pid, id);
    else localStorage.removeItem('active-chat:' + pid);
    setChat(null);
    setLoading(!!id);
    setReviewExpanded(false);
    nearBottom.current = true;
    if (!id) {
      const value = localStorage.getItem('unsent:' + pid) ?? '';
      setText(value);
      textRef.current = value;
      setDraftState(value ? '草稿暂存于本机' : '');
      return;
    }
    try {
      const next = (await window.lumi.call('getChat', { projectId: pid, id })) as WorkspaceChat;
      if (projectRef.current !== pid || chatRef.current !== id) return;
      const recovery = localStorage.getItem('unsaved-chat:' + id);
      const value = recovery ?? next.draft;
      setChat(next);
      setText(value);
      textRef.current = value;
      setDraftState(recovery !== null ? '草稿暂存于本机' : value ? '草稿已保存' : '会话已保存');
    } finally {
      if (chatRef.current === id) setLoading(false);
    }
  };
  const activateProject = async (pid: string, data = overview) => {
    const last = localStorage.getItem('active-chat:' + pid);
    await openChat(pid, data.chats.find((item) => item.projectId === pid && item.id === last)?.id ?? null);
  };
  useEffect(() => {
    if (projectId && studio) localStorage.setItem('studio-project', projectId);
  }, [projectId, studio]);
  const createChat = async () => {
    const pid = projectRef.current;
    if (!pid) return;
    await flushDraft();
    const next = (await window.lumi.call('newChat', { projectId: pid })) as WorkspaceChat;
    await refresh();
    await openChat(pid, next.id);
  };
  const deleteChat = async (target: ChatTarget) => {
    if (chatRef.current === target.id) await canvasRef.current?.flush();
    if (draftPending.current?.id === target.id) await flushDraft();
    await window.lumi.call('deleteChat', { projectId: target.projectId, id: target.id });
    localStorage.removeItem('unsaved-chat:' + target.id);
    const key = 'active-chat:' + target.projectId;
    if (localStorage.getItem(key) === target.id) localStorage.removeItem(key);
    setOverview((current) => ({ ...current, chats: current.chats.filter((item) => item.id !== target.id) }));
    if (chatRef.current === target.id) {
      const next = overview.chats.find((item) => item.projectId === target.projectId && item.id !== target.id);
      void perform(() => openChat(target.projectId, next?.id ?? null));
    }
  };
  const perform = async (action: () => Promise<unknown>) => {
    setError('');
    try {
      return await action();
    } catch (e) {
      report(e);
      return undefined;
    }
  };
  const boot = async () => {
    const next = await refresh();
    const preferred = localStorage.getItem('studio-project') ?? FISHING_PROJECT_ID;
    const pid = next.projects.find((p) => p.id === preferred)?.id ?? next.projects[0]?.id;
    if (pid) {
      await activateProject(pid, next);
      setPage('episodes');
    }
    setAiView(await window.lumi.call('aiSettings'));
    setLoading(false);
    booted.current = true;
  };
  useEffect(() => {
    if (!projectId) return;
    let active = true;
    void window.lumi
      .call('materials', { projectId })
      .then((items: Material[]) => {
        if (active) setMaterials({ projectId, items });
      })
      .catch((error) => {
        if (active) report(error);
      });
    return () => {
      active = false;
    };
  }, [projectId, materialsTick]);
  useEffect(() => {
    void window.lumi.call('paths').then(setPaths).catch(report);
    void boot().catch((e) => {
      report(e);
      setConnected(false);
      setLoading(false);
    });
    let inFlight = false;
    const timer = setInterval(() => {
      if (!booted.current || inFlight) return;
      inFlight = true;
      const pid = projectRef.current,
        id = chatRef.current;
      void refresh()
        .then(async () => {
          if (!id) return;
          const next = await window.lumi.call('getChat', { projectId: pid, id });
          if (projectRef.current === pid && chatRef.current === id) setChat(next);
        })
        .catch(() => setConnected(false))
        .finally(() => {
          inFlight = false;
        });
    }, 2000);
    return () => {
      clearInterval(timer);
      if (draftTimer.current) clearTimeout(draftTimer.current);
    };
  }, []);
  useEffect(() => {
    const media = matchMedia('(prefers-color-scheme: dark)');
    const apply = () => document.documentElement.classList.toggle('dark', theme === 'dark' || (theme === 'system' && media.matches));
    apply();
    media.addEventListener('change', apply);
    localStorage.setItem('theme', theme);
    return () => media.removeEventListener('change', apply);
  }, [theme]);
  useEffect(() => {
    document.documentElement.classList.toggle('solid', !glass);
    document.documentElement.classList.toggle('high-contrast', highContrast);
    document.documentElement.style.setProperty('--font-scale', fontScale);
    localStorage.setItem('glass', glass ? 'on' : 'off');
    localStorage.setItem('contrast', highContrast ? 'high' : 'normal');
    localStorage.setItem('font-scale', fontScale);
  }, [glass, highContrast, fontScale]);
  useEffect(() => {
    localStorage.setItem('right-open', rightOpen ? 'on' : 'off');
  }, [rightOpen]);
  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        if (studio) {
          document.querySelector<HTMLSelectElement>('.studio-project')?.focus();
          return;
        }
        if (narrow) setSideDrawer(true);
        setTimeout(() => searchRef.current?.focus(), 0);
      }
      if (event.key === 'Escape') {
        setSideDrawer(false);
        setStatusDrawer(false);
      }
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [narrow, studio]);
  useEffect(() => {
    const drawer =
      sideDrawer && narrow
        ? document.querySelector<HTMLElement>('.sidebar')
        : statusDrawer && compact
          ? document.querySelector<HTMLElement>('.project-state')
          : null;
    if (!drawer) return;
    const previous = document.activeElement as HTMLElement | null;
    const nodes = () =>
      [...drawer.querySelectorAll<HTMLElement>('button:not(:disabled),input,select,[tabindex="0"]')].filter(
        (el) => el.offsetParent !== null,
      );
    nodes()[0]?.focus();
    const trap = (event: KeyboardEvent) => {
      if (event.key !== 'Tab') return;
      const items = nodes(),
        first = items[0],
        last = items.at(-1);
      if (event.shiftKey && (document.activeElement === first || !drawer.contains(document.activeElement))) {
        event.preventDefault();
        last?.focus();
      }
      if (!event.shiftKey && (document.activeElement === last || !drawer.contains(document.activeElement))) {
        event.preventDefault();
        first?.focus();
      }
    };
    window.addEventListener('keydown', trap);
    return () => {
      window.removeEventListener('keydown', trap);
      previous?.focus();
    };
  }, [sideDrawer, statusDrawer, narrow, compact]);
  useEffect(() => {
    if (nearBottom.current && messagesRef.current) messagesRef.current.scrollTop = messagesRef.current.scrollHeight;
  }, [chat?.messages.at(-1)?.id, chat?.messages.at(-1)?.text, chat?.messages.at(-1)?.pending, tab]);

  const project = overview.projects.find((item) => item.id === projectId);
  const rows = overview.batches.filter((item) => item.projectId === projectId);
  const detailTarget = tab === 'chat' ? chat?.boundBatchId : selectedTask;
  useEffect(() => {
    let current = true;
    setDetail(null);
    if (detailTarget && !detailTarget.startsWith('synthetic-')) {
      void window.lumi
        .call('inspectBatch', { projectId, batchId: detailTarget })
        .then((value) => {
          if (current) setDetail(value);
        })
        .catch((e) => {
          if (current) report(e);
        });
    }
    return () => {
      current = false;
    };
  }, [detailTarget, projectId, overview.service?.cursor]);

  const send = async () => {
    const pid = projectRef.current,
      prompt = textRef.current.trim();
    const initialKey = chatRef.current ?? 'new:' + pid;
    if (!pid || !prompt || !connected || sendLocks.current.has(initialKey)) return;
    sendLocks.current.add(initialKey);
    let target = chat;
    try {
      await flushDraft();
      if (!target) {
        target = (await window.lumi.call('newChat', { projectId: pid })) as WorkspaceChat;
        if (projectRef.current === pid && !chatRef.current) {
          chatRef.current = target.id;
          localStorage.setItem('active-chat:' + pid, target.id);
          setChat(target);
        }
      }
      sendLocks.current.add(target.id);
      setBusyChats(new Set(sendLocks.current));
      const id = target.id;
      if (chatRef.current === id) {
        setChat({
          ...target,
          messages: [
            ...target.messages,
            { id: 'local-user', role: 'user', text: prompt, pending: false, createdAt: Date.now() },
            { id: 'local-assistant', role: 'assistant', text: '', pending: true, createdAt: Date.now() },
          ],
        });
        setText('');
        textRef.current = '';
        setDraftState('本次回复进行中');
        setReviewExpanded(false);
        nearBottom.current = true;
      }
      localStorage.removeItem('unsent:' + pid);
      localStorage.removeItem('unsaved-chat:' + id);
      const result = await window.lumi.call('chat', { projectId: pid, id, text: prompt });
      if (projectRef.current === pid && chatRef.current === id) {
        setChat(result);
        setDraftState('会话已保存');
      }
      await refresh();
    } catch (e) {
      report(e);
      if (target) {
        const id = target.id;
        try {
          const saved = (await window.lumi.call('getChat', { projectId: pid, id })) as WorkspaceChat;
          if (projectRef.current === pid && chatRef.current === id) setChat(saved);
          const submitted = saved.messages[target.messages.length];
          if (submitted?.role !== 'user' || submitted.text !== prompt) {
            localStorage.setItem('unsaved-chat:' + id, prompt);
            if (chatRef.current === id) updateText(prompt);
          }
        } catch {
          localStorage.setItem('unsaved-chat:' + id, prompt);
        }
      }
    } finally {
      sendLocks.current.delete(initialKey);
      if (target) sendLocks.current.delete(target.id);
      setBusyChats(new Set(sendLocks.current));
    }
  };
  const chatBusy = busyChats.has(chat?.id ?? 'new:' + projectId) || !!chat?.messages.some((message) => message.pending);
  const bind = (batchId: string) =>
    perform(async () => {
      if (!chat) return;
      try {
        const next = await window.lumi.call('bindBatch', {
          projectId,
          id: chat.id,
          batchId: batchId || null,
          expectedRevision: chat.bindingRevision,
        });
        if (chatRef.current === next.id) setChat(next);
        await refresh();
      } catch (e) {
        const current = await window.lumi.call('getChat', { projectId, id: chat.id });
        if (chatRef.current === current.id) setChat(current);
        throw e;
      }
    });
  const confirmPlan = (plan: ProductionPlan) =>
    perform(async () => {
      if (!chat || confirmingPlan) return;
      const { id, projectId: pid, bindingRevision } = chat;
      setConfirmingPlan(plan.id);
      try {
        const result = await window.lumi.call('confirmProductionPlan', {
          projectId: pid,
          id,
          planId: plan.id,
          planHash: plan.planHash,
          expectedBindingRevision: bindingRevision,
        });
        if (projectRef.current === pid && chatRef.current === id) {
          setChat(result.chat);
          if (result.chat.boundBatchId === result.batchId) setReviewExpanded(true);
        }
        await refresh();
      } finally {
        setConfirmingPlan(null);
      }
    });
  const openResult = (batchId: string) => {
    setReviewBatch(batchId);
    setTab('review');
    setError('');
  };
  const createDraft = () =>
    perform(async () => {
      if (operationBusy) return;
      setOperationBusy(true);
      try {
        const result = await window.lumi.call('demoDraft', { projectId, sourceEventId: crypto.randomUUID() });
        await refresh();
        setSelectedTask(result.batchId);
        setTab('tasks');
      } finally {
        setOperationBusy(false);
      }
    });
  const batchOperation = (method: string) =>
    perform(async () => {
      if (!detail || operationBusy) return;
      const target = detail.batch.id,
        pid = projectId;
      setOperationBusy(true);
      try {
        const result = await window.lumi.call(method, {
          projectId,
          batchId: detail.batch.id,
          ...(method === 'approveDemo' ? { ackLoss } : {}),
        });
        if (result?.message) setError(result.message);
        await refresh();
        if (method === 'receiveSimulationResult' && projectRef.current === pid) openResult(target);
      } finally {
        setOperationBusy(false);
      }
    });
  const setWorkspaceTab = (value: Tab) => {
    if (value === 'chat') setStudio(false);
    if (value === 'canvas') setCanvasOpened(true);
    setSideDrawer(false);
    void flushDraft();
    setTab(value);
    setSettings(false);
    setError('');
  };
  const filteredProjects = overview.projects.filter(
    (p) => !search || p.name.includes(search) || overview.chats.some((c) => c.projectId === p.id && c.title.includes(search)),
  );
  const panelShown = !studio && (compact ? statusDrawer : rightOpen);
  const linked = !!chat?.boundBatchId;

  const activeAi = aiView?.settings.activeProvider
    ? (aiView.presets.find((item) => item.id === aiView.settings.activeProvider) ?? null)
    : null;
  const modelLabel = activeAi ? activeAi.label + ' · ' + (aiView!.settings.providers[activeAi.id]?.model ?? '') : '离线演示模型';
  const latestPlan = (chat?.productionPlans ?? []).at(-1);
  const videoQuotes = ((chat as any)?.videoQuotes ?? []) as VideoQuote[];
  const messageIds = new Set(chat?.messages.map((message) => message.id));
  const unlinkedQuotes = videoQuotes.filter((quote) => !messageIds.has(quote.assistantId));
  const latestQuote = videoQuotes.at(-1);
  const replies = quickReplies(videoQuotes.filter((quote) => !quote.assistantId.startsWith('mcp-')));
  const quoteJobs = latestQuote?.jobs ?? [];
  const genState = detail?.attempt?.state;
  const steps: { label: string; note: string; state: 'done' | 'cur' | 'todo' | 'unknown' }[] = latestQuote
    ? [
        { label: '剧情与提示词', note: latestQuote.items.length + ' 条提示词已写好', state: 'done' },
        { label: '报价', note: yuan(latestQuote.totalFen) + ' · 按官方价目表', state: 'done' },
        {
          label: '费用确认',
          note: latestQuote.confirmations.length
            ? '已在对话中确认 ' + latestQuote.confirmations.map((c) => yuan(c.amountFen)).join('、')
            : '在对话里回复确认',
          state: latestQuote.confirmations.length ? (quoteJobs.length < latestQuote.items.length ? 'cur' : 'done') : 'cur',
        },
        {
          label: '生成',
          note: quoteJobs.some((j) => j.state === 'UNKNOWN')
            ? '有结果不明的任务 · 可能已扣费，只查原任务'
            : quoteJobs.length
              ? quoteJobs.filter((j) => ['SUCCEEDED', 'SAVED'].includes(j.state)).length + ' / ' + quoteJobs.length + ' 条完成'
              : '—',
          state: quoteJobs.some((j) => j.state === 'UNKNOWN')
            ? 'unknown'
            : quoteJobs.length &&
                quoteJobs.every((j) => ['SUCCEEDED', 'SAVED', 'FAILED', 'REJECTED', 'CANCELLED', 'EXPIRED'].includes(j.state))
              ? 'done'
              : quoteJobs.length
                ? 'cur'
                : 'todo',
        },
        {
          label: '收片与存盘',
          note: quoteJobs.filter((j) => j.state === 'SAVED').length + ' 条已存盘',
          state:
            quoteJobs.length && quoteJobs.every((j) => j.state === 'SAVED')
              ? 'done'
              : quoteJobs.some((j) => j.state === 'SAVED')
                ? 'cur'
                : 'todo',
        },
      ]
    : [
        {
          label: '剧情与提示词',
          note: detail?.plan ? '方案已确认' : latestPlan ? '方案待确认' : '在对话里描述需求',
          state: detail?.plan ? 'done' : latestPlan ? 'cur' : 'todo',
        },
        {
          label: '报价',
          note: detail?.quote ? money(detail.quote.amount) + (detail.quote.exactness === 'exact' ? '' : ' · 预估') : '确认方案后生成',
          state: detail?.quote ? 'done' : 'todo',
        },
        {
          label: '费用确认',
          note: detail?.approval ? '已确认' : detail?.quote ? '在对话里回复确认' : '—',
          state: detail?.approval ? 'done' : detail?.quote ? 'cur' : 'todo',
        },
        {
          label: '生成',
          note: genState === 'UNKNOWN' ? '结果不明 · 可能已扣费，只查原任务' : genState ? genState : '—',
          state: genState === 'UNKNOWN' ? 'unknown' : genState === 'SUCCEEDED' ? 'done' : genState ? 'cur' : 'todo',
        },
        { label: '收片与检查', note: detail?.result?.metadata ? '已收片并校验' : '—', state: detail?.result?.metadata ? 'done' : 'todo' },
      ];
  const openPage = (next: Page) => {
    if (next === 'episodes') setStudio(true);
    void flushDraft();
    setPage(next);
    setSideDrawer(false);
    setError('');
  };

  return (
    <div
      className={
        'workbench shell-v1 ' +
        (studio ? 'creator-studio ' : '') +
        (studio && projectId===FISHING_PROJECT_ID?'angler-studio ':'') +
        (panelShown && !compact && !settings ? 'with-status ' : '') +
        (sideDrawer ? 'sidebar-open ' : '')
      }
    >
      {narrow && sideDrawer && <button className="drawer-overlay" aria-label="关闭项目侧栏遮罩" onClick={() => setSideDrawer(false)} />}
      <aside className="sidebar" aria-label={studio ? '制作导航' : '项目与会话'}>
        <div className="brand">
          <img className="brand-mark" src="branding/lumi-app.png" alt="" width={34} height={34} />
          <strong>噜咪工作台</strong>
          {paths?.version && <span className="version">{paths.version}</span>}
          {narrow && (
            <button className="icon-button" aria-label="关闭项目侧栏" onClick={() => setSideDrawer(false)}>
              <Icon name="close" />
            </button>
          )}
        </div>
        {!studio && (
          <>
            <button
              className="new-chat-button"
              onClick={() =>
                void perform(async () => {
                  setPage('workspace');
                  await createChat();
                })
              }
              disabled={!connected || !projectId}
            >
              <Icon name="plus" size={16} />
              新建会话
            </button>
            <label className="search-field">
              <Icon name="search" size={15} />
              <input
                ref={searchRef}
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="搜索项目 / 会话"
                aria-label="搜索项目或会话"
              />
              <kbd>Ctrl K</kbd>
            </label>
            <div className="sidebar-section-label">
              <span>项目 · {overview.projects.length}</span>
              <button
                className="icon-button small"
                aria-label="新建项目"
                title="新建项目"
                onClick={() => setNewProject(true)}
                disabled={!connected}
              >
                <Icon name="plus" size={14} />
              </button>
            </div>
            <nav className="project-tree" aria-label="项目列表">
              {filteredProjects.map((p) => (
                <section key={p.id} className={'project-group ' + (projectId === p.id ? 'current' : '')}>
                  <div className="project-row">
                    <button
                      className="tree-toggle"
                      aria-label={(collapsed.has(p.id) ? '展开' : '折叠') + p.name}
                      aria-expanded={!collapsed.has(p.id)}
                      onClick={() =>
                        setCollapsed((previous) => {
                          const next = new Set(previous);
                          next.has(p.id) ? next.delete(p.id) : next.add(p.id);
                          return next;
                        })
                      }
                    >
                      <Icon name={collapsed.has(p.id) ? 'chevron' : 'down'} size={12} />
                    </button>
                    <button
                      className="project-name"
                      aria-current={projectId === p.id ? 'true' : undefined}
                      onClick={() =>
                        void perform(async () => {
                          await activateProject(p.id);
                          setPage(
                            page === 'episodes' || page === 'workflow' || page === 'library' || page === 'daily' || page === 'analytics'
                              ? page
                              : 'workspace',
                          );
                        })
                      }
                    >
                      <Icon name="folder" size={15} />
                      <span>{p.name}</span>
                    </button>
                    <span className="project-count">{overview.chats.filter((c) => c.projectId === p.id).length}</span>
                  </div>
                  {(!collapsed.has(p.id) || search) && (
                    <div className="project-chats">
                      {overview.chats
                        .filter((c) => c.projectId === p.id && (!search || p.name.includes(search) || c.title.includes(search)))
                        .map((c) => (
                          <button
                            key={c.id}
                            className={'chat-link ' + (chat?.id === c.id && !settings ? 'active' : '')}
                            title={`${c.title} · ${dateTime(c.updatedAt)}`}
                            aria-current={chat?.id === c.id ? 'page' : undefined}
                            aria-haspopup="menu"
                            onContextMenu={(event) => {
                              event.preventDefault();
                              const bounds = event.currentTarget.getBoundingClientRect();
                              event.currentTarget.focus();
                              setChatMenu({
                                chat: c,
                                x: Math.max(8, Math.min(event.clientX || bounds.left, innerWidth - 168)),
                                y: Math.max(8, Math.min(event.clientY || bounds.bottom, innerHeight - 56)),
                              });
                            }}
                            onClick={() =>
                              void perform(async () => {
                                setPage('workspace');
                                await openChat(p.id, c.id);
                              })
                            }
                          >
                            {c.boundBatchId ? <i className="dot brand" title="已关联原批次" /> : <i className="dot hollow" />}
                            <span className="chat-link-body">
                              <span className="chat-link-title">{c.title}</span>
                              <time className="chat-link-time" aria-hidden="true">
                                {dateTime(c.updatedAt)}
                              </time>
                            </span>
                          </button>
                        ))}
                      <button
                        className="chat-link new-chat"
                        aria-label={'在「' + p.name + '」新建会话'}
                        onClick={() =>
                          void perform(async () => {
                            setPage('workspace');
                            if (projectId !== p.id) await activateProject(p.id);
                            await createChat();
                          })
                        }
                        disabled={!connected}
                      >
                        <Icon name="plus" size={13} />
                        新建会话
                      </button>
                    </div>
                  )}
                </section>
              ))}
              {search && !filteredProjects.length && <p className="sidebar-empty">没有匹配的项目或会话。</p>}
            </nav>
          </>
        )}
        <div className="sidebar-footer">
          {studio && <div className="studio-label">创作</div>}
          <button
            className={'nav-item ' + (page === 'episodes' ? 'active' : '')}
            aria-current={page === 'episodes' ? 'page' : undefined}
            onClick={() => openPage('episodes')}
            disabled={!projectId}
          >
            <Icon name="film" size={16} />
            分集制作
          </button>
          <button
            className={'nav-item ' + (page === 'library' ? 'active' : '')}
            aria-current={page === 'library' ? 'page' : undefined}
            onClick={() => openPage('library')}
          >
            <Icon name="library" size={16} />
            剧情与资料
          </button>
          <button
            className={'nav-item ' + (page === 'workflow' ? 'active' : '')}
            aria-current={page === 'workflow' ? 'page' : undefined}
            onClick={() => openPage('workflow')}
            disabled={!projectId}
          >
            <Icon name="workflow" size={16} />
            工作流
          </button>
          {studio && (
            <>
              <button
                className={'nav-item ' + (page === 'workspace' && tab === 'canvas' ? 'active' : '')}
                onClick={() => setWorkspaceTab('canvas')}
                disabled={!projectId}
              >
                <Icon name="canvas" size={16} />
                画布
              </button>
              <div className="studio-label">交付与复盘</div>
              <button
                className={'nav-item ' + (page === 'workspace' && tab === 'tasks' ? 'active' : '')}
                onClick={() => setWorkspaceTab('tasks')}
                disabled={!projectId}
              >
                <Icon name="tasks" size={16} />
                任务队列
              </button>
              <button
                className={'nav-item ' + (page === 'workspace' && tab === 'review' ? 'active' : '')}
                onClick={() => setWorkspaceTab('review')}
                disabled={!projectId}
              >
                <Icon name="review" size={16} />
                作品与审核
              </button>
            </>
          )}
          <button
            className={'nav-item ' + (page === 'daily' ? 'active' : '')}
            aria-current={page === 'daily' ? 'page' : undefined}
            onClick={() => openPage('daily')}
            disabled={!projectId}
          >
            <Icon name="tasks" size={16} />
            每日批次
          </button>
          <button
            className={'nav-item ' + (page === 'analytics' ? 'active' : '')}
            aria-current={page === 'analytics' ? 'page' : undefined}
            onClick={() => openPage('analytics')}
            disabled={!projectId}
          >
            <Icon name="chart" size={16} />
            数据分析
          </button>
          <button
            className={'nav-item ' + (page === 'billing' ? 'active' : '')}
            aria-current={page === 'billing' ? 'page' : undefined}
            onClick={() => openPage('billing')}
          >
            <Icon name="wallet" size={16} />
            计费
          </button>
          <button
            className={'nav-item settings-button ' + (page === 'settings' ? 'active' : '')}
            aria-current={page === 'settings' ? 'page' : undefined}
            onClick={() => openPage('settings')}
          >
            <Icon name="settings" size={16} />
            设置
          </button>
          {studio && (
            <button className="nav-item studio-history" onClick={() => setWorkspaceTab('chat')} title="保留历史对话和旧版报价确认方式">
              <Icon name="clock" size={16} />
              会话与旧版
            </button>
          )}
          <div className="dispatcher-card statusbar" role="status">
            <div className="svc-row">
              <i className={'dot ' + (connected ? 'ok' : 'error')} />
              {connected ? '业务服务已连接' : '等待连接'}
            </div>
            <div className="svc-row muted">
              生成中 {overview.counters.cloudActive ?? 0} · 待核对 {overview.counters.unknownReservations ?? 0}
              {studio ? '' : ' · '}
              {!studio && (overview.counters.dispatcher === 'RUNNING' ? '派发中' : '派发器已停止')}
            </div>
            <div className="svc-row muted">关闭窗口退出 · 下次打开继续跟进</div>
          </div>
        </div>
      </aside>

      <main className="workspace">
        {studio && (
          <header className="studio-header">
            {narrow && (
              <button className="icon-button" aria-label="打开制作导航" onClick={() => setSideDrawer(true)}>
                <Icon name="panel" />
              </button>
            )}
            <select
              aria-label="当前制作项目"
              className="studio-project"
              disabled={!connected || !projectId}
              value={projectId}
              onChange={(event) => {
                const pid = event.currentTarget.value;
                const current = page;
                void perform(async () => {
                  setLibraryTarget(null);
                  await activateProject(pid);
                  if (projectRef.current === pid) setPage(current === 'workspace' ? 'episodes' : current);
                });
              }}
            >
              {overview.projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
            <span className="studio-divider">/</span>
            <strong>
              {page === 'workspace'
                ? tabs.find((t) => t.id === tab)?.label
                : {
                    episodes: '分集制作',
                    library: '剧情与资料',
                    workflow: '工作流',
                    billing: '计费',
                    daily: '每日批次',
                    analytics: '数据分析',
                    settings: '设置',
                  }[page]}
            </strong>
            <button
              className="icon-button"
              aria-label="切换明暗主题"
              onClick={() => setTheme(document.documentElement.classList.contains('dark') ? 'light' : 'dark')}
            >
              ◐
            </button>
          </header>
        )}
        {!settings && !studio && (
          <header className="workspace-header">
            {narrow && (
              <button className="icon-button" aria-label="打开项目侧栏" onClick={() => setSideDrawer(true)}>
                <Icon name="folder" />
              </button>
            )}
            <div className="breadcrumb">
              <span>{project?.name ?? '读取项目…'}</span>
              <span className="sep">/</span>
              <b>{chat?.title ?? '新会话'}</b>
            </div>
            <nav className="workspace-tabs" role="tablist" aria-label="工作区">
              {tabs.map((item, index) => (
                <button
                  key={item.id}
                  id={item.id + '-tab'}
                  role="tab"
                  aria-selected={tab === item.id}
                  aria-controls={item.id + '-panel'}
                  tabIndex={tab === item.id ? 0 : -1}
                  onClick={() => setWorkspaceTab(item.id)}
                  onKeyDown={(event) => {
                    let next: number | undefined;
                    if (event.key === 'ArrowRight') next = (index + 1) % tabs.length;
                    if (event.key === 'ArrowLeft') next = (index + tabs.length - 1) % tabs.length;
                    if (event.key === 'Home') next = 0;
                    if (event.key === 'End') next = tabs.length - 1;
                    if (next !== undefined) {
                      event.preventDefault();
                      const target = tabs[next]!;
                      setWorkspaceTab(target.id);
                      document.getElementById(target.id + '-tab')?.focus();
                    }
                  }}
                >
                  <Icon name={item.icon} size={15} />
                  {item.label}
                  {item.id === 'tasks' && rows.length > 0 && <span className="tab-count">{rows.length}</span>}
                </button>
              ))}
            </nav>
            <div className="header-actions">
              <button
                className="icon-button"
                aria-label="切换明暗主题"
                title="切换明暗主题"
                onClick={() => setTheme(document.documentElement.classList.contains('dark') ? 'light' : 'dark')}
              >
                <span aria-hidden="true">◐</span>
              </button>
              <button
                className={'icon-button bordered ' + (panelShown ? 'active' : '')}
                aria-label="切换项目状态栏"
                aria-pressed={panelShown}
                onClick={() => (compact ? setStatusDrawer((value) => !value) : setRightOpen((value) => !value))}
              >
                <Icon name="panel" size={16} />
              </button>
            </div>
          </header>
        )}
        {!connected && !loading && (
          <div className="connection-notice" role="status">
            <Icon name="info" />
            <span>暂时无法连接业务服务，保留上次显示。新的提交已停用。</span>
            <button onClick={() => void perform(boot)}>重新连接</button>
          </div>
        )}
        {error && (
          <div role="alert" className="error-banner">
            <span>
              <strong>操作未完成</strong>
              <code>{error}</code>
            </span>
            <button className="icon-button" aria-label="关闭错误提示" onClick={() => setError('')}>
              <Icon name="close" size={15} />
            </button>
          </div>
        )}
        {canvasOpened && project && (
          <CanvasPanel
            key={project.id}
            ref={canvasRef}
            projectId={project.id}
            chatId={chat?.id ?? null}
            visible={!settings && tab === 'canvas'}
            onQuote={() => setWorkspaceTab('chat')}
          />
        )}

        {page !== 'settings' && <SoftwareUpdate />}
        {page === 'settings' && (
          <section className="workspace-content page-content settings-content">
            <SettingsPage
              theme={theme}
              onTheme={setTheme}
              glass={glass}
              onGlass={setGlass}
              highContrast={highContrast}
              onHighContrast={setHighContrast}
              fontScale={fontScale}
              onFontScale={setFontScale}
              paths={paths}
              aiView={aiView}
              onAiView={setAiView}
              onBack={() => setPage(studio ? 'episodes' : 'workspace')}
            />
          </section>
        )}
        {page === 'episodes' && projectId && (
          <section className="workspace-content page-content episodes-content">
            <EpisodesPanel
              key={'episodes-' + projectId}
              initialStory={projectId===FISHING_PROJECT_ID?fishingStart:null}
              clearInitialStory={()=>setFishingStart(null)}
              onRead={(id) => {
                setLibraryTarget(id);
                openPage('library');
              }}
              projectId={projectId}
              projects={overview.projects}
              onProject={(id) => {
                if (id !== projectId)
                  void perform(async () => {
                    await activateProject(id);
                    setPage('episodes');
                  });
              }}
            />
          </section>
        )}
        {page === 'workflow' && (
          <section className="workspace-content page-content workflow-content">
            <WorkflowPanel
              key={projectId}
              projectId={projectId}
              projects={overview.projects}
              materials={materials}
              onProject={(id) => {
                if (id !== projectId)
                  void perform(async () => {
                    await activateProject(id);
                    setPage('workflow');
                  });
              }}
              onNavigate={(target: WorkflowTargetPage) => {
                if (!target) return;
                if (target === 'chat' || target === 'canvas' || target === 'tasks' || target === 'review') {
                  setWorkspaceTab(target);
                } else {
                  openPage(target);
                }
              }}
              onOpenMaterial={(materialId) => {
                setLibraryTarget(materialId);
                openPage('library');
              }}
            />
          </section>
        )}
        {page === 'library' && (
          <section className="workspace-content page-content">
            <LibraryPanel
              key={projectId}
              materials={materials}
              projectId={projectId}
              projects={overview.projects}
              initialMaterialId={libraryTarget}
              onStartStory={(id)=>{setFishingStart(id);openPage('episodes')}}
              onClearInitial={() => setLibraryTarget(null)}
              onChanged={() => setMaterialsTick((v) => v + 1)}
              onProject={(id) => {
                if (id !== projectId)
                  void perform(async () => {
                    await activateProject(id);
                    setPage('library');
                  });
              }}
            />
          </section>
        )}
        {page === 'billing' && (
          <section className="workspace-content page-content">
            <BillingPage simulatedBatches={overview.batches.length} />
          </section>
        )}
        {page === 'daily' && (
          <section className="workspace-content page-content">
            <DailyPanel key={projectId} projectId={projectId} projectName={project?.name ?? ''} onSettings={() => openPage('settings')} />
          </section>
        )}
        {page === 'analytics' && (
          <section className="workspace-content page-content">
            <AnalysisPanel key={projectId} projectId={projectId} projectName={project?.name ?? ''} />
          </section>
        )}

        {page === 'workspace' && (!studio || tab !== 'chat') && (
          <section
            id={tab + '-panel'}
            hidden={tab === 'canvas'}
            className={'workspace-content ' + (tab === 'chat' ? 'chat-panel' : '')}
            role="tabpanel"
            aria-labelledby={tab + '-tab'}
          >
            {tab === 'chat' && (
              <div
                className="chat-scroll"
                ref={messagesRef}
                onScroll={() => {
                  const el = messagesRef.current;
                  if (el) nearBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 64;
                }}
              >
                {loading ? (
                  <div className="loading-panel" role="status">
                    正在读取原会话…
                  </div>
                ) : !chat || (!chat.messages.length && !unlinkedQuotes.length) ? (
                  <div className="welcome">
                    <h2>这次，想做什么作品？</h2>
                    <p>说说你想做的剧情。剧情、提示词、报价、生成和收片，都在这个项目里完成。</p>
                    <div className="welcome-actions">
                      <button
                        onClick={() =>
                          updateText(
                            projectId === FISHING_PROJECT_ID
                              ? '请先读取钓鱼项目的工作流与剧情模板。围绕鱼线突然绷紧，给我三条不同的钓鱼剧情选题。先不要建集、报价或生成。'
                              : sampleRequest,
                          )
                        }
                      >
                        <Icon name="chat" />
                        {projectId === FISHING_PROJECT_ID ? '试拟三条钓鱼选题' : '试做一份制作方案'}
                        <Icon name="chevron" size={14} />
                      </button>
                      <button onClick={() => setPage('library')}>
                        <Icon name="library" />
                        {projectId === FISHING_PROJECT_ID ? '查看三类钓鱼剧情' : '查看五套剧情'}
                        <Icon name="chevron" size={14} />
                      </button>
                      <button onClick={() => setWorkspaceTab('tasks')}>
                        <Icon name="tasks" />
                        跟进已有任务
                        <Icon name="chevron" size={14} />
                      </button>
                    </div>
                    <div className="welcome-note">
                      <Icon name="info" size={15} />
                      {projectId === FISHING_PROJECT_ID
                        ? '选题和分镜可在分集制作中管理，视频须另行核对报价。'
                        : activeAi
                          ? '当前对话模型：' + modelLabel + '。视频生成通道开发中，现在只会本机模拟。'
                          : '当前是离线演示模型。到“设置 · 模型与 Key”填写 Key 后即可使用真实对话模型。'}
                    </div>
                  </div>
                ) : (
                  <div className="conversation">
                    {chat.messages.map((message) => (
                      <article key={message.id} className={'message ' + message.role}>
                        {message.role === 'assistant' && (
                          <div className="message-avatar" aria-hidden="true">
                            噜
                          </div>
                        )}
                        <div className="message-content">
                          {message.role === 'assistant' && (
                            <header>
                              <strong>噜咪</strong>
                              <span>{modelLabel}</span>
                            </header>
                          )}
                          <div className="message-text">
                            {message.pending ? (
                              <span className="reply-pending" role="status">
                                <i />
                                <i />
                                <i />
                                <span>正在回复…</span>
                              </span>
                            ) : (
                              message.text
                            )}
                          </div>
                          {(chat.productionPlans ?? [])
                            .filter((plan) => plan.assistantId === message.id)
                            .map((plan) => (
                              <ProductionPlanCard
                                key={plan.id}
                                plan={plan}
                                busy={confirmingPlan !== null || chatBusy}
                                onConfirm={() => void confirmPlan(plan)}
                                onViewBatch={() => {
                                  setSelectedTask(plan.batchId);
                                  setWorkspaceTab('tasks');
                                }}
                              />
                            ))}
                          {videoQuotes
                            .filter((quote) => quote.assistantId === message.id)
                            .map((quote) => (
                              <VideoQuoteCard key={quote.id} quote={quote} />
                            ))}
                          {message.role === 'assistant' && (
                            <ToolActivity traces={(chat.toolTraces ?? []).filter((trace) => trace.assistantId === message.id)} />
                          )}
                          {message.role === 'assistant' && !message.pending && (
                            <details className="message-details">
                              <summary>
                                <Icon name="check" size={12} />
                                已保存 · 详情
                              </summary>
                              <dl>
                                <dt>本条消息</dt>
                                <dd className="mono">{message.id}</dd>
                                <dt>会话</dt>
                                <dd className="mono">{chat.sessionId}</dd>
                                <dt>模型</dt>
                                <dd>{modelLabel}</dd>
                              </dl>
                            </details>
                          )}
                        </div>
                      </article>
                    ))}
                    {unlinkedQuotes.map((quote) => (
                      <VideoQuoteCard key={quote.id} quote={quote} />
                    ))}
                  </div>
                )}
                {detail && (
                  <div className="chat-review">
                    <button
                      className="bound-review-toggle"
                      aria-expanded={reviewExpanded}
                      aria-controls="chat-review-package"
                      onClick={() => setReviewExpanded((value) => !value)}
                    >
                      <Icon name="review" size={16} />
                      <span>已关联原批次 · {shortId(detail.batch.id)}</span>
                      <span className="muted">{reviewExpanded ? '收起审阅包' : '查看完整审阅包'}</span>
                      <Icon name={reviewExpanded ? 'down' : 'chevron'} size={14} />
                    </button>
                    {reviewExpanded && (
                      <div id="chat-review-package">
                        <BatchCard
                          detail={detail}
                          ackLoss={ackLoss}
                          setAckLoss={setAckLoss}
                          onApprove={() => void batchOperation('approveDemo')}
                          onReconcile={() => void batchOperation('reconcileDemo')}
                          onRenewQuote={() => void batchOperation('renewSimulationQuote')}
                          onReceive={() => void batchOperation('receiveSimulationResult')}
                          onReview={() => detail && openResult(detail.batch.id)}
                          busy={operationBusy || !connected}
                        />
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
            {tab === 'tasks' && <VideoJobsPanel projectId={projectId} cursor={overview} />}
            {tab === 'tasks' && !overview.production && (
              <TaskPanel
                overview={overview}
                rows={rows}
                selected={selectedTask}
                onSelect={setSelectedTask}
                detail={detail}
                onCreate={() => void createDraft()}
                onApprove={() => void batchOperation('approveDemo')}
                onReconcile={() => void batchOperation('reconcileDemo')}
                onRenewQuote={() => void batchOperation('renewSimulationQuote')}
                onReceive={() => void batchOperation('receiveSimulationResult')}
                onReview={() => detail && openResult(detail.batch.id)}
                ackLoss={ackLoss}
                setAckLoss={setAckLoss}
                busy={operationBusy || !connected}
              />
            )}
            {tab === 'review' && (
              <>
                <VideoReviewPanel key={'review-' + projectId} projectId={projectId} cursor={overview} />
                {!overview.production && (
                  <SimulationReviewPanel
                    key={projectId}
                    results={(overview.simulationResults ?? []).filter((result) => result.projectId === projectId)}
                    selected={reviewBatch}
                    onSelect={setReviewBatch}
                    onChange={refresh}
                  />
                )}
              </>
            )}
          </section>
        )}
        {!studio && page === 'workspace' && tab === 'chat' && (
          <div className="composer-area">
            {replies.length > 0 && !chatBusy && (
              <div className="quick-replies" aria-label="快捷回复">
                {replies.map((reply) => (
                  <button
                    key={reply}
                    className="chip"
                    onClick={() => {
                      updateText(reply);
                      void send();
                    }}
                  >
                    {reply}
                  </button>
                ))}
              </div>
            )}
            <div className="composer">
              <textarea
                aria-label="发送给噜咪的消息"
                placeholder={chatBusy ? '本次回复进行中…可以切换到其他会话' : '说说你的想法，或继续讨论这次创作…'}
                value={text}
                maxLength={12000}
                onBlur={() => void flushDraft()}
                onChange={(event) => updateText(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
                    event.preventDefault();
                    if (!chatBusy) void send();
                  }
                }}
              />
              <footer>
                <div className="composer-context">
                  <button className="pill" title="更换对话模型" onClick={() => openPage('settings')}>
                    <i className={'dot ' + (activeAi ? 'ok' : 'idle')} />
                    {modelLabel}
                  </button>
                  <span className="draft-status" role="status">
                    {draftState}
                  </span>
                </div>
                <button
                  className="primary send-button"
                  aria-label="发送消息"
                  disabled={chatBusy || !text.trim() || !connected || loading}
                  onClick={() => void send()}
                >
                  <Icon name="send" size={15} />
                </button>
              </footer>
            </div>
            <p className="composer-note">Enter 发送 · Shift + Enter 换行 · 费用只在你回复确认后才会产生</p>
          </div>
        )}
      </main>

      {!settings && panelShown && (
        <>
          {compact && (
            <button className="drawer-overlay status-overlay" aria-label="关闭项目状态遮罩" onClick={() => setStatusDrawer(false)} />
          )}
          <aside className={'project-state ' + (compact ? 'as-drawer' : '')} aria-label="当前项目状态">
            <header className="row-between">
              <h2>本批进度</h2>
              <button
                className="icon-button"
                aria-label="关闭项目状态"
                onClick={() => (compact ? setStatusDrawer(false) : setRightOpen(false))}
              >
                <Icon name="close" size={15} />
              </button>
            </header>
            <label className="binding-field">
              <span>继续原批次</span>
              <select
                aria-label="关联原批次"
                value={chat?.boundBatchId ?? ''}
                disabled={!chat || !connected}
                onChange={(event) => void bind(event.target.value)}
              >
                <option value="">{chat ? '尚未关联 · 不自动新建' : '先开始会话'}</option>
                {rows.map((row) => (
                  <option key={row.id} value={row.id}>
                    批次 · {shortId(row.id)}
                  </option>
                ))}
              </select>
            </label>
            <ol className="steps">
              {steps.map((step) => (
                <li key={step.label} className={'st ' + step.state}>
                  <span className="o">{step.state === 'done' && <Icon name="check" size={10} />}</span>
                  <div>
                    <div className="tt">{step.label}</div>
                    <div className="dd">{step.note}</div>
                  </div>
                </li>
              ))}
            </ol>
            {projectId === FISHING_PROJECT_ID ? <p>在分集制作中导入钓鱼角色图和配音。</p> : <h3>角色参考</h3>}
            <div className="roles">
              {materials
                .filter((role) => role.kind === 'image' && !role.id.endsWith('-views'))
                .map((role) => (
                  <div className="role" key={role.id}>
                    <img src={'materials/' + role.preview} alt={role.title + '参考图'} />
                    {role.title}
                  </div>
                ))}
            </div>
            <button
              className="text-button"
              onClick={() => {
                openPage('library');
                setStatusDrawer(false);
              }}
            >
              {projectId === FISHING_PROJECT_ID ? '钓鱼剧情与规则' : '查看五套剧情与规则'}
              <Icon name="chevron" size={13} />
            </button>
            <h3>当前项目</h3>
            <div className="context-card">
              <strong>{project?.name ?? '—'}</strong>
              <p>
                {overview.chats.filter((c) => c.projectId === projectId).length} 条会话 · {rows.length} 个批次
              </p>
              {detail && (
                <>
                  <div className="context-status">
                    <span>落盘</span>
                    <ResultStorage result={detail.result} />
                  </div>
                  <div className="context-status">
                    <span>检查</span>
                    <Status axis="review" state={detail.result?.review ?? 'NOT_CHECKED'} />
                  </div>
                </>
              )}
            </div>
          </aside>
        </>
      )}
      {chatMenu && (
        <ChatContextMenu
          x={chatMenu.x}
          y={chatMenu.y}
          onClose={() => setChatMenu(null)}
          onDelete={() => {
            setChatToDelete(chatMenu.chat);
            setChatMenu(null);
          }}
        />
      )}
      {chatToDelete && (
        <ChatDeleteDialog chat={chatToDelete} onClose={() => setChatToDelete(null)} onDelete={() => deleteChat(chatToDelete)} />
      )}
      {newProject && (
        <ProjectDialog
          onClose={() => setNewProject(false)}
          onCreate={async (name) => {
            const created = await window.lumi.call('createProject', { name });
            const next = await refresh();
            setPage('workspace');
            await activateProject(created.id, next);
            setNewProject(false);
            setSearch('');
          }}
        />
      )}
    </div>
  );
}

createRoot(document.getElementById('root')!).render(<App />);
