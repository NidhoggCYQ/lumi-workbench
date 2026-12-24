import React, { useState } from 'react';
import { fishingStories, type FishingStoryId } from '../../../../packages/contracts/src/project-library.js';
import { isRemix, storyGroups, type ReferenceId } from '../../../../packages/contracts/src/fishing-remix.js';
import type { EpisodeView } from '../../../../packages/contracts/src/episodes.js';
import { fishingStatus } from './FishingFields.js';
import { Icon } from './ui.js';

type PrivateRefs = { frames: Record<string, string>; stats: Partial<Record<ReferenceId, { plays: number; likes: number }>> };
declare const __LUMI_FISH_LOCAL__: PrivateRefs | null;
const local: PrivateRefs | null = typeof __LUMI_FISH_LOCAL__ === 'undefined' ? null : __LUMI_FISH_LOCAL__;

type Reference = {
  title: string;
  short: string;
  type: string;
  copy: string;
  length: string;
  cover: string;
  beats: [string, string, string, string, string][];
};
export const references: Record<ReferenceId, Reference> = {
  'fish-weigh': {
    title: '一竿 300 斤，谁钓谁？',
    short: '鱼反钓人',
    type: '身份倒过来',
    length: '19 秒',
    cover: 'F01-13.25',
    copy: '三百斤没错，加起来的却是两个钓手。',
    beats: [
      ['0–5.2 秒', '重复一个数字', '冰湖两头的钓手一齐喊出三百斤。', '给观众一项能记住、能核验的承诺。', 'F01-1.75'],
      ['5.2–9.6 秒', '先让人起疑', '水下，两只钩子连在一起。', '给一半答案，让观众抢先发现不对劲。', 'F01-6.75'],
      ['9.6–12.8 秒', '钓手落水', '两人同时飞向水里。', '同一根线、同一个用力方向，反转谁在发力。', 'F01-10.75'],
      ['12.8–19 秒', '鱼来算账', '鱼王给两人称重，140 加 160 刚好 300。', '最后让观众自己算出来，少说一句解释。', 'F01-15.98'],
    ],
  },
  'fish-plug': {
    title: '拔个塞子，湖没了',
    short: '湖底塞子',
    type: '日常动作放大',
    length: '19 秒',
    cover: 'F02-5.2',
    copy: '答应换水，真把湖当水槽放干了。',
    beats: [
      ['0–5 秒', '说句大话', '老人嫌水臭，年轻人说自己能换水。', '先从随口一句要求开始。', 'F02-0.8'],
      ['5–9.5 秒', '把湖当家电', '水下竟然有一只巨大的排水塞。', '让日常物件在不该出现的地方出现。', 'F02-5.2'],
      ['9.5–14 秒', '真的放干了', '湖水退光，巨鲶留在泥地。', '让观众看到承诺兑现的代价。', 'F02-13.3'],
      ['14–19 秒', '用小瓶补救', '追问新水，年轻人掏出一小瓶喂鱼。', '收尾用最小的东西解决最大的问题。', 'F02-17.8'],
    ],
  },
  'fish-hard': {
    title: '钓鱼佬钓出潜水艇',
    short: '钓出潜艇',
    type: '大话按字面兑现',
    length: '22 秒',
    cover: 'F03-10.3',
    copy: '非要带走硬货，钢铁大家伙真来了。',
    beats: [
      ['0–8.5 秒', '死也不回去', '凌晨三点还在坚持，要钓个几百斤的硬货。', '只取一个有双重意思的词，尽快把大话说完。', 'F03-0.5'],
      ['8.5–11 秒', '真够硬的', '水中浮起一艘钢铁潜艇。', '视觉答案要符合原话，又出人意料。', 'F03-10.3'],
      ['11–15.6 秒', '先跑的是他', '说不走的老人第一个扔下鱼竿跑了。', '把立场翻过来，让动作说话。', 'F03-13.3'],
      ['15.6–22.2 秒', '再坑一个', '搭档刚夸完装备就被探照灯照住。', '第二人犯同样的错，给一个更短的反应。', 'F03-21.3'],
    ],
  },
  'fish-test': {
    title: '两条鱼测他更喜欢谁',
    short: '双鱼测试',
    type: '二选一的第三个答案',
    length: '24 秒',
    cover: 'F04-0.5',
    copy: '说好看谁就是喜欢谁，他两眼各看一边。',
    beats: [
      ['0–5.3 秒', '偷偷约好', '两条鱼分站蚯蚓两侧，准备同时跳。', '用一句常见的感情问题开场，让人想押答案。', 'F04-0.5'],
      ['5.3–10.8 秒', '定个判法', '先看向谁，就说明喜欢谁。', '观众要能一眼判断输赢。选看谁、救谁、回谁，只留一条规则。', 'F04-9.85'],
      ['10.8–18 秒', '让钓手蒙在鼓里', '鱼在倒数，钓手还在抱怨不咬钩。', '让岸上人先做个能解释结尾的小动作。', 'F04-11.8'],
      ['18–20.1 秒', '同时起跳', '两条鱼交叉跃过水面，飞向左右。', '左右位置要清楚，给钓手半拍反应。', 'F04-19.2'],
      ['20.1–24.2 秒', '答案不在题里', '两只眼睛各看一边，谁都没输。', '第三个答案还得符合规则，结尾别再加解释。', 'F04-20.5'],
    ],
  },
  'fish-school': {
    title: '全校上钩，拍照请假',
    short: '全校上钩',
    type: '带头的人也跟风',
    length: '15 秒',
    cover: 'F05-8.7',
    copy: '拍张上钩照就能请假，班主任也来排队。',
    beats: [
      ['0–4 秒', '反常要求', '小鱼急着让钓手拍照留证。', '先给古怪要求，晚一拍说理由。', 'F05-0.6'],
      ['4–6.2 秒', '好用的借口', '照片一发到班级群，假就批了。', '借一个熟悉的规矩，给观众看它真能用。', 'F05-5.8'],
      ['6.2–9.1 秒', '大家照做', '同学排队要合照。', '一次成功，立刻扩大到一群人。', 'F05-8.7'],
      ['9.1–15.1 秒', '老师也要', '老师先把人喝住，又让钓手给自己拍得惨一点。', '最该阻止的人反而要求更过分，笑点就在这一步。', 'F05-14.5'],
    ],
  },
  'fish-deal': {
    title: '鱼点黄焖鸡，反收钱',
    short: '鱼点餐',
    type: '赚的全被收回去',
    length: '19 秒',
    cover: 'F06-5.2',
    copy: '鱼点菜，钓手赚钱，最后鱼当上房东。',
    beats: [
      [
        '0–9 秒',
        '让鱼自己选',
        '钓手真去问鱼吃什么，鱼连辣度都指定了。',
        '从一句随口的建议起步，再用一个很具体的要求让玩笑成真。',
        'F06-5.2',
      ],
      ['9–13 秒', '忘了最初目的', '赚了八万八，却一条鱼也没钓到。', '先让他觉得赚到了，把原来的目标丢了。', 'F06-11.7'],
      ['13–19 秒', '一笔抵消', '鱼收走同额摊位费，最后反过来钓人。', '首尾同一笔账，最后用身份互换盖章。', 'F06-18.2'],
    ],
  },
  'fish-launch': {
    title: '钓鱼：巨物猎手启动！',
    short: '启动',
    type: '多人接力',
    length: '33 秒',
    cover: local?.frames['F07-0.17'] ? 'F07-0.17' : 'F07-4',
    copy: '先看清四间浮屋，再看每一竿怎么影响隔壁。',
    beats: [
      [
        '0–4.7 秒',
        '先把牛吹出去',
        '抱着大鱼炫耀，画面里还藏着一个戴潜水镜的人。',
        '先给一个够夸张的赌注，再把最后的谜底藏进背景。',
        'F07-4',
      ],
      [
        '4.7–10.5 秒',
        '把麻烦泼过去',
        '一记鱼尾把水泼到隔壁。被淋的人不服气，也举起鱼竿。',
        '下一个人要有非出手不可的理由。沿水花方向切镜。',
        'F07-5.37',
      ],
      [
        '10.5–13.1 秒',
        '越吹越小',
        '架势很足，提上来的却是一条小蓝鱼。小鱼又飞向第三个人。',
        '给观众半秒看清大小差。出糗的道具接着往下传。',
        'F07-12.42',
      ],
      [
        '13.1–20.6 秒',
        '让场面失控',
        '眼镜男接招，冰面被拉开，飞起的碎冰砸向最后一个人。',
        '同样是扬竿，这次改变整个场地。碎冰飞出画再切。',
        'F07-19.35',
      ],
      [
        '20.6–25.4 秒',
        '交代最后一人',
        '终于看清戴潜水镜的人。原来最后一个房间就是水箱。',
        '第一镜的奇怪细节终于有了答案，别再介绍新人。',
        'F07-22.3',
      ],
      ['25.4–28.1 秒', '喊完就跳', '游戏名和“启动”跟着入水动作一起出现。', '把品牌放进一句能喊出口的台词，动作不要停。', 'F07-27.69'],
      [
        '28.1–33.3 秒',
        '让巨物睁眼',
        '水下巨眼露出来，人突然显得很小。',
        '沿同一条线把镜头送进水底，留一件熟悉的东西做大小对照。',
        'F07-31.85',
      ],
    ],
  },
  'fish-miracle': {
    title: '钓鱼佬有自己的烂奇迹',
    short: '烂奇迹',
    type: '歌曲改编',
    length: '25 秒',
    cover: 'F08-19.47',
    copy: '把原曲改成钓鱼唱词，逐句落画面，副歌让鱼群改变态度。',
    beats: [
      ['0–3.1 秒', '砸了鱼的饭局', '鱼饵落下来，搅黄了三条鱼的一顿饭。', '先让观众站在鱼这边，第一眼就知道谁吃亏了。', 'F08-1.4'],
      ['3.1–5.3 秒', '立刻报复', '鱼尾拍出大浪，把岸边的钓鱼佬掀翻。', '用一个干脆的动作出气，音乐在这里落重拍。', 'F08-3.33'],
      ['5.3–10 秒', '追到岸上', '镜头扫过空网、空桶。忙活半天，钩上只有草。', '让镜头跟着鱼去看人，先出笑点，再让人心软。', 'F08-6.6'],
      [
        '10–14.8 秒',
        '鱼也心软了',
        '满满的装备对着空空的鱼桶。鱼群眼泪汪汪。',
        '用两个同框物件证明“努力了却没得到”。让观众看见停手的那一刻。',
        'F08-13.63',
      ],
      [
        '14.8–19.7 秒',
        '送一场好运',
        '想象泡泡说出愿望，鱼群把发光的金钩送给钓手。',
        '把证据对应的缺憾补上。用动作交代，不需要鱼开口。',
        'F08-19.47',
      ],
      [
        '19.7–24.8 秒',
        '回报再翻倍',
        '钓手连竿上鱼，拉远才发现身后已经堆满了鱼。',
        '先满足一个小愿望，再用全景告诉观众，鱼群帮过头了。',
        'F08-23.33',
      ],
    ],
  },
};

