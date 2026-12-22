import React, { useState } from 'react';
import type { EpisodeView } from '../../../../packages/contracts/src/episodes.js';
import { fishingProfiles } from '../../../../packages/contracts/src/fishing-remix.js';
import { fishingStories } from '../../../../packages/contracts/src/project-library.js';
import { fishingStatus } from './FishingFields.js';
import { Still, references, LaunchReferences } from './FishingPicks.js';
import { Icon, dateTime } from './ui.js';

function minutes(seconds: number) {
  return Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0');
}

function Script({ episode }: { episode: EpisodeView }) {
  const raw = episode.scriptText.trim();
  const parts = raw.split(/^【读本】\s*$/m);
  const main = parts.length === 2 ? parts[1]!.split(/^【[^】]+】\s*$/m)[0]!.trim() : raw;
  const text = main || episode.summary || episode.openingLine || '正在等这集的剧情稿。';
  return (
    <div className="fr-copy">
      {text.split(/\r?\n/).filter((s) => s.trim()).map((s, i) => {
        if (/^【[^】]+】$/.test(s.trim())) return <h3 key={i}>{s}</h3>;
        return <p key={i} className={/^\s*[「“]/.test(s) ? 'fr-line' : ''}>{s}</p>;
      })}
      {raw && raw !== main && (
        <details><summary>查看完整原稿与制作备注</summary><p>{raw}</p></details>
      )}
    </div>
  );
}

function Shots({ episode, records }: { episode: EpisodeView; records: boolean }) {
  let elapsed = 0;
  const state: Record<string, string> = {
    SAVED: '已收片', APPROVED: '已确认', SENDING: '提交中', ACCEPTED: '已受理', RUNNING: '生成中',
    SUCCEEDED: '待收片', FAILED: '失败', UNKNOWN: '待核对', QUOTED: '已报价', CANCELLED: '已取消',
  };
  return <div className="fr-copy fr-shots">
    {records && <div className="fr-meta">
      <b>{episode.modelId === 'happywan' ? 'HappyWan' : 'Wan 3.0'}</b>
      <span>已收片 {episode.shots.filter(s => s.jobState === 'SAVED').length} / {episode.shots.length}</span>
      <span>更新于 {dateTime(episode.updatedAt)}</span>
      {episode.composedPath && <p>合成文件　{episode.composedPath}</p>}
      {episode.composedSubtitledPath && <p>字幕版　{episode.composedSubtitledPath}</p>}
    </div>}
    {!episode.shots.length && <p>暂无分镜记录</p>}
    {episode.shots.map((shot) => {
      const start = elapsed;
      elapsed += shot.durationSeconds;
      const end = elapsed;
      const lines = episode.subtitles.filter(s => s.startSec >= start && s.startSec < end);
      const status = shot.jobState ? state[shot.jobState] ?? shot.jobState : shot.quoteId ? '已关联报价' : '未提交';
      return <section className="fr-shot" key={shot.id}>
        <div><b>{String(shot.shotNo).padStart(2, '0')}</b><small>{minutes(start)} – {minutes(end)}</small></div>
        <div><h3>{shot.title}</h3>
          {records ? <>
            <p>{status}{shot.jobId && '　·　任务 ' + shot.jobId}{shot.actualFen != null && '　·　实际费用 ¥' + (shot.actualFen / 100).toFixed(2)}</p>
            {shot.filePath && <p>{shot.filePath}</p>}
            {shot.errorMessage && <p>{shot.errorMessage}</p>}
          </> : <>
            {lines.map(s => <p key={s.id} className="fr-line">{s.speaker && s.speaker + '　'}{s.text}</p>)}
            <p>{shot.prompt || '待补画面'}</p>
          </>}
        </div>
      </section>;
    })}
    {episode.fishing?.ending === 'gameplay' && <p>接游戏实机　{[episode.fishing.recording, episode.fishing.timeRange, episode.fishing.transition].filter(Boolean).join(' · ') || '录屏待补'}</p>}
  </div>;
}

export function FishingReader({ episodes, refresh, read }: {
  episodes: EpisodeView[]; refresh: () => void; read: (id: string) => void;
}) {
  const [active, setActive] = useState('');
  const [tab, setTab] = useState(0);
  const list = [...episodes].sort((a, b) => b.updatedAt - a.updatedAt || b.episodeNo - a.episodeNo);
  const ep = list.find(e => e.id === active) ?? list[0];
  const key = ep?.fishing?.storyId;
  const profile = fishingProfiles.find(entry => entry.references.some(ref => ref === key));
  const brief = fishingStories.find(s => s.id === (profile?.id ?? key));
  return <div className="fr-desk">
    <header className="fr-top">
      <h2>制作记录 <small>{list.length} 集</small></h2>
      <button type="button" className="rx-link" onClick={refresh}><Icon name="refresh" size={15}/>刷新记录</button>
    </header>
    {!ep ? <div className="fr-blank">
      <h2>还没有写入分集</h2><p>在对话里告诉 AI 今天想拍什么。写入后，剧情、分镜和收片记录会出现在这里。</p>
      <button type="button" className="rx-btn" onClick={() => read('rule-workflow')}>查看制作流程</button>
    </div> : <div className="fr-layout">
      <nav className="fr-index" aria-label="分集记录">
        {list.map(item => <button key={item.id} type="button" aria-pressed={item.id === ep.id}
          onClick={() => {setActive(item.id); setTab(0);}}>
          <small>第 {String(item.episodeNo).padStart(2,'0')} 集　·　{fishingStatus(item)}</small>
          <strong>{item.title}</strong>
          <span>{item.shots.length} 镜　{item.shots.reduce((sum,s) => sum + s.durationSeconds,0)} 秒</span>
        </button>)}
      </nav>
      <article className="fr-page" key={ep.id}>
        <div className="fr-header">
          <div className="fr-meta">
            <span>第 {String(ep.episodeNo).padStart(2,'0')} 集</span>
            {brief && <button className="rx-link" type="button" onClick={() => read(brief.id)}>{brief.title}<Icon name="chevron" size={13}/></button>}
            <span>{ep.seriesMode === 'serial' ? '系列连载' : '独立短片'}</span>
          </div>
          <h1>{ep.title}</h1>
          <nav aria-label="稿件内容">{['完整剧情','分镜 ' + ep.shots.length,'制作进度'].map((title, i) =>
            <button key={i} type="button" aria-pressed={tab === i} onClick={() => setTab(i)}>{title}</button>)}</nav>
        </div>
        {tab === 0 ? <Script episode={ep}/> : <Shots episode={ep} records={tab === 2}/>}
      </article>
    </div>}
  </div>;
}

export function FishingBriefs({ open }: { open: (id: string) => void }) {
  return <div className="fr-profiles">
    {fishingProfiles.map((profile, i) => {
      const item = fishingStories.find(s => s.id === profile.id)!;
      return <button type="button" key={item.id} className="fr-profile" onClick={() => open(item.id)}>
        <Still id={profile.id}/>
        <span>
          <strong><small>0{i+1}</small>{item.title}</strong>
          <span>{item.summary}</span>
          <small>参考　{profile.examples}</small>
        </span>
        <Icon name="chevron" size={17}/>
      </button>;
    })}
  </div>;
}

export function BriefReferences({ id }: { id: string }) {
  const profile = fishingProfiles.find(f => f.id === id);
  if (!profile) return null;
  if (id === 'fish-launch') return <LaunchReferences />;
  return <div className="fr-references">{profile.references.map(ref =>
    <figure key={ref}><Still id={ref}/><figcaption>{references[ref].title}</figcaption></figure>
  )}</div>;
}
