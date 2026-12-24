import React, { useEffect, useState } from 'react';
import { FISHING_PROJECT_ID, fishingStories, type FishingStoryId } from '../../../../packages/contracts/src/project-library.js';
import { isRemix, type RemixId } from '../../../../packages/contracts/src/fishing-remix.js';
import type { EpisodeView, EpisodeSubtitleLine, FishingBrief } from '../../../../packages/contracts/src/episodes.js';
import { fishingExample, type ExampleShot } from '../../../../packages/contracts/src/fishing-examples.js';
import { summarizeWorkflowForAi } from '../../../../packages/contracts/src/workflow-graph.js';
import { Icon, type Material } from './ui.js';

export type NewFishingEpisode = {
  title: string;
  scriptText: string;
  summary: string;
  openingLine: string;
  shots: ExampleShot[];
  transition: string;
  subtitles?: EpisodeSubtitleLine[];
  tags?: string;
  next: string;
  storyId: FishingStoryId;
  ending: FishingBrief['ending'];
  seriesMode: 'serial' | 'standalone';
};

const models: Record<Exclude<FishingStoryId, RemixId>, { sample: string; hook: string; turn: string; beats: string[] }> = {
  'fish-relay': {
    sample: '钓鱼怎么还带叫家长的？',
    hook: '板凳被拖向水边，鞋底犁出两条泥沟。',
    turn: '岸上十个人拔河，水下小鱼回头叫妈妈。',
    beats: ['开场异常', '第一次接力', '第二次升级', '水下揭晓', '最后的动作'],
  },
  'fish-turn': {
    sample: '它给了我最后一竿',
    hook: '大鱼气鼓鼓地咬住黑漂，却盯着旁边的空凳。',
    turn: '一张旧照片让大鱼松开黑漂，去轻触短竿的红漂。',
    beats: ['谁的东西被碰了', '准备怎样报复', '哪件证据改变了判断', '反向动作', '回报'],
  },
  'fish-family': {
    sample: '战利品',
    hook: '小鱼把一枚亮片挂上墙，最后一根线却还绷着。',
    turn: '鱼妈刚问完线那头是谁，整面墙就被拖走了。',
    beats: ['不看上集也能懂的麻烦', '角色想藏什么', '暴露的细节', '本集的解答', '可选伏笔'],
  },
  'fish-lab': {
    sample: '失物招领处的夜班',
    hook: '固定监控视角，鱼竿一根根从水里退回岸上。',
    turn: '最后一根还带着一个睡着的钓鱼佬。',
    beats: ['这次只测什么', '首帧 A 与 B', '共用动作', '共用结尾', '要比较的指标'],
  },
};