// The launch profile compares the source staging with the fishing adaptation.
export function LaunchReferences() {
  const frames = local?.frames;
  const stills = [
    ['W06-1', '气球、长队和海上豪宅'],
    ['W06-16', '奖励是一整间房'],
    ['F07-0.17', '同一排浮屋，四种处境'],
  ] as const;
  const illustrated = stills.every(([key]) => frames?.[key]);
  return (
    <div className="fr-references">
      <figure className="fr-launch-reference">
        {illustrated && (
          <div className="fr-launch-stills">
            {stills.map(([key, alt]) => (
              <img key={key} alt={alt} src={frames?.[key]} draggable={false} />
            ))}
          </div>
        )}
        <figcaption>
          <strong>画风参考 · 《疯狂水世界》</strong>
          <span>夸张道具和海上建筑把规则演给观众看。射破气球，奖品就是一间房。</span>
          <strong>钓鱼改编 · 《钓鱼：巨物猎手启动》</strong>
          <span>同一排浮屋从金色浴缸排到淹水的玻璃舱。第一眼就能发现最右边的人不对劲。</span>
        </figcaption>
      </figure>
    </div>
  );
}

export function Still({ id, frame, alt = '' }: { id: ReferenceId; frame?: string; alt?: string }) {
  const src = local?.frames[frame ?? references[id].cover];
  if (src) return <img className="rx-still" draggable={false} alt={alt} src={src} />;
  return (
    <svg className="rx-still rx-art" viewBox="0 0 330 280" fill="none" aria-hidden="true">
      <path d="M0 193Q112 165 190 191T356 182V304H0" fill="#071523" opacity=".45" />
      <path d="M111 218q51-90 131-47l56-41-7 71-41-15q-48 65-139 32" fill="currentColor" opacity=".8" />
      <path
        d="M27 239q95-25 178-2t145-1M40 256q74-16 151 1t155 0M69 132 211 46q38-11 60 4v69"
        stroke="currentColor"
        strokeWidth="3"
        strokeLinecap="round"
      />
      <circle cx="141" cy="205" r="5" fill="#172130" />
      <path d="M271 119q-16 20-23-3l10 4" stroke="currentColor" strokeWidth="4" />
      <circle cx="203" cy="96" r="45" fill="currentColor" opacity=".35" />
    </svg>
  );
}

