import type { WorkflowGraph, WorkflowNode } from './workflow-graph.js';

export const fishingGuide = [
  '钓鱼：巨物猎手。每次显式指定项目 fishing-hunter，先读当前项目的 rule-workflow、所选剧情和自定义要求。',
  '在当前对话接题、写稿和改稿。你负责新故事、分镜和模型提示词，用户看稿并给意见。工作台保存完整读本、镜头和生成记录。不要让用户填表或去界面改稿。',
  '六套主配置。追钓断竿王 fish-king，每集更换出海理由，放话甩竿后切游戏画面，悬赏和鱼名属于剧情设定。多人接力 fish-launch。歌曲改编 fish-miracle，像《烂奇迹》先按原曲改钓鱼唱词，再逐句对镜、卡副歌和尾音，缺曲时标待定。写实荒诞 fish-weigh 包含反钓人、拔湖塞、潜水艇。写实鱼梗 fish-test 用生活难题和第三个答案。彩漫社会喜剧 fish-school 包含请假与反收费。其余编号保留给旧集和参考。',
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
      title: '对话确定今天拍什么',
      actor: 'user',
      stage: '选题',
      summary: '用户说方向，AI 读取对应结构、画风与往集。',
      instruction: '按用户说的方向选追钓断竿王、多人接力、歌曲改编、写实荒诞、写实鱼梗或彩漫社会喜剧。先读本项目的剧情主线、提示词框架及验收要求。歌曲先定选段和改词。',
      materialIds: ['fish-king', 'fish-launch', 'fish-miracle', 'fish-weigh', 'fish-test', 'fish-school', 'rule-workflow'],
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
        '核对历史分集与本批差异。按本次需求给出不同故事。断竿王系列先定这次谁让主角吃亏、为何非追它不可和结尾谁改口，读上集线索，保留独立开场。歌曲改编先定选段、钓鱼唱词和逐句画面。双鱼测试以情感或生活梗为题，先说如何判输赢，再让钓手给出第三个答案。每条只讲一个钓鱼矛盾。仅换人名或场景的方案合并，选题阶段到此停止。',
      materialIds: ['fish-ideas', 'fish-king', 'fish-launch', 'fish-miracle', 'fish-weigh', 'fish-plug', 'fish-hard', 'fish-test', 'fish-school', 'fish-deal', 'fish-relay', 'fish-turn', 'fish-family', 'fish-lab'],
      tools: ['lumi_episodes_list', 'lumi_material_read'],
      targetPage: 'library',
    },
    {
      id: 'fish-pick',
      title: '写完整故事，在对话中改稿',
      actor: 'ai',
      stage: '剧本',
      summary: '把故事和分镜发回对话，按反馈改同一集，工作台同步看稿。',
      instruction:
        '用户要求做一条时由 AI 写入读本和分镜。改稿先读原集，保留未改字段，用原集 ID 更新并回读，已生成的原片不得覆盖。实机版列出所需录屏和入出点，未验证时留空并标待补，不虚构玩法。',
      materialIds: ['rule-production', 'fish-footage'],
      targetPage: 'episodes',
      tools: ['lumi_episodes_list', 'lumi_episode_upsert'],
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
      summary: '按原任务收片，核对文件，把结果与路径发回对话。',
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