export function FishingDraft({
  template,
  episodes,
  busy,
  onClose,
  onCreate,
}: {
  template: FishingStoryId;
  episodes: EpisodeView[];
  busy: boolean;
  onClose: () => void;
  onCreate: (value: NewFishingEpisode) => void;
}) {
  const [storyId, setStory] = useState<keyof typeof models>(isRemix(template) ? 'fish-relay' : template);
  const [title, setTitle] = useState('');
  const [sample, setSample] = useState(false);
  const [withShots, setWithShots] = useState(false);
  const [mode, setMode] = useState<'serial' | 'standalone'>(template === 'fish-family' ? 'serial' : 'standalone');
  const [ending, setEnding] = useState<FishingBrief['ending']>('story');
  const [source, setSource] = useState('');
  const [error, setError] = useState('');
  const example = fishingExample(source, ending);
  const m = {
    ...models[storyId],
    sample: example.sample || models[storyId].sample,
    hook: example.hook || models[storyId].hook,
    turn: example.turn || models[storyId].turn,
  };
  const name = title.trim() || (sample ? m.sample : '');
  const repeated = name && episodes.some((ep) => ep.title.trim() === name);
  useEffect(() => {
    let alive = true;
    setSource('');
    setError('');
    window.lumi
      .call('material', { projectId: FISHING_PROJECT_ID, id: storyId })
      .then((v: Material) => {
        if (alive) setSource(v.text ?? '');
      })
      .catch(() => {
        if (alive) setError('读取模板失败，请检查项目资料。');
      });
    return () => {
      alive = false;
    };
  }, [storyId]);
  return (
    <div className="modal-backdrop ep-modal-backdrop">
      <form
        role="dialog"
        aria-label="新建钓鱼分集"
        aria-modal="true"
        className="fish-dialog"
        onSubmit={(e) => {
          e.preventDefault();
          if (!name || !source || busy) return;
          onCreate({
            title: name,
            storyId,
            seriesMode: mode,
            ending,
            summary: sample ? m.turn : '',
            openingLine: sample ? m.hook : '',
            shots: sample && withShots ? example.shots : [],
            transition: sample ? example.transition : '',
            next: sample && mode === 'serial' ? example.next : '',
            scriptText: sample
              ? example.script ||
                [m.hook, m.turn, ending === 'gameplay' ? '实机衔接　补录屏与操作结果。' : '剧情收尾　补最后一个动作。'].join('\n')
              : m.beats.map((b) => '【' + b + '】').join('\n'),
          });
        }}
      >
        <header>
          <h2>新建钓鱼分集</h2>
          <button type="button" className="icon-button" aria-label="取消新建" onClick={onClose} disabled={busy}>
            <Icon name="close" />
          </button>
        </header>
        <div className="ep-form-grid">
          <label className="ep-field">
            剧情模板
            <select
              value={storyId}
              onChange={(e) => {
                setStory(e.target.value as keyof typeof models);
                setSample(false);
                setWithShots(false);
                setMode(e.target.value === 'fish-family' ? 'serial' : 'standalone');
              }}
            >
              {fishingStories
                .filter((s) => !isRemix(s.id))
                .map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.title}
                  </option>
                ))}
            </select>
          </label>
          <details className="fish-source">
            <summary>查看当前模板与写法</summary>
            <pre>{source || error || '正在读取…'}</pre>
          </details>
          <label className="ep-field">
            分集标题
            <input autoFocus value={title} onChange={(e) => setTitle(e.target.value)} maxLength={80} placeholder={m.sample} />
          </label>
          <label className="fish-check">
            <input
              type="checkbox"
              checked={sample}
              onChange={(e) => {
                setSample(e.target.checked);
                setWithShots(false);
              }}
            />
            用示例「{m.sample}」起稿
          </label>
          <div className="ep-row-2">
            <label className="ep-field">
              叙事方式
              <select value={mode} onChange={(e) => setMode(e.target.value as typeof mode)}>
                <option value="standalone">独立短片</option>
                <option value="serial">系列连载</option>
              </select>
            </label>
            <label className="ep-field">
              结尾方式
              <select value={ending} onChange={(e) => setEnding(e.target.value as typeof ending)}>
                <option value="story">剧情收尾</option>
                <option value="gameplay">接游戏实机</option>
              </select>
            </label>
          </div>
          <div className="fish-hint">{sample ? m.hook + ' ' + m.turn : m.beats.join(' → ')}</div>
          {sample && !!example.shots.length && (
            <label className="fish-check">
              <input type="checkbox" checked={withShots} onChange={(e) => setWithShots(e.target.checked)} />
              同时带入 {example.shots.length} 段 AI 分镜草稿（约 {example.shots.reduce((n, s) => n + s.durationSeconds, 0)} 秒）
            </label>
          )}
          {sample && example.invalid && (
            <p className="ep-alert error">模板中的分镜格式或长度有误。本次只带入故事梗概，请检查模板的示例行。</p>
          )}
          {sample && ending === 'gameplay' && example.transition && <span className="fish-hint">实机另剪　{example.transition}</span>}
          {repeated && <div className="ep-alert error">已有同名分集。若是对照版本，建议在标题后加上版本号。</div>}
          {error && <div className="ep-alert error">{error}</div>}
          <footer>
            <span>仅保存草稿，不报价、不生成</span>
            <button className="ep-btn coral" type="submit" disabled={busy || !name || !source}>
              创建草稿
            </button>
          </footer>
        </div>
      </form>
    </div>
  );
}

