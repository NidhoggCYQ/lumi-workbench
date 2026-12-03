import { z } from 'zod';
import { WorkspaceId } from './workspace.js';

export const WorkflowActor = z.enum(['user', 'ai', 'tool', 'model']);
export type WorkflowActor = z.infer<typeof WorkflowActor>;

export const WorkflowTargetPage = z.enum(['', 'chat', 'canvas', 'library', 'daily', 'analytics', 'billing', 'settings', 'tasks', 'review']);
export type WorkflowTargetPage = z.infer<typeof WorkflowTargetPage>;

export const WorkflowMetricKey = z.enum(['', 'pendingQuotes', 'activeJobs', 'unknownJobs', 'savedJobs', 'reviewedJobs']);
export type WorkflowMetricKey = z.infer<typeof WorkflowMetricKey>;

export const WorkflowNodeId = z
  .string()
  .min(1)
  .max(60)
  .regex(/^[a-zA-Z0-9_-]+$/);

export const WorkflowNode = z.strictObject({
  id: WorkflowNodeId,
  title: z.string().trim().min(1).max(40),
  stage: z.string().trim().min(1).max(30),
  actor: WorkflowActor,
  summary: z.string().trim().max(180),
  instruction: z.string().max(4000),
  x: z.number().finite().min(-2000).max(8000),
  y: z.number().finite().min(-2000).max(5000),
  enabled: z.boolean(),
  materialIds: z.array(z.string().min(1).max(60)).max(20),
  tools: z.array(z.string().min(1).max(60)).max(12),
  targetPage: WorkflowTargetPage,
  metricKey: WorkflowMetricKey.default(''),
});
export type WorkflowNode = z.infer<typeof WorkflowNode>;

export const WorkflowEdge = z.strictObject({
  id: WorkflowNodeId,
  from: WorkflowNodeId,
  to: WorkflowNodeId,
  label: z.string().trim().max(32),
  kind: z.enum(['normal', 'loop']).default('normal'),
});
export type WorkflowEdge = z.infer<typeof WorkflowEdge>;

export const WorkflowGraph = z
  .strictObject({
    version: z.literal(1),
    nodes: z.array(WorkflowNode).min(1).max(30),
    edges: z.array(WorkflowEdge).max(60),
  })
  .superRefine((graph, ctx) => {
    const ids = new Set<string>();
    for (const node of graph.nodes) {
      if (ids.has(node.id)) {
        ctx.addIssue({ code: 'custom', message: 'WORKFLOW_NODE_ID_DUPLICATE' });
      }
      ids.add(node.id);
    }
    const edgeIds = new Set<string>();
    for (const edge of graph.edges) {
      if (edgeIds.has(edge.id)) {
        ctx.addIssue({ code: 'custom', message: 'WORKFLOW_EDGE_ID_DUPLICATE' });
      }
      edgeIds.add(edge.id);
      if (!ids.has(edge.from) || !ids.has(edge.to) || edge.from === edge.to) {
        ctx.addIssue({ code: 'custom', message: 'WORKFLOW_EDGE_ENDPOINT_INVALID' });
      }
    }
  });
export type WorkflowGraph = z.infer<typeof WorkflowGraph>;

export const WorkflowProjectScope = z.strictObject({ projectId: WorkspaceId });
export const SaveWorkflowGraphInput = z.strictObject({ projectId: WorkspaceId, graph: WorkflowGraph });

export const SaveMaterialInput = z.strictObject({
  projectId: WorkspaceId,
  id: z.string().min(1).max(60),
  text: z.string().min(1).max(200_000),
  note: z.string().trim().max(120).optional(),
});
export const ResetMaterialInput = z.strictObject({
  projectId: WorkspaceId,
  id: z.string().min(1).max(60),
  revisionId: z.number().int().positive().optional(),
});
export const MaterialRevisionsInput = z.strictObject({
  projectId: WorkspaceId,
  id: z.string().min(1).max(60),
});

export type WorkflowMetrics = {
  pendingQuotes: number;
  activeJobs: number;
  unknownJobs: number;
  savedJobs: number;
  reviewedJobs: number;
};

