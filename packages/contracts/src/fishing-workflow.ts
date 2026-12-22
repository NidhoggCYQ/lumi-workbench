import type { WorkflowGraph, WorkflowNode } from './workflow-graph.js';

export const fishingGuide = [
  '钓鱼：巨物猎手。每次显式指定项目 fishing-hunter，先读当前项目的 rule-workflow、所选剧情和自定义要求。',
  '选题、分集草稿、报价和付费生成是不同阶段。只要点子就停在候选表，不提前建集。只保存用户选中的分集。',
  '可用 lumi_episodes_list 核对往集、声音与资产。写入时用 lumi_episode_upsert，fishing.storyId 记录模板，ending 区分剧情收尾和实机衔接。',
  '实机只填在 fishing 的录屏与剪辑说明字段里，shots 只收需要 AI 生成的镜头。报价只针对明确选中且同模型的内容。',
  '实际付费必须由用户核实报价后明确确认金额及范围，不能代签。结果不明查原任务，不重发。回看前不标合格。',
].join('\n');

type Step = Pick<WorkflowNode, 'id' | 'title' | 'actor' | 'stage' | 'summary' | 'instruction' | 'targetPage' | 'materialIds'> &
  Partial<Pick<WorkflowNode, 'tools' | 'metricKey'>>;

export function fishingWorkflow(): WorkflowGraph {
  const stages: Step[] = [
    {
      id: 'fish-brief',
      title: '确定故事方向',
      actor: 'user',
      stage: '选题',
      summary: '这次想让观众猜什么？选整活、连载或实验。',
      instruction: '确认本次要点子、剧本、分集还是报价。读工作流和游戏证据。已有要求直接沿用，没有实机也能选题。不要预设所有片都做连载。',
      materialIds: ['baseline-rules', 'rule-workflow', 'fish-footage'],
      tools: ['lumi_guide', 'lumi_material_read'],
      targetPage: 'library',
    },
    {
      id: 'fish-ideas',
      title: '批量选题与去重',
      actor: 'ai',
      stage: '选题',
      summary: '比对上次故事，列出第一眼、误判、证据、揭晓和结尾。',
      instruction:
        '核对历史分集与本批差异。默认十条时六条整活、三条鱼家故事、一条实验，接受自定义。每条只讲一个钓鱼矛盾。仅换人名或场景的方案合并，选题阶段到此停止。',
      materialIds: ['fish-ideas', 'fish-relay', 'fish-turn', 'fish-family', 'fish-lab'],
      tools: ['lumi_episodes_list', 'lumi_material_read'],
      targetPage: 'library',
    },
    {
      id: 'fish-pick',
      title: '选故事与结尾',
      actor: 'user',
      stage: '剧本',
      summary: '选中才写入分集。剧情自己收尾，或把最后一次操作留给实机。',
      instruction:
        '只为入选故事建草稿，填模板、独立或连载、结尾、首帧、观众预判和揭晓。实机版列出所需录屏和入出点，未验证时留空并标待补，不虚构玩法。',
      materialIds: ['rule-production', 'fish-footage'],
      targetPage: 'episodes',
      tools: ['lumi_episode_upsert'],
    },
    {
      id: 'fish-cast',
      title: '核对角色与声音',
      actor: 'ai',
      stage: '剧本',
      summary: '可跨系列引用资产，造型和声音按出场顺序核对。',
      instruction:
        '仅使用本项目明确选中的角色参考。连载写出上集问题和本集解答，台词不解释前情。保留参考音频顺序。Wan 3.0 不沿用多音频参考。不要复制历史任务与报价。',
      materialIds: ['fish-cast'],
      targetPage: 'episodes',
      tools: ['lumi_episodes_list'],
    },
    {
      id: 'fish-shot',
      title: '镜头拆解与自查',
      actor: 'ai',
      stage: '分镜',
      summary: '每镜一个动作，记录首尾姿态、竿线方向和声音。',
      instruction:
        '依模型能力填写真实秒数。连续动作先核对空间、支点、拉力和视线。读本中保留字幕与后期剪辑说明，实机镜头不可放进生成清单。只需剧本或分镜时停在这里。',
      materialIds: ['rule-video-prompt', 'rule-production'],
      targetPage: 'episodes',
      tools: ['lumi_episode_upsert'],
    },
    {
      id: 'fish-quote',
      title: '核对选中镜头',
      actor: 'tool',
      stage: '报价',
      summary: '先按模型拆批，列出分集、秒数、参考素材和金额。',
      instruction:
        '只在需要报价时对选中的分集或单镜报价。无选中项不报价。核对清单、总额、镜头数、模型、参考顺序和实机排除情况。生成前停下等用户确认。',
      materialIds: ['rule-workflow'],
      targetPage: 'episodes',
      metricKey: 'pendingQuotes',
      tools: ['lumi_episode_quote'],
    },
    {
      id: 'fish-approval',
      title: '确认对应报价',
      actor: 'user',
      stage: '报价',
      summary: '确认具体范围和金额。脚本定稿不等于同意扣费。',
      instruction:
        '用户未明确确认绝不提交。确认只覆盖对应报价、条目和金额。改动模型、提示词、用图、声音或时长要重报。原请求状态不明时仅查状态。',
      materialIds: ['rule-workflow'],
      targetPage: 'episodes',
      tools: ['lumi_quote_confirm'],
    },
    {
      id: 'fish-receive',
      title: '收片与核对',
      actor: 'tool',
      stage: '审核',
      summary: '跟踪原任务。逐镜检查动作、口型、视线和鱼线。',
      instruction:
        '生成任务只跟踪原编号。成功后核实本地文件，状态不明保留原记录。没有看过和听过的片子标待审核。返工只选失败镜头并重新报价确认。',
      materialIds: ['rule-storage', 'rule-production'],
      targetPage: 'tasks',
      metricKey: 'activeJobs',
      tools: ['lumi_video_status'],
    },
    {
      id: 'fish-finish',
      title: '核实两种结尾',
      actor: 'user',
      stage: '剪辑',
      summary: '剧情版核对笑点，实机版交接录屏、切点与游戏操作。',
      instruction: '确认干净版和字幕版。实机版只合成 AI 段，按剪辑单在外部接真实操作，核实落地入口后再人工交付。不自动发布。',
      materialIds: ['fish-footage', 'rule-storage'],
      targetPage: 'episodes',
      metricKey: 'savedJobs',
      tools: ['lumi_episode_compose'],
    },
    {
      id: 'fish-review',
      title: '复盘与下一轮',
      actor: 'ai',
      stage: '复盘',
      summary: '先看观众留下来没有，再看实际点击和进游。',
      instruction:
        '按编号匹配版本、消耗和渠道。一次对照一个变量。留存与归因分开，缺失留空。把可复用角色和新反转提为候选，等用户选择再写分集。',
      materialIds: ['rule-analysis', 'fish-ideas'],
      targetPage: 'analytics',
    },
  ];
  return {
    version: 1,
    nodes: stages.map((step, i) => ({
      enabled: true,
      metricKey: '',
      tools: [],
      ...step,
      x: 58 + (i < 5 ? i : 9 - i) * 330,
      y: i < 5 ? 58 : 308,
    })),
    edges: [
      ...stages.slice(1).map((s, i) => ({
        id: 'fish-edge-' + i,
        from: stages[i]!.id,
        to: s.id,
        label: '',
        kind: 'normal' as const,
      })),
      { id: 'fish-loop', from: 'fish-review', to: 'fish-ideas', label: '下一轮', kind: 'loop' },
    ],
  };
}