export function FishingIdeas({ episodes, onClose }: { episodes: EpisodeView[]; onClose: () => void }) {
  const [topic, setTopic] = useState('鱼线突然绷紧');
  const [counts, setCounts] = useState([10, 0, 0]);
  const [kingOnly, setKingOnly] = useState(false);
  const [includeHistory, setHistory] = useState(false);
  const [withRules, setRules] = useState(false);
  const [content, setContent] = useState('');
  const [readError, setReadError] = useState('');
  useEffect(() => {
    setContent('');
    setReadError('');
    let live = true;
    if (withRules)
      void (async () => {
        const projectId = FISHING_PROJECT_ID;
        const { graph } = await window.lumi.call('workflowGraph', { projectId });
        const notes = ['项目当前工作流', summarizeWorkflowForAi(graph)];
        const selected = ['baseline-rules', 'fish-ideas', ...fishingStories.map((t) => t.id)];
        for (const id of selected) {
          if (!live) return;
          const item: Material = await window.lumi.call('material', { projectId, id });
          const guidelines = (item.text ?? '').split('## 可带入分集的示例')[0];
          notes.push('参考资料　' + item.title, guidelines ?? '');
        }
        if (live) setContent(notes.join('\n\n'));
      })().catch(() => {
        if (live) setReadError('工作流或模板读取失败，取消勾选可只复制选题需求。');
      });
    return () => {
      live = false;
    };
  }, [withRules]);
  const [msg, setMsg] = useState('');
  const total = counts.reduce((a, b) => a + b, 0);
  const brief = [
    '在噜咪工作台「钓鱼：巨物猎手」（fishing-hunter）项目，围绕“' + topic.trim() + '”构思 ' + total + ' 条选题。',
    'AI 整活剧情 ' +
      counts[0] +
      (kingOnly ? ' 条（全部为追钓断竿王），荒诞脑洞反转 ' : ' 条（《启动》多人接力 ' +
      Math.ceil(counts[0]! / 2) +
      ' 条，《烂奇迹》歌曲改编 ' +
      Math.floor(counts[0]! / 2) +
      ' 条），荒诞脑洞反转 ') +
      counts[1] +
      ' 条，鱼拟人搞笑 ' +
      counts[2] +
      ' 条。',
    ...(counts[0] && kingOnly ? [
      '使用 fish-king。沿用同一条断竿王，每条换一个非出海不可的理由。交代利益冲突、誓言、画风切点和回应开场的结果。区分剧情设定和实机演示。',
    ] : counts[0]
      ? [
          '《启动》用 fish-launch，让海上全景先交代同一条规矩，前两竿建立预期，第三竿打破预期，最后看全景里发生了什么。《烂奇迹》用 fish-miracle，用整首歌的钓鱼改词推进剧情。列出原曲选段、唱词、逐句画面、重拍和尾音，未定曲标待定。',
          '优先改变冲突、比较方式和最终回报。参考片只借节奏和因果，不重复原片人物和台词。',
        ]
      : []),
    ...(counts[1] ? ['荒诞反转可选鱼反钓人、湖底塞子、钓出潜艇。把一句口头禅按字面拍出来，不能只是换大鱼。'] : []),
    ...(counts[2]
      ? ['鱼拟人分写实生活梗、彩漫社会喜剧。跟风和交易都是彩漫分支。每条先给一句生活梗，再写两个预期答案和意外结果。至少一条用双鱼测试。']
      : []),
    '画风和是否连载另列。换画风或鱼种不算新梗。每个梗给一版能独立看懂的故事。',
    '如已接入工作台，先用 lumi_guide、lumi_material_read 读取本项目当前工作流、模板、选题与去重规则，如可用再核对 lumi_episodes_list。没有连接请说明依据。',
    '每条用一行写标题、第一眼、观众误判、决定性证据、揭晓、钓鱼动作、可选收尾、与历史差别和制作难点。只换人名或地点的相同因果合并。',
    '先推荐两条值得试拍的并说明依据。只给候选，不要写入、报价或生成。',
    ...(includeHistory
      ? [
          '近期分集仅作去重参考。',
          ...episodes
            .slice()
            .sort((a, b) => b.createdAt - a.createdAt)
            .slice(0, 12)
            .map((e) => e.title + ' / ' + e.summary),
        ]
      : []),
    ...(withRules && content ? ['以下为参考资料，按开头的数量与范围给候选，不执行生产步骤。', content] : []),
  ].join('\n');
  return (
    <div className="modal-backdrop ep-modal-backdrop">
      <div className="fish-dialog" role="dialog" aria-label="批量选题" aria-modal="true">
        <header>
          <h2>批量选题</h2>
          <button className="icon-button" aria-label="关闭选题" onClick={onClose}>
            <Icon name="close" />
          </button>
        </header>
        <div className="ep-form-grid" onChange={() => setMsg('')}>
          <label className="ep-field">
            本轮钓鱼动作或冲突
            <input maxLength={120} value={topic} onChange={(e) => setTopic(e.target.value)} />
          </label>
          <div>
            <div className="rx-actions">
              <button type="button" className="rx-btn" aria-pressed={kingOnly} onClick={() => { setKingOnly(true); setCounts([10, 0, 0]); }}>
                追钓断竿王
              </button>
              <button type="button" className="rx-btn" onClick={() => { setKingOnly(false); setCounts([10, 0, 0]); }}>
                只做整活
              </button>
              <button type="button" className="rx-btn" onClick={() => { setKingOnly(false); setCounts([4, 3, 3]); }}>
                混合选题
              </button>
            </div>
          </div>
          <div className="fish-alloc">
            {['AI 整活剧情', '荒诞脑洞反转', '鱼拟人搞笑'].map((label, i) => (
              <label className="ep-field" key={i}>
                {label}
                <input
                  type="number"
                  min="0"
                  max="50"
                  value={counts[i]}
                  onChange={(e) =>
                    setCounts(counts.map((v, j) => (j === i ? Math.max(0, Math.min(50, Math.floor(Number(e.target.value)))) : v)))
                  }
                />
              </label>
            ))}
          </div>
          <label className="fish-check">
            <input type="checkbox" checked={includeHistory} onChange={(e) => setHistory(e.target.checked)} />
            附上最近 12 集的标题和摘要，供去重对照
          </label>
          <label className="fish-check">
            <input type="checkbox" checked={withRules} onChange={(e) => setRules(e.target.checked)} />
            附上当前工作流和三类剧情写法，供未连接工作台的 AI 阅读
          </label>
          {withRules && (
            <p className="fish-hint">{readError || (!content ? '正在本地读取…' : '含当前自定义文本，复制前请检查下方内容。')}</p>
          )}
          <textarea className="fish-copy" aria-label="选题需求" value={brief} readOnly rows={8} />
          <footer>
            <span>{msg || '复制后交给外部 AI，本页不发送数据。'}</span>
            <button
              className="ep-btn teal"
              disabled={!topic.trim() || !total || (withRules && !content)}
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(brief);
                  setMsg('已复制选题需求');
                } catch {
                  setMsg('请在上方文本框全选并复制。');
                }
              }}
            >
              复制 {total} 条选题需求
            </button>
          </footer>
        </div>
      </div>
    </div>
  );
}