export function defaultWorkflowGraph(): WorkflowGraph {
  return {
    version: 1,
    nodes: [
      {
        id: 'step-brief',
        title: '提需求与选方向',
        stage: '策划阶段',
        actor: 'user',
        summary: '确定本次制作主题、条数、剧情方向与出场角色。',
        instruction:
          '用户在对话里说明本次想做的剧情方向、视频条数、出场角色与特殊要求（例如画风、镜头方式、时长）。信息不足以执行时由 AI 一次性澄清。',
        x: 60,
        y: 80,
        enabled: true,
        materialIds: [],
        tools: [],
        targetPage: 'chat',
        metricKey: '',
      },
      {
        id: 'step-rules',
        title: '读取剧情与规则',
        stage: '策划阶段',
        actor: 'ai',
        summary: 'AI 自动读取当前项目的剧情配置、提示词规范与角色参考图。',
        instruction: '先调用工具读取当前项目所选剧情配置、制作要求与视频提示词编写规范，核对角色参考图绑定顺序，不凭记忆编造旧规则。',
        x: 380,
        y: 80,
        enabled: true,
        materialIds: ['rule-video-prompt', 'rule-production', 'baseline-rules'],
        tools: ['lumi_material_read', 'lumi_context_read'],
        targetPage: 'library',
        metricKey: '',
      },
      {
        id: 'step-preview',
        title: '剧情预览与确认',
        stage: '策划阶段',
        actor: 'ai',
        summary: '输出逐条剧情大纲、角色分工、分支与整数时长，等用户拍板。',
        instruction:
          '按选定剧情模板给出清晰预览：标题、出场角色与分工、关键动作分支、画幅与整数时长，查重避开历史已做题材；等用户确认后再写完整提示词。',
        x: 700,
        y: 80,
        enabled: true,
        materialIds: ['tool-replace', 'door-reveal', 'milk-tea-prank', 'mischief', 'giant-chase'],
        tools: ['lumi_story_draft'],
        targetPage: 'chat',
        metricKey: '',
      },
      {
        id: 'step-prompt',
        title: '写纯提示词与自查',
        stage: '创作阶段',
        actor: 'ai',
        summary: '按规范生成最终纯提示词，完成因果与表达两轮自查。',
        instruction:
          '严格使用当前项目的提示词规范和参考图顺序（图1/图2）撰写纯提示词；第一轮自查剧情因果、位置与时长容量，第二轮精简多余空话并核对角色声口与画风。',
        x: 1020,
        y: 80,
        enabled: true,
        materialIds: ['rule-video-prompt'],
        tools: ['lumi_reference_import'],
        targetPage: 'canvas',
        metricKey: '',
      },
      {
        id: 'step-quote',
        title: '核对规格与报价',
        stage: '报价阶段',
        actor: 'tool',
        summary: '按官方价目表生成逐条与整批预算，此时不生成、不扣费。',
        instruction:
          '先查询可用视频模型与单价（Wan 3.0 · 480p），把自查通过的纯提示词和参考图提交生成正式报价单，把报价号、逐条费用和整批合计发给用户。',
        x: 1340,
        y: 80,
        enabled: true,
        materialIds: [],
        tools: ['lumi_video_models', 'lumi_quote_create'],
        targetPage: 'billing',
        metricKey: 'pendingQuotes',
      },
      {
        id: 'step-confirm',
        title: '对话确认费用（门禁）',
        stage: '批准门禁',
        actor: 'user',
        summary: '仅用户在对话里明确回复确认后才放行扣费，可只确认部分条目。',
        instruction:
          '安全底线：AI 绝不能替用户确认费用。必须等用户在对话里明确回复确认（可指定前几条），工具核对报价号、条目和金额无误后才写入批准并放行生成。',
        x: 1340,
        y: 350,
        enabled: true,
        materialIds: [],
        tools: ['lumi_quote_confirm'],
        targetPage: 'chat',
        metricKey: 'pendingQuotes',
      },
      {
        id: 'step-generate',
        title: '后台派发与防重生成',
        stage: '生成阶段',
        actor: 'model',
        summary: '先写账本再发请求；结果不明只查原任务，严禁自动重发。',
        instruction:
          '由工作台后台服务统一调用视频平台生成，按并发上限调度；网络中断或超时标为 UNKNOWN 保留名额，只按原任务号查询，杜绝重复扣费。',
        x: 1020,
        y: 350,
        enabled: true,
        materialIds: [],
        tools: ['lumi_video_status'],
        targetPage: 'tasks',
        metricKey: 'activeJobs',
      },
      {
        id: 'step-qc',
        title: '自动收片与质检',
        stage: '质检阶段',
        actor: 'tool',
        summary: '生成成功立即下载校验 SHA，按目录规则存盘并自动切镜抽帧。',
        instruction:
          '自动下载成片并按“日期-模型 / 剧情类别 / 原片、废片”归档命名，自动检查音轨、分辨率、帧率与疑似切镜并生成逐秒抽帧拼图。',
        x: 700,
        y: 350,
        enabled: true,
        materialIds: ['rule-storage'],
        tools: ['lumi_video_qc'],
        targetPage: 'review',
        metricKey: 'savedJobs',
      },
      {
        id: 'step-review',
        title: '人工审核与决策',
        stage: '审核阶段',
        actor: 'user',
        summary: '看画面听台词判断是否通过；不达标则回流修改配置或提示词。',
        instruction:
          '用户结合原片和抽帧检查画面、画风、动作连贯与声音台词：通过则选发布账号进入交付；不通过则标废片并沿返工回路调整剧情配置或提示词重做。',
        x: 380,
        y: 350,
        enabled: true,
        materialIds: ['rule-production'],
        tools: [],
        targetPage: 'daily',
        metricKey: 'reviewedJobs',
      },
      {
        id: 'step-deliver',
        title: '标题封面 · 整理复盘',
        stage: '交付复盘',
        actor: 'tool',
        summary: '拟定发布标题与封面、一键同步文件，并导入数据分析效果。',
        instruction:
          '按真实成片定稿标题与封面帧，在每日批次一键按发布账号整理原片与废片，并在数据分析板块导入作品数据复盘爆款规律，反向优化剧情配置。',
        x: 60,
        y: 350,
        enabled: true,
        materialIds: ['rule-storage', 'rule-analysis'],
        tools: ['lumi_video_title_set', 'lumi_video_cover_set'],
        targetPage: 'analytics',
        metricKey: 'reviewedJobs',
      },
    ],
    edges: [
      { id: 'e-1', from: 'step-brief', to: 'step-rules', label: '明确需求', kind: 'normal' },
      { id: 'e-2', from: 'step-rules', to: 'step-preview', label: '载入规范', kind: 'normal' },
      { id: 'e-3', from: 'step-preview', to: 'step-prompt', label: '确认剧情', kind: 'normal' },
      { id: 'e-4', from: 'step-prompt', to: 'step-quote', label: '自查通过', kind: 'normal' },
      { id: 'e-5', from: 'step-quote', to: 'step-confirm', label: '发送报价', kind: 'normal' },
      { id: 'e-6', from: 'step-confirm', to: 'step-generate', label: '用户已确认', kind: 'normal' },
      { id: 'e-7', from: 'step-generate', to: 'step-qc', label: '生成成功', kind: 'normal' },
      { id: 'e-8', from: 'step-qc', to: 'step-review', label: '收片完成', kind: 'normal' },
      { id: 'e-9', from: 'step-review', to: 'step-deliver', label: '审核通过', kind: 'normal' },
      { id: 'e-loop', from: 'step-review', to: 'step-prompt', label: '不达标返工', kind: 'loop' },
    ],
  };
}