function Metrics({ id }: { id: ReferenceId }) {
  const stat = local?.stats[id];
  if (!stat) return null;
  return (
    <div
      className="rx-metrics"
      title={'历史样本 · 播放 ' + stat.plays.toLocaleString('zh-CN') + ' · 点赞 ' + stat.likes.toLocaleString('zh-CN')}
    >
      <span>
        <svg viewBox="0 0 16 16" aria-hidden="true">
          <path d="M4 2.5 13 8l-9 5.5Z" />
        </svg>
        {(stat.plays / 10000).toFixed(2)} 万播放
      </span>
      <span>
        <svg viewBox="0 0 16 16" aria-hidden="true">
          <path d="M8 14 2 8Q-1 4 3 2.4 6 1.4 8 4q2-2.6 5-1.6Q17 4 14 8Z" />
        </svg>
        {stat.likes.toLocaleString('zh-CN')} 赞
      </span>
    </div>
  );
}

export function ReferenceBreakdown({ id }: { id: ReferenceId }) {
  const data = references[id];
  const [active, setActive] = useState(0);
  const beat = data.beats[active]!;
  return (
    <div className={'rx-breakdown ' + id}>
      <div className={'rx-screen ' + (!['fish-launch', 'fish-miracle', 'fish-test'].includes(id) ? 'rx-wide' : '')}>
        <Still id={id} frame={beat[4]} alt={beat[1]} />
        <span>
          {local?.frames[beat[4]] ? '原片画面' : '结构示意'}　{beat[0]}
        </span>
      </div>
      <div className="rx-guide">
        <div className="rx-original">
          <div>
            <h3>{data.title}</h3>
            <Metrics id={id} />
          </div>
          <span>{data.length}</span>
        </div>
        <ol className="rx-beats">
          {data.beats.map(([time, heading, desc, hint, frame], i) => (
            <li key={time}>
              <button type="button" aria-pressed={active === i} onClick={() => setActive(i)}>
                <span>{time}</span>
                <strong>{heading}</strong>
                <span>{desc}</span>
              </button>
            </li>
          ))}
        </ol>
        <div className="rx-hint" aria-live="polite">
          <strong>写新片时</strong>
          {beat[3]}
        </div>
      </div>
    </div>
  );
}

