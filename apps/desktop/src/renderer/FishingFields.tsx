import React, { useState } from 'react';
import type { FishingBrief, EpisodeView, EpisodeAssetView, EpisodeVoiceView } from '../../../../packages/contracts/src/episodes.js';
import { fishingStories } from '../../../../packages/contracts/src/project-library.js';

export function fishingStatus(episode: EpisodeView) {
  if (episode.status === 'ready') return episode.fishing?.ending === 'gameplay' ? 'AI 段已合成' : '已合成';
  const states = episode.shots.map((s) => s.jobState);
  if (states.includes('UNKNOWN')) return '待核对原任务';
  if (states.some((s) => s && ['APPROVED', 'SENDING', 'ACCEPTED', 'RUNNING', 'SUCCEEDED'].includes(s))) return '生成或收片中';
  if (episode.status === 'failed') return '有失败镜头';
  if (episode.stages.video === 'done') return '待合成';
  if (states.includes('QUOTED')) return '已报价 · 待确认';
  if (!states.length) return '脚本草稿';
  if (episode.shots.some((s) => !s.prompt.trim())) return '待补分镜';
  return episode.shots.some(s=>s.jobState==='SAVED')?'部分已收片':'分镜草稿';
}

export function fishingCosts(episode: EpisodeView) {
  const estimate = episode.shots.reduce((sum, shot) => sum + (shot.jobState === 'QUOTED' ? shot.amountFen : 0), 0);
  const recorded = episode.shots.reduce((sum, shot) => sum + (shot.actualFen ?? 0), 0);
  return (
    [recorded ? '已收片计价 ¥' + (recorded / 100).toFixed(2) : '', estimate ? '报价 ¥' + (estimate / 100).toFixed(2) : '']
      .filter(Boolean)
      .join(' · ') || '暂无收片费用'
  );
}

type Props = { value: FishingBrief; onChange: (value: FishingBrief) => void };

function Field({
  value,
  onChange,
  name,
  title,
  placeholder,
  max = 500,
  rows = 1,
}: Props & {
  name: keyof FishingBrief;
  title: string;
  placeholder: string;
  max?: number;
  rows?: number;
}) {
  const common = {
    value: value[name],
    maxLength: max,
    placeholder,
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => onChange({ ...value, [name]: e.target.value }),
  };
  return (
    <label className="ep-field">
      <span>{title}</span>
      {rows > 1 ? <textarea rows={rows} {...common} /> : <input {...common} />}
    </label>
  );
}

export function FishingFields({ serial, ...props }: Props & { serial: boolean }) {
  const { value: b, onChange } = props;
  return (
    <>
      <div className="ep-row-2">
        <label className="ep-field">
          剧情模板
          <select value={b.storyId} onChange={(e) => onChange({ ...b, storyId: e.target.value as FishingBrief['storyId'] })}>
            {fishingStories.map((s) => (
              <option key={s.id} value={s.id}>
                {s.title}
              </option>
            ))}
          </select>
        </label>
        <label className="ep-field">
          结尾方式
          <select value={b.ending} onChange={(e) => onChange({ ...b, ending: e.target.value as FishingBrief['ending'] })}>
            <option value="story">剧情收尾</option>
            <option value="gameplay">接游戏实机</option>
          </select>
        </label>
        <Field {...props} title="素材编号" name="code" placeholder="如 DY-001-A" max={48} />
        <Field {...props} title="创意标签" name="tags" placeholder="如巨物、搞笑、实验" max={100} />
      </div>
      {serial && (
        <div className="fish-serial">
          <Field {...props} title="上集留下" name="previous" placeholder="首集可以留空" />
          <Field {...props} title="本集解答" name="payoff" placeholder="哪个动作让观众恍然大悟" />
          <Field {...props} title="下集线索" name="next" placeholder="可选，一个物件或新误会" />
        </div>
      )}
      <p className="fish-hint">
        {b.ending === 'gameplay'
          ? '在「合成与导出」补录屏与剪辑信息。分镜只填 AI 段，实机另剪。'
          : '让最后一个动作回答开头的问题。无需补实机。'}{' '}
        在「资产与配音」可从其他分集引用角色。
      </p>
    </>
  );
}

