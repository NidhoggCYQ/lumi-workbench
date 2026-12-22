import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  workflowOrder,
  defaultWorkflowGraph,
  type WorkflowActor,
  type WorkflowEdge,
  type WorkflowGraph,
  type WorkflowMetricKey,
  type WorkflowMetrics,
  type WorkflowNode,
  type WorkflowTargetPage,
} from '../../../../packages/contracts/src/workflow-graph.js';
import { FISHING_PROJECT_ID } from '../../../../packages/contracts/src/project-library.js';
import { fishingWorkflow } from '../../../../packages/contracts/src/fishing-workflow.js';
import { dateTime, Icon, type Material, type Overview } from './ui.js';

const NODE_W = 256;
const NODE_H = 148;

const ACTOR_META: Record<WorkflowActor, { label: string; tone: string }> = {
  user: { label: '用户', tone: 'actor-user' },
  ai: { label: 'AI 助手', tone: 'actor-ai' },
  tool: { label: '工作台', tone: 'actor-tool' },
  model: { label: '视频模型', tone: 'actor-model' },
};

const PAGE_LABELS: Record<WorkflowTargetPage, string> = {
  '': '不跳转',
  chat: '对话工作区',
  episodes: '分集制作',
  canvas: '画布',
  library: '剧情与资料',
  daily: '每日批次',
  tasks: '任务队列',
  review: '作品与审核',
  analytics: '数据分析',
  billing: '计费',
  settings: '设置',
};

const METRIC_LABELS: Record<WorkflowMetricKey, string> = {
  '': '不显示',
  pendingQuotes: '待确认报价',
  activeJobs: '生成中任务',
  unknownJobs: '待核对任务',
  savedJobs: '已存盘成片',
  reviewedJobs: '已人工审核',
};

type WorkflowState = {
  projectId: string;
  graph: WorkflowGraph;
  customized: boolean;
  updatedAt: number | null;
  metrics: WorkflowMetrics;
};

type ConnectDraft = {
  from: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
};

function bezierPath(x1: number, y1: number, x2: number, y2: number, kind: 'normal' | 'loop'): { d: string; mx: number; my: number } {
  if (kind === 'loop') {
    const midY = Math.max(y1, y2) + 125;
    const c1x = x1 + 90;
    const c2x = x2 - 90;
    const d = `M ${x1} ${y1} C ${c1x} ${midY}, ${c2x} ${midY}, ${x2} ${y2}`;
    const mx = 0.125 * x1 + 0.375 * c1x + 0.375 * c2x + 0.125 * x2;
    const my = 0.125 * y1 + 0.75 * midY + 0.125 * y2;
    return { d, mx, my };
  }
  const dx = x2 - x1;
  if (dx >= 40) {
    const offset = Math.max(64, Math.min(180, Math.abs(dx) * 0.45));
    const d = `M ${x1} ${y1} C ${x1 + offset} ${y1}, ${x2 - offset} ${y2}, ${x2} ${y2}`;
    return { d, mx: (x1 + x2) / 2, my: (y1 + y2) / 2 };
  }
  // Smooth S-curve when flowing into a lower or reversed row (e.g. snake layout).
  const midY = (y1 + y2) / 2;
  const pull = Math.max(85, Math.min(160, Math.abs(y2 - y1) * 0.5));
  const d = `M ${x1} ${y1} C ${x1 + pull} ${y1}, ${x1 + pull} ${midY}, ${(x1 + x2) / 2} ${midY} S ${x2 - pull} ${y2}, ${x2} ${y2}`;
  return { d, mx: (x1 + x2) / 2, my: midY };
}

function autoLayoutGraph(graph: WorkflowGraph): WorkflowGraph {
  const byId = new Map(graph.nodes.map((node) => [node.id, node]));
  const inDegree = new Map(graph.nodes.map((node) => [node.id, 0]));
  const outgoing = new Map<string, string[]>(graph.nodes.map((node) => [node.id, []]));
  for (const edge of graph.edges) {
    if (edge.kind === 'loop' || !byId.has(edge.from) || !byId.has(edge.to)) continue;
    outgoing.get(edge.from)!.push(edge.to);
    inDegree.set(edge.to, (inDegree.get(edge.to) ?? 0) + 1);
  }
  const queue = graph.nodes.filter((node) => (inDegree.get(node.id) ?? 0) === 0);
  const ordered: WorkflowNode[] = [];
  const seen = new Set<string>();
  while (queue.length) {
    const node = queue.shift()!;
    if (seen.has(node.id)) continue;
    seen.add(node.id);
    ordered.push(node);
    for (const next of outgoing.get(node.id) ?? []) {
      const rem = (inDegree.get(next) ?? 1) - 1;
      inDegree.set(next, rem);
      if (rem <= 0 && !seen.has(next)) queue.push(byId.get(next)!);
    }
  }
  for (const node of graph.nodes) {
    if (!seen.has(node.id)) ordered.push(node);
  }
  const perRow = 4;
  const gapX = 320;
  const gapY = 260;
  const positioned = new Map<string, { x: number; y: number }>();
  ordered.forEach((node, index) => {
    const row = Math.floor(index / perRow);
    const colInRow = index % perRow;
    const col = row % 2 === 0 ? colInRow : perRow - 1 - colInRow;
    positioned.set(node.id, { x: 60 + col * gapX, y: 60 + row * gapY });
  });
  return {
    ...graph,
    nodes: graph.nodes.map((node) => ({ ...node, ...(positioned.get(node.id) ?? { x: node.x, y: node.y }) })),
  };
}

