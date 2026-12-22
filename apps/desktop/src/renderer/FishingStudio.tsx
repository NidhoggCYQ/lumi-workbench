import React, { useEffect, useState } from 'react';
import { FISHING_PROJECT_ID, fishingStories, type FishingStoryId } from '../../../../packages/contracts/src/project-library.js';
import type { EpisodeView, FishingBrief } from '../../../../packages/contracts/src/episodes.js';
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
  next: string;
  storyId: FishingStoryId;
  ending: FishingBrief['ending'];
  seriesMode: 'serial' | 'standalone';
};

const models: Record<FishingStoryId, { sample: string; hook: string; turn: string; beats: string[] }> = {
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

export function FishingStart({
  episodes,
  active,
  onSelect,
  onRead,
  onIdeas,
}: {
  episodes: EpisodeView[];
  active: FishingStoryId;
  onSelect: (id: FishingStoryId) => void;
  onRead: (id: string) => void;
  onIdeas: () => void;
}) {
  return (
    <section className="fish-start" aria-label="钓鱼创作台">
      <div className="fish-banner">
        <div>
          <strong>今天，谁上钩？</strong>
          <p>选一种讲法，先写故事，再决定最后一竿交给谁。</p>
          <div className="fish-links">
            <button type="button" onClick={onIdeas}>
              批量选题
            </button>
            <button type="button" onClick={() => onRead('rule-workflow')}>
              制作指南
            </button>
            <button type="button" onClick={() => onRead('fish-footage')}>
              实机索引
            </button>
          </div>
        </div>
        <svg viewBox="0 0 320 142" aria-hidden="true" fill="none">
          <g stroke="#86cfcd" opacity=".6">
            <path d="M0 88 Q30 72 60 86 T121 87 T182 85 T243 85 T320 88" />
            <path d="M20 94 Q50 78 80 92 T141 93 T202 91 T263 91 T340 94" />
          </g>
          <path d="M112 0V50 Q112 76 128 96 T117 112 L121 115" stroke="#ffd195" strokeWidth="2" />
          <g transform="translate(112 50) rotate(-12)">
            <rect x="-2" y="-20" width="4" height="42" rx="2" fill="#fff2d5" />
            <ellipse rx="7" ry="14" fill="#ffb571" />
            <path d="M-7 0H7Q7 14 0 14Q-7 14-7 0" fill="#fff" />
          </g>
          <ellipse cx="113" cy="62" rx="33" ry="5" stroke="#d4fafa" />
          <ellipse cx="113" cy="62" rx="63" ry="10" stroke="#91d4d6" strokeDasharray="90 12 23 15" />
          <path d="M116 142 Q155 117 199 119 Q272 84 341 125V160H106Z" fill="#206481" stroke="#79cacf" />
          <path d="M206 128 Q231 106 265 117 Q250 138 206 128" fill="#ffd092" />
          <circle cx="234" cy="122" r="8.5" fill="#123246" />
          <circle cx="237" cy="119" r="2" fill="white" />
          <g stroke="#74c5c8">
            <circle cx="67" cy="113" r="7" />
            <circle cx="87" cy="99" r="3" />
            <path d="M279 111q18 13 2 26m10-24q18 13 2 26" />
          </g>
        </svg>
      </div>
      <div className="fish-choices">
        {fishingStories.map((s, i) => (
          <div key={s.id} className={'fish-choice' + (s.id === active ? ' chosen' : '')}>
            <button type="button" className="fish-template" onClick={() => onSelect(s.id)}>
              <small>{['剧情整活', '剧情整活', '拟人连载', '实验选题'][i]}</small>
              <strong>
                {s.title}
                <Icon name="plus" size={16} />
              </strong>
              <span>{s.summary}</span>
            </button>
            <button className="fish-reference" type="button" onClick={() => onRead(s.id)}>
              查看剧本示例
            </button>
          </div>
        ))}
      </div>
      <div className="fish-row-heading">
        <h3>我的分集</h3>
        <span>{episodes.length} 个故事</span>
      </div>
    </section>
  );
}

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
  const [storyId, setStory] = useState(template);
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
                setStory(e.target.value as FishingStoryId);
                setSample(false);
                setWithShots(false);
                setMode(e.target.value === 'fish-family' ? 'serial' : 'standalone');
              }}
            >
              {fishingStories.map((s) => (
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
  const [counts, setCounts] = useState([6, 3, 1]);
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
    '剧情整活 ' + counts[0] + ' 条（连锁升级、情绪反转），鱼家连载 ' + counts[1] + ' 条，自由实验 ' + counts[2] + ' 条。',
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
          <div className="fish-alloc">
            {['剧情整活', '鱼家连载', '自由实验'].map((label, i) => (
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
            附上当前工作流和四种模板写法，供未连接工作台的 AI 阅读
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