export function FishingHandoff(props: Props) {
  const b = props.value;
  return (
    <div className="ep-sub-block ep-form-grid fish-handoff">
      <strong>
        {b.ending === 'gameplay' ? '实机剪辑单' : '剧情收尾'} · {b.code || '待编号'}
      </strong>
      {b.ending === 'gameplay' && (
        <>
          <div className="ep-row-2">
            <Field {...props} name="recording" max={260} title="实机录屏文件名" placeholder="待补，填写真实录屏名" />
            <Field {...props} name="timeRange" max={90} title="入点与出点" placeholder="例如 00:08.5 – 00:14.0" />
          </div>
          <Field {...props} name="transition" title="切入动作与声音" placeholder="巨影掠过浮漂，接第一声线轮响。写明玩家操作和反馈。" />
          <p className="fish-hint">
            {b.recording && b.timeRange ? '已登记录屏，尚需外部剪辑。' : '待补实机。可以先保存和合成 AI 段。'}{' '}
            合成时另存剪辑单，录屏不进入模型报价。
          </p>
        </>
      )}
      <Field {...props} name="action" max={160} title="行动提示" placeholder="按已核实的实际落地入口填写" />
      <Field
        {...props}
        name="review"
        max={1600}
        rows={3}
        title="投放与复盘"
        placeholder="版本、渠道、唯一变量、3 秒留存、点击、进游、消耗和下一轮修改。无归因时留空。"
      />
    </div>
  );
}

export function FishingInherit({
  sourceId,
  episodes,
  episodeId,
  assets,
  voices,
  onSource,
  onApply,
}: {
  sourceId: string | null;
  episodes: EpisodeView[];
  episodeId: string;
  assets: EpisodeAssetView[];
  voices: EpisodeVoiceView[];
  onSource: (id: string | null) => void;
  onApply: (a: string[], v: string[], next?: string) => boolean;
}) {
  const [reuseArt, setArt] = useState(true);
  const [reuseAudio, setAudio] = useState(true);
  const [reuseNote, setNote] = useState(false);
  const [applied, setApplied] = useState(false);
  const source = episodes.find((ep) => ep.id === sourceId);
  const images = source?.assetIds.flatMap((id) => assets.filter((a) => a.assetId === id)) ?? [];
  const sounds = source?.voiceAudioIds.flatMap((id) => voices.filter((v) => v.id === id)) ?? [];
  return (
    <section className="ep-sub-block ep-form-grid fish-inherit">
      <label className="ep-field">
        从已有分集引用
        <select
          value={sourceId ?? ''}
          onChange={(e) => {
            onSource(e.target.value || null);
            setApplied(false);
            setNote(false);
          }}
        >
          <option value="">无来源 · 从零开始</option>
          {episodes
            .filter((ep) => ep.id !== episodeId)
            .map((ep) => (
              <option key={ep.id} value={ep.id}>
                {ep.episodeNo} · {ep.title}
              </option>
            ))}
        </select>
      </label>
      {source && (
        <>
          <div className="fish-hint">按来源顺序追加，可在下方逐项取消。不会带入旧台词、分镜、费用或任何生成任务。</div>
          <label className="fish-check">
            <input type="checkbox" checked={reuseArt} disabled={!images.length} onChange={(e) => setArt(e.target.checked)} />
            造型　{images.map((a) => a.displayName).join(' → ') || '无可用图'}
          </label>
          <label className="fish-check">
            <input type="checkbox" checked={reuseAudio} disabled={!sounds.length} onChange={(e) => setAudio(e.target.checked)} />
            声音　{sounds.map((v) => v.name).join(' → ') || '无可用声音'}
          </label>
          {!!images.length && (
            <div className="fish-portraits">
              {images.map((img, i) => (
                <span key={img.assetId}>
                  {img.previewUrl && <img src={img.previewUrl} alt={img.displayName + '参考图'} loading="lazy" />}图 {i + 1} ·{' '}
                  {img.displayName} {img.scaleHint}
                </span>
              ))}
            </div>
          )}
          {source.fishing?.next && (
            <label className="fish-check">
              <input type="checkbox" checked={reuseNote} onChange={(e) => setNote(e.target.checked)} />
              把线索填入「上集留下」　{source.fishing.next}
            </label>
          )}
          <div>
            <button
              className="ep-btn teal"
              type="button"
              disabled={!((reuseArt && images.length) || (reuseAudio && sounds.length) || reuseNote)}
              onClick={() =>
                setApplied(
                  onApply(
                    reuseArt ? images.map((a) => a.assetId) : [],
                    reuseAudio ? sounds.map((v) => v.id) : [],
                    reuseNote ? source.fishing?.next : undefined,
                  ),
                )
              }
            >
              引用所选内容
            </button>
            {applied && <span>　请核对本集内容后保存</span>}
          </div>
        </>
      )}
    </section>
  );
}