type Select = (id: FishingStoryId, reference?: boolean) => void;
export function FishingStart({ onSelect, onRead, onIdeas }: { onSelect: Select; onRead: (id: string) => void; onIdeas: () => void }) {
  const [route, setRoute] = useState(0);
  const group = storyGroups[route]!;
  return (
    <section className="rx-start" aria-label="钓鱼创作台">
      <div className="rx-head rx-home-title">
        <nav className="rx-group-nav" aria-label="剧情类别">
          {storyGroups.map((opt, i) => (
            <button key={opt.key} type="button" aria-pressed={route === i} onClick={() => setRoute(i)}>
              {opt.name}
            </button>
          ))}
        </nav>
        <div className="rx-actions">
          {group.key === 'show' && (
            <button type="button" className="rx-btn" onClick={() => onSelect('fish-king')}>
              追钓断竿王
            </button>
          )}
          <button className="rx-btn" onClick={onIdeas}>
            <Icon name="copy" size={15} />
            批量选题
          </button>
          <button className="rx-btn" onClick={() => onRead('rule-workflow')}>
            <Icon name="library" size={15} />
            制作指南
          </button>
        </div>
      </div>
      <div className={'rx-picks rx-picks-' + group.key} aria-label={group.name}>
        {group.ids.map((id) => {
          const data = references[id];
          return (
            <article className={'rx-poster ' + id} key={id}>
              <Still id={id} alt={data.short} />
              <div className="rx-poster-body">
                <div className="rx-kind">
                  {data.type}
                  <i />
                  {data.length}
                </div>
                <h2>{data.title}</h2>
                <Metrics id={id} />
                <p>{data.copy}</p>
                <div className="rx-actions">
                  <button
                    type="button"
                    className="rx-btn rx-gold rx-use"
                    aria-label={'用《' + data.short + '》写新故事'}
                    onClick={() => onSelect(id)}
                  >
                    <Icon name="edit" size={15} />
                    用这套写
                  </button>
                  <button
                    type="button"
                    className="rx-link rx-learn"
                    aria-label={'看《' + data.short + '》原片拆解'}
                    onClick={() => onSelect(id, true)}
                  >
                    看原片拆解
                    <Icon name="chevron" size={14} />
                  </button>
                </div>
              </div>
            </article>
          );
        })}
      </div>
      <div className="rx-more">
        <span>自由起稿</span>
        {fishingStories
          .filter((s) => !isRemix(s.id))
          .map((s, i) => (
            <button type="button" className="fish-template rx-more-item" title={s.summary} key={s.id} onClick={() => onSelect(s.id)}>
              <Icon name={(['workflow', 'refresh', 'chat', 'canvas'] as const)[i]!} size={15} />
              {s.title}
            </button>
          ))}
        <button className="rx-link rx-end" type="button" onClick={() => onRead('fish-footage')}>
          实机索引
          <Icon name="chevron" size={14} />
        </button>
      </div>
    </section>
  );
}