const ACTOR_LABEL: Record<WorkflowActor, string> = {
  user: '用户',
  ai: 'AI',
  tool: '工作台',
  model: '视频模型',
};

/** Converts the active workflow graph into concise ordered instructions for AI/MCP. */
export function summarizeWorkflowForAi(graph: WorkflowGraph): string {
  const active = graph.nodes.filter((node) => node.enabled);
  const byId = new Map(active.map((node) => [node.id, node]));
  const inDegree = new Map<string, number>(active.map((node) => [node.id, 0]));
  const outgoing = new Map<string, string[]>(active.map((node) => [node.id, []]));
  const loops: string[] = [];

  for (const edge of graph.edges) {
    if (!byId.has(edge.from) || !byId.has(edge.to)) continue;
    if (edge.kind === 'loop') {
      loops.push(`${byId.get(edge.from)!.title} → ${byId.get(edge.to)!.title}${edge.label ? '（' + edge.label + '）' : ''}`);
      continue;
    }
    outgoing.get(edge.from)!.push(edge.to);
    inDegree.set(edge.to, (inDegree.get(edge.to) ?? 0) + 1);
  }

  const queue = active.filter((node) => (inDegree.get(node.id) ?? 0) === 0);
  const ordered: WorkflowNode[] = [];
  const visited = new Set<string>();
  while (queue.length) {
    const node = queue.shift()!;
    if (visited.has(node.id)) continue;
    visited.add(node.id);
    ordered.push(node);
    for (const nextId of outgoing.get(node.id) ?? []) {
      const remaining = (inDegree.get(nextId) ?? 1) - 1;
      inDegree.set(nextId, remaining);
      if (remaining <= 0 && !visited.has(nextId)) queue.push(byId.get(nextId)!);
    }
  }
  for (const node of active) {
    if (!visited.has(node.id)) ordered.push(node);
  }

  const lines = ordered.map((node, index) => {
    const refs = node.materialIds.length ? `；参考资料：${node.materialIds.join('、')}` : '';
    const detail = node.instruction.trim() || node.summary;
    return `${index + 1}. [${ACTOR_LABEL[node.actor]}] ${node.title}：${detail}${refs}`;
  });
  if (loops.length) lines.push(`返工回路：${loops.join('；')}`);
  return lines.join('\n');
}