export function WorkflowPanel({
  projectId,
  projects,
  materials,
  onProject,
  onNavigate,
  onOpenMaterial,
}: {
  projectId: string;
  projects: Overview['projects'];
  materials: Material[];
  onProject: (id: string) => void;
  onNavigate: (page: WorkflowTargetPage) => void;
  onOpenMaterial: (materialId: string) => void;
}) {
  const fishing = projectId === FISHING_PROJECT_ID;
  const [reading, setReading] = useState(fishing);
  const [graph, setGraph] = useState<WorkflowGraph>(() => (fishing ? fishingWorkflow() : defaultWorkflowGraph()));
  const [metrics, setMetrics] = useState<WorkflowMetrics>({
    pendingQuotes: 0,
    activeJobs: 0,
    unknownJobs: 0,
    savedJobs: 0,
    reviewedJobs: 0,
  });
  const [customized, setCustomized] = useState(false);
  const [updatedAt, setUpdatedAt] = useState<number | null>(null);
  const [dirty, setDirty] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null);
  const [viewport, setViewport] = useState({ x: 24, y: 20, scale: 0.78 });
  const [connectDraft, setConnectDraft] = useState<ConnectDraft | null>(null);

  const stageRef = useRef<HTMLDivElement>(null);
  const panRef = useRef<{ startX: number; startY: number; originX: number; originY: number } | null>(null);
  const dragNodeRef = useRef<{ id: string; startX: number; startY: number; originX: number; originY: number } | null>(null);
  const connectRef = useRef<ConnectDraft | null>(null);

  const editableMaterials = useMemo(() => materials, [materials]);
  const materialMap = useMemo(() => new Map(materials.map((item) => [item.id, item])), [materials]);
  const nodeMap = useMemo(() => new Map(graph.nodes.map((node) => [node.id, node])), [graph.nodes]);
  const selectedNode = selectedNodeId ? (nodeMap.get(selectedNodeId) ?? null) : null;
  const selectedEdge = selectedEdgeId ? (graph.edges.find((edge) => edge.id === selectedEdgeId) ?? null) : null;

  const fitView = useCallback((target: WorkflowGraph) => {
    const el = stageRef.current;
    if (!el || !target.nodes.length) return;
    const minX = Math.min(...target.nodes.map((n) => n.x));
    const minY = Math.min(...target.nodes.map((n) => n.y));
    const maxX = Math.max(...target.nodes.map((n) => n.x + NODE_W));
    const maxY = Math.max(...target.nodes.map((n) => n.y + NODE_H));
    const contentW = Math.max(320, maxX - minX + 120);
    const contentH = Math.max(240, maxY - minY + 180);
    const rect = el.getBoundingClientRect();
    if (rect.width < 100 || rect.height < 100) return;
    const scale = Math.max(0.48, Math.min(1.0, Math.min(rect.width / contentW, rect.height / contentH)));
    const x = Math.round((rect.width - (maxX - minX) * scale) / 2 - minX * scale);
    const y = Math.round((rect.height - (maxY - minY) * scale) / 2 - minY * scale - 18);
    setViewport({ x, y, scale: Number(scale.toFixed(2)) });
  }, []);

  const load = useCallback(async () => {
    if (!projectId) return;
    setLoading(true);
    setError('');
    try {
      const data = (await window.lumi.call('workflowGraph', { projectId })) as WorkflowState;
      setGraph(data.graph);
      setMetrics(data.metrics);
      setCustomized(data.customized);
      setUpdatedAt(data.updatedAt);
      setDirty(false);
      setSelectedNodeId(null);
      setSelectedEdgeId(null);
      requestAnimationFrame(() => fitView(data.graph));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, [projectId, fitView]);

  useEffect(() => {
    void load();
  }, [load]);

  const mutateGraph = (updater: (previous: WorkflowGraph) => WorkflowGraph) => {
    setGraph((previous) => updater(previous));
    setDirty(true);
    setNotice('');
  };

  const updateNode = (id: string, patch: Partial<WorkflowNode>) => {
    mutateGraph((prev) => ({
      ...prev,
      nodes: prev.nodes.map((node) => (node.id === id ? { ...node, ...patch } : node)),
    }));
  };

  const updateEdge = (id: string, patch: Partial<WorkflowEdge>) => {
    mutateGraph((prev) => ({
      ...prev,
      edges: prev.edges.map((edge) => (edge.id === id ? { ...edge, ...patch } : edge)),
    }));
  };

  const addNode = () => {
    if (graph.nodes.length >= 30) {
      setError('单个工作流最多支持 30 个节点。');
      return;
    }
    const id = 'step-' + Math.random().toString(36).slice(2, 8);
    const anchor = selectedNode ?? graph.nodes.at(-1);
    const nextNode: WorkflowNode = {
      id,
      title: '新步骤',
      stage: anchor?.stage ?? '自定义阶段',
      actor: 'ai',
      summary: '点击右侧属性面板编辑本步骤说明与关联规则。',
      instruction: '',
      x: anchor ? Math.min(7600, anchor.x + 320) : 120,
      y: anchor ? anchor.y : 120,
      enabled: true,
      materialIds: [],
      tools: [],
      targetPage: '',
      metricKey: '',
    };
    mutateGraph((prev) => ({
      ...prev,
      nodes: [...prev.nodes, nextNode],
      edges: anchor
        ? [...prev.edges, { id: 'e-' + Math.random().toString(36).slice(2, 8), from: anchor.id, to: id, label: '', kind: 'normal' }]
        : prev.edges,
    }));
    setSelectedNodeId(id);
    setSelectedEdgeId(null);
  };

  const deleteNode = (id: string) => {
    if (graph.nodes.length <= 1) return;
    mutateGraph((prev) => ({
      ...prev,
      nodes: prev.nodes.filter((node) => node.id !== id),
      edges: prev.edges.filter((edge) => edge.from !== id && edge.to !== id),
    }));
    if (selectedNodeId === id) setSelectedNodeId(null);
  };

  const deleteEdge = (id: string) => {
    mutateGraph((prev) => ({
      ...prev,
      edges: prev.edges.filter((edge) => edge.id !== id),
    }));
    if (selectedEdgeId === id) setSelectedEdgeId(null);
  };

  const save = async () => {
    if (!projectId || saving) return;
    setSaving(true);
    setError('');
    setNotice('');
    try {
      const data = (await window.lumi.call('saveWorkflowGraph', { projectId, graph })) as WorkflowState;
      setGraph(data.graph);
      setMetrics(data.metrics);
      setCustomized(data.customized);
      setUpdatedAt(data.updatedAt);
      setDirty(false);
      setNotice('工作流已保存，并已同步给内置 AI 与外部 MCP。');
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  };

  const reset = async () => {
    if (!projectId || saving) return;
    setSaving(true);
    setError('');
    setNotice('');
    try {
      const data = (await window.lumi.call('resetWorkflowGraph', { projectId })) as WorkflowState;
      setGraph(data.graph);
      setMetrics(data.metrics);
      setCustomized(false);
      setUpdatedAt(null);
      setDirty(false);
      setSelectedNodeId(null);
      setSelectedEdgeId(null);
      setNotice('已恢复官方默认 0 → 1 制作工作流。');
      requestAnimationFrame(() => fitView(data.graph));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  };

  const toCanvasPoint = (clientX: number, clientY: number) => {
    const rect = stageRef.current?.getBoundingClientRect();
    if (!rect) return { x: 0, y: 0 };
    return {
      x: (clientX - rect.left - viewport.x) / viewport.scale,
      y: (clientY - rect.top - viewport.y) / viewport.scale,
    };
  };

  const completeConnect = (targetNodeId: string) => {
    const draft = connectRef.current;
    connectRef.current = null;
    setConnectDraft(null);
    if (!draft || draft.from === targetNodeId) return;
    const exists = graph.edges.some((edge) => edge.from === draft.from && edge.to === targetNodeId);
    if (exists) {
      setNotice('这两个节点之间已经有连线了。');
      return;
    }
    const fromNode = nodeMap.get(draft.from);
    const toNode = nodeMap.get(targetNodeId);
    const isLoop = Boolean(fromNode && toNode && toNode.x < fromNode.x - 100 && toNode.y <= fromNode.y);
    const edgeId = 'e-' + Math.random().toString(36).slice(2, 8);
    mutateGraph((prev) => ({
      ...prev,
      edges: [
        ...prev.edges,
        { id: edgeId, from: draft.from, to: targetNodeId, label: isLoop ? '返工' : '', kind: isLoop ? 'loop' : 'normal' },
      ],
    }));
    setSelectedNodeId(null);
    setSelectedEdgeId(edgeId);
  };

  const onStagePointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    const target = event.target as HTMLElement;
    if (target.closest('.wf-node') || target.closest('.wf-edge-hit') || target.closest('.wf-edge-pill')) return;
    setSelectedNodeId(null);
    setSelectedEdgeId(null);
    panRef.current = { startX: event.clientX, startY: event.clientY, originX: viewport.x, originY: viewport.y };
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const onStagePointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    if (connectRef.current) {
      const pt = toCanvasPoint(event.clientX, event.clientY);
      const next = { ...connectRef.current, x2: pt.x, y2: pt.y };
      connectRef.current = next;
      setConnectDraft(next);
      return;
    }
    if (dragNodeRef.current) {
      const drag = dragNodeRef.current;
      const dx = (event.clientX - drag.startX) / viewport.scale;
      const dy = (event.clientY - drag.startY) / viewport.scale;
      const nx = Math.round(Math.max(-1800, Math.min(7600, drag.originX + dx)));
      const ny = Math.round(Math.max(-1800, Math.min(4600, drag.originY + dy)));
      updateNode(drag.id, { x: nx, y: ny });
      return;
    }
    if (panRef.current) {
      const pan = panRef.current;
      setViewport((prev) => ({
        ...prev,
        x: Math.round(pan.originX + (event.clientX - pan.startX)),
        y: Math.round(pan.originY + (event.clientY - pan.startY)),
      }));
    }
  };

  const onStagePointerUp = (event: React.PointerEvent<HTMLDivElement>) => {
    if (connectRef.current) {
      const el = document.elementFromPoint(event.clientX, event.clientY) as HTMLElement | null;
      const nodeEl = el?.closest<HTMLElement>('[data-wf-node-id]');
      if (nodeEl?.dataset.wfNodeId) {
        completeConnect(nodeEl.dataset.wfNodeId);
      } else {
        connectRef.current = null;
        setConnectDraft(null);
      }
    }
    dragNodeRef.current = null;
    panRef.current = null;
  };

  const onStageWheel = (event: React.WheelEvent<HTMLDivElement>) => {
    if (!event.ctrlKey && !event.metaKey) return;
    event.preventDefault();
    const delta = event.deltaY > 0 ? -0.08 : 0.08;
    setViewport((prev) => ({
      ...prev,
      scale: Number(Math.max(0.45, Math.min(1.5, prev.scale + delta)).toFixed(2)),
    }));
  };

  const startNodeDrag = (event: React.PointerEvent<HTMLDivElement>, node: WorkflowNode) => {
    const target = event.target as HTMLElement;
    if (target.closest('button') || target.closest('.wf-port')) return;
    event.stopPropagation();
    setSelectedNodeId(node.id);
    setSelectedEdgeId(null);
    dragNodeRef.current = { id: node.id, startX: event.clientX, startY: event.clientY, originX: node.x, originY: node.y };
    stageRef.current?.setPointerCapture(event.pointerId);
  };

  const startConnect = (event: React.PointerEvent<HTMLButtonElement>, node: WorkflowNode) => {
    event.stopPropagation();
    const x1 = node.x + NODE_W;
    const y1 = node.y + NODE_H / 2;
    const draft: ConnectDraft = { from: node.id, x1, y1, x2: x1 + 40, y2: y1 };
    connectRef.current = draft;
    setConnectDraft(draft);
    stageRef.current?.setPointerCapture(event.pointerId);
  };

  const metricBadge = (node: WorkflowNode) => {
    if (!node.metricKey) return null;
    const value = metrics[node.metricKey];
    if (node.metricKey === 'activeJobs' && metrics.unknownJobs > 0) {
      return `生成 ${value} · 待核对 ${metrics.unknownJobs}`;
    }
    return `${METRIC_LABELS[node.metricKey]} ${value}`;
  };

  if (fishing && reading) {
    const { ordered, loops } = workflowOrder(graph);
    function edit(id?: string) {
      setReading(false);
      setSelectedNodeId(id ?? null);
      setSelectedEdgeId(null);
      requestAnimationFrame(() => fitView(graph));
    }
    return (
      <div className="workflow-page fish-guide" aria-label="钓鱼制作工作流">
        <header className="page-heading">
          <div>
            <h2>钓鱼制作工作流</h2>
            <p>
              {ordered.length} 个步骤 · {customized ? '自定义流程' : '项目默认流程'} · 点击步骤查看详细要求，浏览不会发起生成。
            </p>
          </div>
          <button className="ep-btn teal" onClick={() => edit()} disabled={loading}>
            编辑流程图
          </button>
        </header>
        {error && <p className="ep-alert error">{error}</p>}
        {notice && <p className="feature-notice">{notice}</p>}
        {dirty && <p className="fish-hint">正在预览未保存的流程，回到编辑流程图即可保存。</p>}
        {!loading && !error && (
          <div className="fish-flow-list">
            {ordered.map((node, i) => (
              <details className="fish-step" key={node.id} open={i === 0}>
                <summary>
                  <span className="fish-step-index">{String(i + 1).padStart(2, '0')}</span>
                  <strong>{node.title}</strong>
                  <span className="fish-step-summary">{node.summary}</span>
                  <span className="fish-step-actor">{ACTOR_META[node.actor].label}</span>
                  <Icon name="down" size={16} />
                </summary>
                <div className="fish-step-body">
                  <p>{node.instruction || node.summary}</p>
                  <div>
                    {node.materialIds.map(
                      (id) =>
                        materialMap.has(id) && (
                          <button className="text-button" key={id} onClick={() => onOpenMaterial(id)}>
                            {materialMap.get(id)!.title}
                          </button>
                        ),
                    )}
                  </div>
                  <div>
                    {node.targetPage && (
                      <button className="ep-btn small teal" onClick={() => onNavigate(node.targetPage)}>
                        前往{PAGE_LABELS[node.targetPage]}
                      </button>
                    )}
                    <button className="ep-btn small ghost" onClick={() => edit(node.id)}>
                      修改这一步
                    </button>
                    <span>{metricBadge(node)}</span>
                  </div>
                </div>
              </details>
            ))}
            {ordered.length === 0 && <p>暂无启用步骤。进入流程图可重新启用。</p>}
            {loops.map((text, i) => (
              <p key={i} className="fish-hint">
                {text}
              </p>
            ))}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="workflow-page" aria-label="可视化制作工作流">
      <header className="page-heading workflow-header">
        <div>
          <h2>工作流</h2>
          <p>
            {fishing
              ? '点击节点编辑制作要求与资料引用。保存只更新当前项目。'
              : '像 Coze / n8n 一样编排视频从 0 到 1 的制作流程。保存后会自动同步给内置 AI 与外部 MCP。'}
          </p>
        </div>
        <div className="workflow-top-actions">
          {fishing && (
            <button className="ep-btn teal" onClick={() => setReading(true)}>
              查看步骤
            </button>
          )}
          <div className="segments project-library-switch" aria-label="工作流所属项目">
            {projects.map((project) => (
              <button
                key={project.id}
                className={project.id === projectId ? 'active' : ''}
                aria-pressed={project.id === projectId}
                onClick={() => onProject(project.id)}
              >
                <Icon name="folder" size={14} />
                {project.name}
              </button>
            ))}
          </div>
          <span className="tag">{customized ? '已自定义流程' : '官方默认流程'}</span>
        </div>
      </header>

      <div className="workflow-toolbar card">
        <div className="workflow-toolbar-group">
          <button onClick={addNode} disabled={loading}>
            <Icon name="plus" size={14} />
            添加节点
          </button>
          <button
            onClick={() => {
              const laidOut = autoLayoutGraph(graph);
              mutateGraph(() => laidOut);
              requestAnimationFrame(() => fitView(laidOut));
            }}
            disabled={loading}
          >
            自动排版
          </button>
          <button onClick={() => fitView(graph)} disabled={loading}>
            适应画布
          </button>
          <div className="workflow-zoom">
            <button
              aria-label="缩小画布"
              onClick={() => setViewport((prev) => ({ ...prev, scale: Number(Math.max(0.45, prev.scale - 0.1).toFixed(2)) }))}
            >
              −
            </button>
            <span>{Math.round(viewport.scale * 100)}%</span>
            <button
              aria-label="放大画布"
              onClick={() => setViewport((prev) => ({ ...prev, scale: Number(Math.min(1.5, prev.scale + 0.1).toFixed(2)) }))}
            >
              +
            </button>
          </div>
        </div>
        <div className="workflow-toolbar-group">
          {updatedAt && <span className="workflow-meta">上次保存 {dateTime(updatedAt)}</span>}
          {dirty && <span className="status warn">有未保存修改</span>}
          <button onClick={() => void reset()} disabled={saving || loading}>
            恢复默认
          </button>
          <button className="primary" onClick={() => void save()} disabled={saving || loading}>
            {saving ? '保存中…' : '保存工作流'}
          </button>
        </div>
      </div>

      {error && (
        <div role="alert" className="error-banner">
          <span>{error}</span>
          <button className="icon-button" aria-label="关闭提示" onClick={() => setError('')}>
            <Icon name="close" size={14} />
          </button>
        </div>
      )}
      {notice && <p className="feature-notice">{notice}</p>}

      <div className="workflow-shell">
        <div
          ref={stageRef}
          className="workflow-stage"
          onPointerDown={onStagePointerDown}
          onPointerMove={onStagePointerMove}
          onPointerUp={onStagePointerUp}
          onWheel={onStageWheel}
          role="region"
          aria-label="工作流节点画布"
        >
          {loading ? (
            <div className="loading-panel" role="status">
              正在读取项目工作流…
            </div>
          ) : (
            <div className="workflow-world" style={{ transform: `translate(${viewport.x}px, ${viewport.y}px) scale(${viewport.scale})` }}>
              <svg className="workflow-edges-svg" width="4000" height="3000" aria-hidden="true">
                <defs>
                  <marker id="wf-arrow" markerWidth="10" markerHeight="10" refX="8" refY="5" orient="auto">
                    <path d="M 1 1 L 9 5 L 1 9 z" fill="currentColor" />
                  </marker>
                  <marker id="wf-arrow-loop" markerWidth="10" markerHeight="10" refX="8" refY="5" orient="auto">
                    <path d="M 1 1 L 9 5 L 1 9 z" fill="rgb(var(--dsw-warn))" />
                  </marker>
                </defs>
                {graph.edges.map((edge) => {
                  const source = nodeMap.get(edge.from);
                  const target = nodeMap.get(edge.to);
                  if (!source || !target) return null;
                  const x1 = source.x + NODE_W;
                  const y1 = source.y + NODE_H / 2;
                  const x2 = target.x;
                  const y2 = target.y + NODE_H / 2;
                  const { d } = bezierPath(x1, y1, x2, y2, edge.kind);
                  const active = selectedEdgeId === edge.id;
                  return (
                    <g key={edge.id} className={'wf-edge ' + (edge.kind === 'loop' ? 'loop ' : '') + (active ? 'selected' : '')}>
                      <path
                        className="wf-edge-hit"
                        d={d}
                        onClick={(event) => {
                          event.stopPropagation();
                          setSelectedNodeId(null);
                          setSelectedEdgeId(edge.id);
                        }}
                      />
                      <path className="wf-edge-line" d={d} markerEnd={edge.kind === 'loop' ? 'url(#wf-arrow-loop)' : 'url(#wf-arrow)'} />
                    </g>
                  );
                })}
                {connectDraft && (
                  <path
                    className="wf-edge-draft"
                    d={bezierPath(connectDraft.x1, connectDraft.y1, connectDraft.x2, connectDraft.y2, 'normal').d}
                  />
                )}
              </svg>

              {graph.edges.map((edge) => {
                const source = nodeMap.get(edge.from);
                const target = nodeMap.get(edge.to);
                if (!source || !target || !edge.label) return null;
                const { mx, my } = bezierPath(source.x + NODE_W, source.y + NODE_H / 2, target.x, target.y + NODE_H / 2, edge.kind);
                return (
                  <button
                    key={edge.id + '-label'}
                    className={'wf-edge-pill ' + (edge.kind === 'loop' ? 'loop ' : '') + (selectedEdgeId === edge.id ? 'selected' : '')}
                    style={{ left: mx, top: my }}
                    onClick={(event) => {
                      event.stopPropagation();
                      setSelectedNodeId(null);
                      setSelectedEdgeId(edge.id);
                    }}
                  >
                    {edge.label}
                  </button>
                );
              })}

              {graph.nodes.map((node, index) => {
                const actor = ACTOR_META[node.actor];
                const badge = metricBadge(node);
                const selected = selectedNodeId === node.id;
                return (
                  <div
                    key={node.id}
                    data-wf-node-id={node.id}
                    className={'wf-node ' + actor.tone + (selected ? ' selected' : '') + (!node.enabled ? ' disabled' : '')}
                    style={{ left: node.x, top: node.y, width: NODE_W, minHeight: NODE_H }}
                    onPointerDown={(event) => startNodeDrag(event, node)}
                  >
                    <div className="wf-node-stripe" />
                    <button
                      type="button"
                      className="wf-port wf-port-in"
                      title="拖入连线到此节点"
                      aria-label={node.title + ' 输入端口'}
                      onPointerUp={(event) => {
                        event.stopPropagation();
                        completeConnect(node.id);
                      }}
                    />
                    <div className="wf-node-body">
                      <div className="wf-node-head">
                        <span className={'wf-actor-badge ' + actor.tone}>{actor.label}</span>
                        <span className="wf-node-stage">
                          {String(index + 1).padStart(2, '0')} · {node.stage}
                        </span>
                      </div>
                      <h3 className="wf-node-title">{node.title}</h3>
                      <p className="wf-node-summary">{node.summary || '点击编辑节点说明'}</p>
                      <div className="wf-node-footer">
                        <div className="wf-node-chips">
                          {badge && <span className="wf-metric-chip">{badge}</span>}
                          {node.materialIds.length > 0 && <span className="wf-ref-chip">{node.materialIds.length} 份资料</span>}
                          {!node.enabled && <span className="wf-ref-chip">已跳过</span>}
                        </div>
                        {node.targetPage && (
                          <button
                            type="button"
                            className="text-button wf-jump"
                            onClick={(event) => {
                              event.stopPropagation();
                              onNavigate(node.targetPage);
                            }}
                          >
                            {PAGE_LABELS[node.targetPage]} →
                          </button>
                        )}
                      </div>
                    </div>
                    <button
                      type="button"
                      className="wf-port wf-port-out"
                      title="按住拖出连线到其他节点"
                      aria-label={node.title + ' 输出端口'}
                      onPointerDown={(event) => startConnect(event, node)}
                    />
                  </div>
                );
              })}
            </div>
          )}

          <div className="wf-legend">
            <span>
              <i className="wf-dot actor-user" />
              用户
            </span>
            <span>
              <i className="wf-dot actor-ai" />
              AI 助手
            </span>
            <span>
              <i className="wf-dot actor-tool" />
              工作台
            </span>
            <span>
              <i className="wf-dot actor-model" />
              视频模型
            </span>
            <span className="wf-legend-tip">拖拽节点改位 · 拖右端口连线 · 拖空白平移</span>
          </div>
        </div>

        <aside className="workflow-inspector card" aria-label="节点属性编辑器">
          {selectedNode ? (
            <div className="wf-inspector-form">
              <header className="row-between">
                <div>
                  <span className="eyebrow">节点属性</span>
                  <h3>{selectedNode.title}</h3>
                </div>
                <label className="wf-switch">
                  <input
                    type="checkbox"
                    checked={selectedNode.enabled}
                    onChange={(event) => updateNode(selectedNode.id, { enabled: event.target.checked })}
                  />
                  <span>{selectedNode.enabled ? '启用' : '跳过'}</span>
                </label>
              </header>

              <label>
                <span>节点名称</span>
                <input
                  value={selectedNode.title}
                  maxLength={40}
                  onChange={(event) => updateNode(selectedNode.id, { title: event.target.value })}
                />
              </label>

              <div className="wf-form-row">
                <label>
                  <span>执行主体</span>
                  <select
                    value={selectedNode.actor}
                    onChange={(event) => updateNode(selectedNode.id, { actor: event.target.value as WorkflowActor })}
                  >
                    <option value="user">用户</option>
                    <option value="ai">AI 助手</option>
                    <option value="tool">工作台工具</option>
                    <option value="model">视频模型</option>
                  </select>
                </label>
                <label>
                  <span>所属阶段</span>
                  <input
                    value={selectedNode.stage}
                    maxLength={30}
                    onChange={(event) => updateNode(selectedNode.id, { stage: event.target.value })}
                  />
                </label>
              </div>

              <label>
                <span>卡片简介</span>
                <input
                  value={selectedNode.summary}
                  maxLength={180}
                  onChange={(event) => updateNode(selectedNode.id, { summary: event.target.value })}
                />
              </label>

              <label>
                <span>本步详细说明 / 给 AI 的要求（保存后同步 AI）</span>
                <textarea
                  rows={5}
                  value={selectedNode.instruction}
                  maxLength={4000}
                  onChange={(event) => updateNode(selectedNode.id, { instruction: event.target.value })}
                />
              </label>

              <div className="wf-form-row">
                <label>
                  <span>快捷直达页面</span>
                  <select
                    value={selectedNode.targetPage}
                    onChange={(event) => updateNode(selectedNode.id, { targetPage: event.target.value as WorkflowTargetPage })}
                  >
                    {Object.entries(PAGE_LABELS).map(([key, label]) => (
                      <option key={key} value={key}>
                        {label}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  <span>实时进度灯</span>
                  <select
                    value={selectedNode.metricKey}
                    onChange={(event) => updateNode(selectedNode.id, { metricKey: event.target.value as WorkflowMetricKey })}
                  >
                    {Object.entries(METRIC_LABELS).map(([key, label]) => (
                      <option key={key} value={key}>
                        {label}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <div className="wf-field-group">
                <span className="wf-field-title">关联剧情、角色要求与规则（勾选后绑定本节点）</span>
                <div className="wf-material-list">
                  {editableMaterials.map((item) => {
                    const checked = selectedNode.materialIds.includes(item.id);
                    const kindLabel = item.kind === 'story' ? '剧情' : item.kind === 'image' ? '角色' : '规则';
                    return (
                      <div key={item.id} className="wf-material-row">
                        <label>
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={(event) => {
                              const next = event.target.checked
                                ? [...selectedNode.materialIds, item.id]
                                : selectedNode.materialIds.filter((id) => id !== item.id);
                              updateNode(selectedNode.id, { materialIds: next });
                            }}
                          />
                          <span className={'wf-kind-pill kind-' + item.kind}>{kindLabel}</span>
                          <span>{item.title}</span>
                          {item.customized && <em className="wf-custom-dot">已改</em>}
                        </label>
                        <button type="button" className="text-button" onClick={() => onOpenMaterial(item.id)}>
                          编辑
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>

              {selectedNode.materialIds.length > 0 && (
                <div className="wf-bound-preview">
                  <span className="wf-field-title">已绑资料速览</span>
                  <div className="wf-node-chips">
                    {selectedNode.materialIds.map((id) => (
                      <button key={id} type="button" className="wf-ref-chip clickable" onClick={() => onOpenMaterial(id)}>
                        {materialMap.get(id)?.title ?? id}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <footer className="wf-inspector-footer">
                {selectedNode.targetPage && (
                  <button type="button" onClick={() => onNavigate(selectedNode.targetPage)}>
                    前往{PAGE_LABELS[selectedNode.targetPage]}
                  </button>
                )}
                <button
                  type="button"
                  className="danger-button"
                  disabled={graph.nodes.length <= 1}
                  onClick={() => deleteNode(selectedNode.id)}
                >
                  删除节点
                </button>
              </footer>
            </div>
          ) : selectedEdge ? (
            <div className="wf-inspector-form">
              <header>
                <span className="eyebrow">连线属性</span>
                <h3>
                  {nodeMap.get(selectedEdge.from)?.title ?? selectedEdge.from} → {nodeMap.get(selectedEdge.to)?.title ?? selectedEdge.to}
                </h3>
              </header>
              <label>
                <span>流转条件 / 标签</span>
                <input
                  value={selectedEdge.label}
                  maxLength={32}
                  placeholder="例如：确认剧情、不达标返工"
                  onChange={(event) => updateEdge(selectedEdge.id, { label: event.target.value })}
                />
              </label>
              <label>
                <span>连线类型</span>
                <select
                  value={selectedEdge.kind}
                  onChange={(event) => updateEdge(selectedEdge.id, { kind: event.target.value as 'normal' | 'loop' })}
                >
                  <option value="normal">主流程推进（实线）</option>
                  <option value="loop">返工 / 回流回路（虚线）</option>
                </select>
              </label>
              <footer className="wf-inspector-footer">
                <button type="button" className="danger-button" onClick={() => deleteEdge(selectedEdge.id)}>
                  删除连线
                </button>
              </footer>
            </div>
          ) : (
            <div className="wf-inspector-overview">
              <span className="eyebrow">当前项目实时进度</span>
              <h3>{projects.find((p) => p.id === projectId)?.name ?? '项目'} · 0 → 1 总览</h3>
              <div className="wf-kpi-grid">
                <div>
                  <strong>{metrics.pendingQuotes}</strong>
                  <span>待确认报价</span>
                </div>
                <div>
                  <strong>{metrics.activeJobs}</strong>
                  <span>生成中</span>
                </div>
                <div>
                  <strong>{metrics.unknownJobs}</strong>
                  <span>待核对</span>
                </div>
                <div>
                  <strong>{metrics.savedJobs}</strong>
                  <span>已存盘成片</span>
                </div>
              </div>
              <div className="wf-guide-box">
                <h4>如何编辑工作流</h4>
                <ul>
                  <li>
                    <strong>编辑节点</strong>：点击画布中任意步骤卡片，可修改说明、执行主体和绑定规则。
                  </li>
                  <li>
                    <strong>调整布局</strong>：按住节点卡片拖动位置，按住空白画布拖动平移，按住 <code>Ctrl</code>+滚轮缩放。
                  </li>
                  <li>
                    <strong>连线与返工</strong>：按住节点右侧圆点拖向目标节点即可连线；点击连线可设为返工回路或删除。
                  </li>
                  <li>
                    <strong>即时生效</strong>：点击「保存工作流」后，内置 AI 与外部 MCP 都会读取这份最新流程。
                  </li>
                </ul>
              </div>
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}