type RowsProps = {
  episodes: EpisodeView[];
  selected: Set<string>;
  onToggle: (id: string) => void;
  onOpen: (id: string) => void;
  onAll: () => void;
  all: boolean;
  pending: number;
  busy: boolean;
  onAssets: () => void;
  onAdd: () => void;
  onCompile: () => void;
  onQuote: () => void;
};
export function FishingRows({
  episodes,
  selected,
  onToggle,
  onOpen,
  onAll,
  all,
  pending,
  busy,
  onAssets,
  onAdd,
  onCompile,
  onQuote,
}: RowsProps) {
  return (
    <section className="rx-projects">
      <div className="rx-head">
        <h2>
          我的分集 <small>{episodes.length}</small>
        </h2>
        <div className="rx-actions">
          <button className="rx-link" type="button" onClick={onAssets}>
            <Icon name="image" size={15} />
            角色与配音
          </button>
          <button className="rx-btn" type="button" onClick={onAdd} disabled={busy}>
            <Icon name="plus" size={15} />
            新建空白分集
          </button>
        </div>
      </div>
      {!episodes.length ? (
        <div className="rx-empty">
          <Icon name="film" size={26} />
          <div>
            <strong>还没有分集</strong>
            <p>先试试上方的「用这套写」。保存后，故事和分镜会一起出现在这里。</p>
          </div>
        </div>
      ) : (
        <div className="rx-slate">
          {selected.size > 0 && (
            <div className="rx-batch">
              <span>已选 {selected.size} 集</span>
              <button className="rx-btn" disabled={busy || selected.size < 2} onClick={onCompile}>
                合并所选 AI 片段
              </button>
              <button className="rx-btn rx-gold" disabled={busy || !selected.size} onClick={onQuote}>
                查看报价 · 已选 {selected.size} 集
              </button>
            </div>
          )}
          <div className="rx-list-row rx-labels">
            <label>
              <input type="checkbox" aria-label="全选待制作分集" disabled={!pending && !selected.size} checked={all} onChange={onAll} />
            </label>
            <span>集数</span>
            <span>故事</span>
            <span className="rx-route">拍法</span>
            <span>分镜 / 时长</span>
            <span>状态</span>
            <span />
          </div>
          {episodes.map((ep) => {
            const seconds = ep.shots.reduce((sum, s) => sum + s.durationSeconds, 0);
            const checked = selected.has(ep.id);
            const how = fishingStories.find((s) => s.id === ep.fishing?.storyId);
            const label = how && how.id !== 'fish-king' && isRemix(how.id) ? references[how.id].type : (how?.title ?? '自由创作');
            const saved = ep.shots.filter((s) => s.jobState === 'SAVED').length;
            return (
              <article
                key={ep.id}
                className={'rx-list-row ep-card ' + ep.status + (checked ? ' selected' : '')}
                onClick={() => onOpen(ep.id)}
              >
                <label className="ep-card-check" onClick={(e) => e.stopPropagation()}>
                  <input type="checkbox" aria-label={'选择第 ' + ep.episodeNo + ' 集'} checked={checked} onChange={() => onToggle(ep.id)} />
                </label>
                <span className="rx-no">{String(ep.episodeNo).padStart(2, '0')}</span>
                <div className="rx-story-title">
                  <h4 className="ep-card-title">
                    <button type="button" className="rx-edit-title" title={ep.title}>
                      {ep.title}
                    </button>
                  </h4>
                  <p>{ep.openingLine || ep.summary || '等待补充故事'}</p>
                </div>
                <span className="rx-route">
                  {label}
                  {ep.seriesMode === 'serial' && <small>系列连载</small>}
                </span>
                <span>
                  {ep.shots.length
                    ? ep.shots.length + ' 镜 · ' + (ep.composedDurationSec ? Math.round(ep.composedDurationSec) : seconds) + ' 秒'
                    : '未分镜'}
                  {saved > 0 && (
                    <small>
                      已收片 {saved}/{ep.shots.length}
                    </small>
                  )}
                </span>
                <span className="rx-stage">
                  {fishingStatus(ep)}
                  {ep.fishing?.ending === 'gameplay' && (
                    <small>{ep.fishing.recording && ep.fishing.timeRange ? '实机待剪辑' : '待补实机'}</small>
                  )}
                </span>
                <button className="rx-link" type="button" aria-label={'编辑分集 ' + ep.title}>
                  继续编辑
                  <Icon name="chevron" size={14} />
                </button>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
