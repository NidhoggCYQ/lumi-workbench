import { z } from 'zod';
import { WorkspaceId } from './workspace.js';

export const WorkflowActor = z.enum(['user', 'ai', 'tool', 'model']);
export type WorkflowActor = z.infer<typeof WorkflowActor>;

export const WorkflowTargetPage = z.enum([
  '',
  'chat',
  'canvas',
  'library',
  'episodes',
  'daily',
  'analytics',
  'billing',
  'settings',
  'tasks',
  'review',
]);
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
          '用户在对话里说明本次想做的剧情方向、视频条数、出场角色与特殊要求（例如是否算作指定日期、大型物体追是否增加非常规高能创意条数）。信息不足时由 AI 一次性澄清。',
        x: 60,
        y: 60,
        enabled: true,
        materialIds: [],
        tools: [],
        targetPage: 'chat',
        metricKey: '',
      },
      {
        id: 'step-rules',
        title: '读剧情规则与角色要求',
        stage: '策划阶段',
        actor: 'ai',
        summary: '读取当前项目的剧情配置、规范与各角色最新可编辑要求。',
        instruction:
          '先调用工具读取当前项目所选剧情配置、制作要求、提示词编写规范与各出场角色参考图的最新角色要求（含身高、外观、声线与台词白名单），不凭记忆沿用旧规则。',
        x: 380,
        y: 60,
        enabled: true,
        materialIds: ['rule-video-prompt', 'rule-production', 'baseline-rules', 'guga', 'leina'],
        tools: ['lumi_material_read', 'lumi_context_read', 'lumi_assets_search'],
        targetPage: 'library',
        metricKey: '',
      },
      {
        id: 'step-preview',
        title: '剧情预览与确认',
        stage: '策划阶段',
        actor: 'ai',
        summary: '输出逐条大纲、角色分工、分支与弹性时长，等用户拍板。',
        instruction:
          '按选定剧情模板给出清晰预览：场景、出场角色与分工、关键动作分支、6—12字简短活人标题方向（凡应项目须围绕凡应角色铠/蕾娜/逻华或凡应角色+咕嘎，尽量不单写咕嘎）与弹性整数时长，查重避开历史已做题材；等用户确认后再动笔写完整提示词。',
        x: 700,
        y: 60,
        enabled: true,
        materialIds: ['tool-replace', 'door-reveal', 'milk-tea-prank', 'mischief', 'giant-chase', 'guga-singing'],
        tools: ['lumi_story_draft'],
        targetPage: 'chat',
        metricKey: '',
      },
      {
        id: 'step-ref-image',
        title: '实物查证与@图3生图',
        stage: '素材阶段',
        actor: 'ai',
        summary: '大型机械与超大型巨物先查证结构，生成实拍图导入@图3。',
        instruction:
          '涉及工具替换大型机械或大型物体追超大型巨物时，先查证现实世界真实结构与外观，生成现实手机实拍风参考图并保存到自定义参考图目录，调用 lumi_reference_import 导入作为 @图3；不涉及外部大物体的剧情直接跳过本步。',
        x: 1020,
        y: 60,
        enabled: true,
        materialIds: ['tool-replace', 'giant-chase'],
        tools: ['lumi_reference_import'],
        targetPage: 'library',
        metricKey: '',
      },
      {
        id: 'step-prompt',
        title: '写纯提示词与两轮自查',
        stage: '创作阶段',
        actor: 'ai',
        summary: '按新版精简框架写纯提示词，完成物理连贯与人味两轮自查。',
        instruction:
          '严格对齐 @图1/@图2/按需@图3 与 roles 顺序，直接用纯画面动作写清变身发光与背后掏道具，台词去 AI 味情绪鲜活；自查防悬浮、防多杯、防碾压、完全出画、深没膝盖与角色声线台词白名单。',
        x: 1020,
        y: 320,
        enabled: true,
        materialIds: ['rule-video-prompt'],
        tools: [],
        targetPage: 'canvas',
        metricKey: '',
      },
      {
        id: 'step-quote',
        title: '简短标题与正式报价',
        stage: '报价阶段',
        actor: 'tool',
        summary: '配好 6—12 字活人发布标题并按官方价目生成逐条与整批报价。',
        instruction:
          '调用 lumi_video_models 核对 Wan 3.0 / HappyWan · 480p 单价，再调用 lumi_quote_create 提交纯提示词与 6—12 字简短口语发布标题 publishTitle（凡应项目须围绕出场凡应角色或凡应角色+咕嘎、尽量不单写咕嘎，严禁冗长复述），按需传 batchDate/batchNo/newBatch 区分同日多批次（如 M月D日-HappyWan-2），把逐条金额和合计发给用户。',
        x: 700,
        y: 320,
        enabled: true,
        materialIds: ['rule-storage'],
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
          '安全底线：AI 绝不能替用户确认费用。必须等用户在对话里明确回复确认（可指定部分条目），工具核对报价号、条目和金额无误后才写入批准并放行生成。',
        x: 380,
        y: 320,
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
        x: 60,
        y: 320,
        enabled: true,
        materialIds: [],
        tools: ['lumi_video_status'],
        targetPage: 'tasks',
        metricKey: 'activeJobs',
      },
      {
        id: 'step-qc',
        title: '自动收片与归档',
        stage: '收片阶段',
        actor: 'tool',
        summary: '生成成功立即下载校验 SHA 并按目录规则存盘，AI 无需逐帧分析。',
        instruction:
          '自动下载成片并按“M月D日-模型（同日第2批起加 -2、-3）/ 剧情类别 / 原片、废片”归档命名；AI 无需逐帧分析视频，确认落盘即可进入信息同步。',
        x: 60,
        y: 580,
        enabled: true,
        materialIds: ['rule-storage'],
        tools: [],
        targetPage: 'review',
        metricKey: 'savedJobs',
      },
      {
        id: 'step-cover',
        title: '同步标题与 N-封面.jpg',
        stage: '交付同步',
        actor: 'ai',
        summary: '确认 6—12 字简短活人标题与序号封面同步齐全后直接交付。',
        instruction:
          '确认全部成片已落盘并同步好信息：缺标题时调用 lumi_video_title_set 补齐 6—12 字简短口语标题（凡应项目围绕凡应角色或凡应角色+咕嘎、尽量不单写咕嘎），调用 lumi_video_cover_set 生成 <序号>-封面.jpg（如 1-封面.jpg）；AI 无需逐帧分析视频，信息同步完即可直接交付。',
        x: 380,
        y: 580,
        enabled: true,
        materialIds: ['rule-storage'],
        tools: ['lumi_video_title_set', 'lumi_video_cover_set'],
        targetPage: 'daily',
        metricKey: 'savedJobs',
      },
      {
        id: 'step-review',
        title: '人工审核 · 同步与复盘',
        stage: '审核复盘',
        actor: 'user',
        summary: '看画面听声线决策通过或标废，一键同步文件并复盘数据分析。',
        instruction:
          '用户在每日批次按与文件夹一致的 1-*** 序号核对画面与声音台词：通过则选发布账号并一键更新同步原片与封面；不通过则标废片沿返工回路修改配置或提示词重做；后续导入数据分析复盘爆款规律。',
        x: 700,
        y: 580,
        enabled: true,
        materialIds: ['rule-production', 'rule-analysis'],
        tools: [],
        targetPage: 'daily',
        metricKey: 'reviewedJobs',
      },
    ],
    edges: [
      { id: 'e-1', from: 'step-brief', to: 'step-rules', label: '明确需求', kind: 'normal' },
      { id: 'e-2', from: 'step-rules', to: 'step-preview', label: '载入规范', kind: 'normal' },
      { id: 'e-3', from: 'step-preview', to: 'step-ref-image', label: '确认剧情', kind: 'normal' },
      { id: 'e-4', from: 'step-ref-image', to: 'step-prompt', label: '参考图就绪', kind: 'normal' },
      { id: 'e-5', from: 'step-prompt', to: 'step-quote', label: '自查通过', kind: 'normal' },
      { id: 'e-6', from: 'step-quote', to: 'step-confirm', label: '发送报价', kind: 'normal' },
      { id: 'e-7', from: 'step-confirm', to: 'step-generate', label: '用户已确认', kind: 'normal' },
      { id: 'e-8', from: 'step-generate', to: 'step-qc', label: '生成成功', kind: 'normal' },
      { id: 'e-9', from: 'step-qc', to: 'step-cover', label: '收片完成', kind: 'normal' },
      { id: 'e-10', from: 'step-cover', to: 'step-review', label: '封面就绪', kind: 'normal' },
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
export function workflowOrder(graph: WorkflowGraph) {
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

  return { ordered, loops };
}

export function summarizeWorkflowForAi(graph: WorkflowGraph): string {
  const { ordered, loops } = workflowOrder(graph);
  const lines = ordered.map((node, index) => {
    const refs = node.materialIds.length ? `；参考资料：${node.materialIds.join('、')}` : '';
    const detail = node.instruction.trim() || node.summary;
    return `${index + 1}. [${ACTOR_LABEL[node.actor]}] ${node.title}：${detail}${refs}`;
  });
  if (loops.length) lines.push(`返工回路：${loops.join('；')}`);
  return lines.join('\n');
}
