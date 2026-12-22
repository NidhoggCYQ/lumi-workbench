import React, { useEffect, useState } from 'react';
import type {
  EpisodeAssetView,
  EpisodeShotView,
  EpisodeSubtitleLine,
  EpisodeView,
  EpisodeVoiceView,
} from '../../../../packages/contracts/src/episodes.js';
import { fishingStories } from '../../../../packages/contracts/src/project-library.js';
import { FishingFields, FishingHandoff, FishingInherit, fishingStatus, fishingCosts } from './FishingFields.js';
import { Icon } from './ui.js';

type Props = {
  projectId: string;
  episode: EpisodeView;
  episodes:EpisodeView[];
  assets: EpisodeAssetView[];
  voices: EpisodeVoiceView[];
  onClose: () => void;
  onSaved: (ep: EpisodeView) => void;
  onDeleted: () => void;
  onRequestQuote: (episodeIds: string[], shotFilter?: { episodeId: string; shotId: string }[], modelId?: 'happywan' | 'wan-3.0', saved?:EpisodeView) => Promise<void>;
};

type DetailTab = 'script' | 'assets' | 'shots' | 'compose';

function fmtDuration(sec: number | null | undefined) {
  if (!sec || sec <= 0) return '--:--';
  const m = Math.floor(sec / 60);
  const s = Math.round(sec % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

function fmtYuan(fen: number) {
  return '¥' + (fen / 100).toFixed(2);
}

const SHOT_STATE_TEXT: Record<string, string> = {
  QUOTED: '已报价待确认',
  APPROVED: '已批准待提交',
  SENDING: '提交中',
  ACCEPTED: '平台排队中',
  RUNNING: '生成中',
  SUCCEEDED: '待收片',
  SAVED: '已成片',
  FAILED: '生成失败',
  REJECTED: '提交被拒',
  UNKNOWN: '结果待核对',
};

export function EpisodeDetailModal({
  projectId,
  episode,
  episodes,
  assets,
  voices,
  onClose,
  onSaved,
  onDeleted,
  onRequestQuote,
}: Props) {
  const [fishing, setFishing] = useState(episode.fishing);
  const [sourceId, setSource] = useState(episode.linkedPrevEpisodeId);
  const [tab, setTab] = useState<DetailTab>('script');
  const [episodeNo, setEpisodeNo] = useState(episode.episodeNo);
  const [title, setTitle] = useState(episode.title);
  const [openingLine, setOpeningLine] = useState(episode.openingLine);
  const [summary, setSummary] = useState(episode.summary);
  const [seriesMode, setSeriesMode] = useState<'standalone' | 'serial'>(episode.seriesMode);
  const [modelId, setModelId] = useState<'happywan' | 'wan-3.0'>(episode.modelId);
  const [scriptText, setScriptText] = useState(episode.scriptText);
  const [assetIds, setAssetIds] = useState<string[]>(episode.assetIds);
  const [voiceAudioIds, setVoiceAudioIds] = useState<string[]>(
    episode.voiceAudioIds?.length ? episode.voiceAudioIds : episode.voiceAudioId ? [episode.voiceAudioId] : [],
  );
  const [shots, setShots] = useState<EpisodeShotView[]>(episode.shots);
  const [subtitles, setSubtitles] = useState<EpisodeSubtitleLine[]>(episode.subtitles);
  const [burnSubtitles, setBurnSubtitles] = useState(true);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const [voicePreviewUrl, setVoicePreviewUrl] = useState<string | null>(null);
  const [composeStamp, setComposeStamp] = useState(0);
  const [selectedShots, setSelectedShots] = useState<string[]>([]);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [confirmClose, setConfirmClose] = useState(false);
  const changed = Boolean(
    fishing &&
    (episodeNo !== episode.episodeNo ||
      title !== episode.title ||
      openingLine !== episode.openingLine ||
      summary !== episode.summary ||
      seriesMode !== episode.seriesMode ||
      modelId !== episode.modelId ||
      scriptText !== episode.scriptText ||
      sourceId !== episode.linkedPrevEpisodeId ||
      JSON.stringify([assetIds, voiceAudioIds, shots, subtitles, fishing]) !==
        JSON.stringify([episode.assetIds, episode.voiceAudioIds, episode.shots, episode.subtitles, episode.fishing])),
  );
  function closeEditor() {
    setConfirmDelete(false);
    if (changed) setConfirmClose(true);
    else onClose();
  }

  useEffect(() => {
    setFishing(episode.fishing);
    setSource(episode.linkedPrevEpisodeId);
    setEpisodeNo(episode.episodeNo);
    setTitle(episode.title);
    setOpeningLine(episode.openingLine);
    setSummary(episode.summary);
    setSeriesMode(episode.seriesMode);
    setModelId(episode.modelId);
    setScriptText(episode.scriptText);
    setAssetIds(episode.assetIds);
    setVoiceAudioIds(
      episode.voiceAudioIds?.length ? episode.voiceAudioIds : episode.voiceAudioId ? [episode.voiceAudioId] : [],
    );
    setShots(episode.shots);
    setSubtitles(episode.subtitles);
  }, [episode]);

  const defaultVoice = fishing ? null : (voices.find((v) => v.isDefault) ?? null);
  const effectiveEpisodeVoices = voiceAudioIds.length ? voiceAudioIds : defaultVoice ? [defaultVoice.id] : [];
  const selectedVoiceTotalSec = voiceAudioIds.reduce(
    (sum, id) => sum + (voices.find((v) => v.id === id)?.durationSec ?? 0),
    0,
  );

  function toggleEpisodeVoice(id: string) {
    setVoiceAudioIds((prev) => {
      if (prev.includes(id)) return prev.filter((x) => x !== id);
      if (prev.length >= 5) return prev;
      return [...prev, id];
    });
  }

  function toggleShotVoice(idx: number, voiceId: string) {
    setShots((prev) =>
      prev.map((s, i) => {
        if (i !== idx) return s;
        const cur = s.voiceAudioIds ?? (s.voiceAudioId ? [s.voiceAudioId] : []);
        if (cur.includes(voiceId)) {
          const next = cur.filter((x) => x !== voiceId);
          return { ...s, voiceAudioIds: next, voiceAudioId: next[0] ?? null };
        }
        if (cur.length >= 5) return s;
        const next = [...cur, voiceId];
        return { ...s, voiceAudioIds: next, voiceAudioId: next[0] ?? null };
      }),
    );
  }

  async function save(silent = false): Promise<EpisodeView | null> {
    setBusy(true);
    setErr('');
    setMsg('');
    try {
      const saved = (await window.lumi.call('episodeUpsert', {
        projectId,
        id: episode.id,
        episodeNo,
        title: title.trim() || `第 ${episodeNo} 集`,
        openingLine: openingLine.trim(),
        summary: summary.trim(),
        seriesMode,
        ...(fishing ? { fishing, linkedPrevEpisodeId: sourceId } : {}),
        modelId,
        scriptText,
        assetIds,
        voiceAudioId: voiceAudioIds[0] ?? null,
        voiceAudioIds,
        shots: shots.map((s, idx) => ({
          id: s.id,
          shotNo: idx + 1,
          title: s.title.trim() || `镜头${idx + 1}`,
          durationSeconds: Math.max(2, Math.min(45, Math.round(Number(s.durationSeconds) || 12))),
          aspectRatio: s.aspectRatio,
          prompt: s.prompt,
          roles: s.roles,
          useEpisodeVoice: s.useEpisodeVoice,
          voiceAudioId: s.voiceAudioIds?.[0] ?? s.voiceAudioId ?? null,
          voiceAudioIds: s.voiceAudioIds ?? (s.voiceAudioId ? [s.voiceAudioId] : []),
          quoteId: s.quoteId ?? null,
          quoteItemNo: s.quoteItemNo ?? null,
          jobId: s.jobId ?? null,
        })),
        subtitles: subtitles.filter((line) => line.text.trim().length > 0),
      })) as EpisodeView;
      setConfirmClose(false);
      setConfirmDelete(false);
      onSaved(saved);
      if (!silent) setMsg('已保存本集配置');
      return saved;
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
      return null;
    } finally {
      setBusy(false);
    }
  }

  function toggleAsset(id: string) {
    setAssetIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }

  function addShot() {
    const nextNo = shots.length + 1;
    setShots((prev) => [
      ...prev,
      {
        id: 'shot-' + Date.now().toString(36) + '-' + nextNo,
        shotNo: nextNo,
        title: `镜头${nextNo}`,
        durationSeconds: 12,
        aspectRatio: '9:16',
        prompt: '',
        roles: [...assetIds],
        useEpisodeVoice: true,
        voiceAudioId: null,
        voiceAudioIds: [],
        quoteId: null,
        quoteItemNo: null,
        jobId: null,
        jobState: null,
        filePath: null,
        amountFen: 0,
        actualFen: null,
        errorCode: null,
        errorMessage: null,
      },
    ]);
  }

  function updateShot(idx: number, patch: Partial<EpisodeShotView>) {
    setShots((prev) => prev.map((s, i) => (i === idx ? { ...s, ...patch } : s)));
  }

  function removeShot(idx: number) {
    if (fishing) setSelectedShots((ids) => ids.filter((id) => id !== shots[idx]?.id));
    setShots((prev) => prev.filter((_, i) => i !== idx).map((s, i) => ({ ...s, shotNo: i + 1 })));
  }

  function toggleShotRole(idx: number, roleId: string) {
    setShots((prev) =>
      prev.map((s, i) => {
        if (i !== idx) return s;
        const exists = s.roles.includes(roleId);
        return { ...s, roles: exists ? s.roles.filter((r) => r !== roleId) : [...s.roles, roleId] };
      }),
    );
  }

  function addSubtitle(style: 'normal' | 'paren' | 'sfx' = 'normal') {
    const lastEnd = subtitles.length ? subtitles[subtitles.length - 1]!.endSec : 0;
    setSubtitles((prev) => [
      ...prev,
      {
        id: 'sub-' + Date.now().toString(36) + '-' + prev.length,
        startSec: Number(lastEnd.toFixed(1)),
        endSec: Number((lastEnd + 2.5).toFixed(1)),
        text: style === 'paren' ? '(不会啦不会啦)' : '',
        style,
        speaker: fishing ? (style === 'paren' ? '角色心声' : '对白') : style === 'paren' ? '玩偶心声' : '我',
      },
    ]);
  }

  async function previewVoice(id: string) {
    setErr('');
    try {
      const res = (await window.lumi.call('episodeVoiceData', { projectId, voiceId: id })) as { dataUrl: string };
      setVoicePreviewUrl(res.dataUrl);
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    }
  }

  async function handleCompose() {
    const saved = await save(true);
    if (!saved) return;
    setBusy(true);
    setErr('');
    setMsg('');
    try {
      const composed = (await window.lumi.call('episodeCompose', {
        projectId,
        episodeId: saved.id,
        burnSubtitles,
      })) as EpisodeView;
      onSaved(composed);
      setComposeStamp((n) => n + 1);
      setMsg('ffmpeg 合成完成！可直接预览或打开文件目录。');
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  async function quoteShots(ids?: string[]) {
    if (fishing && ids && !ids.length) return;
    const saved = await save(true);
    if (!saved) return;
    setBusy(true);
    try {
      await onRequestQuote(
        [saved.id],
        ids?.map((shotId) => ({ episodeId: saved.id, shotId })),
        saved.modelId,
        fishing ? saved : undefined,
      );
    } catch (error) {
      setErr(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  }

  async function handleDelete() {
    setBusy(true);
    try {
      await window.lumi.call('episodeDelete', { projectId, episodeId: episode.id });
      onDeleted();
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
      setBusy(false);
    }
  }

  const allShotsSaved = shots.length > 0 && shots.every((s) => s.jobState === 'SAVED' && s.filePath);

  return (
    <div
      className="modal-backdrop ep-modal-backdrop"
      onMouseDown={(e) => {
        if (!fishing && e.target === e.currentTarget && !busy) onClose();
      }}
    >
      <div className="ep-detail-modal" role="dialog" aria-modal="true" aria-label="单集制作详情">
        <header className="ep-detail-head">
          <div>
            <div className="ep-detail-kicker">
              <span className="ep-no-badge">第 {String(episodeNo).padStart(2, '0')} 集</span>
              <span className={'ep-status-pill ' + episode.status}>
                {fishing?fishingStatus(episode):episode.status === 'ready'
                  ? '● 已成片'
                  : episode.status === 'failed'
                    ? '● 有失败镜头'
                    : episode.status === 'in_progress'
                      ? '● 生产中'
                      : '● 待生产'}
              </span>
              <span className="ep-cost-badge">{fishing?fishingCosts(episode):'累计费用 '+fmtYuan(episode.costFen)}</span>
              {episode.composedDurationSec ? <span className="ep-cost-badge">成片 {fmtDuration(episode.composedDurationSec)}</span> : null}
            </div>
            <h3>{title || '未命名分集'}</h3>
          </div>
          <div className="ep-detail-head-actions">
            <button className="ep-btn ghost" onClick={() => void save()} disabled={busy}>
              {busy ? '处理中…' : '保存改动'}
            </button>
            <button className="ep-btn danger-ghost" onClick={()=>{if(fishing){setConfirmClose(false);setConfirmDelete(true)}else void handleDelete()}} disabled={busy}>
              删除分集
            </button>
            <button className="icon-button" aria-label="关闭详情" onClick={closeEditor} disabled={busy}>
              <Icon name="close" />
            </button>
          </div>
        </header>

        {confirmDelete&&<div className="fish-action-check" role="alert">
          <span>删除「{episode.title}」的分集记录和分镜？此操作无法撤销，已保存的原片仍保留。</span>
          <button className="ep-btn ghost" disabled={busy} onClick={()=>setConfirmDelete(false)}>保留分集</button>
          <button className="ep-btn danger-ghost" disabled={busy} onClick={()=>void handleDelete()}>确认删除本集</button>
        </div>}
        {confirmClose&&<div className="fish-action-check" role="alert">
          <span>本集有未保存的改动。</span>
          <button className="ep-btn ghost" disabled={busy} onClick={()=>setConfirmClose(false)}>继续编辑</button>
          <button className="ep-btn ghost" disabled={busy} onClick={onClose}>放弃改动</button>
          <button className="ep-btn teal" disabled={busy} onClick={async()=>{if(await save())onClose()}}>保存并关闭</button>
        </div>}
        <nav className="ep-detail-tabs">
          {(
            [
              ['script', '1. 读本与字幕', episode.stages.script],
              ['assets', '2. 资产与配音', episode.stages.assets],
              ['shots', `3. 分镜与视频 (${shots.length})`, episode.stages.video === 'done' ? 'done' : episode.stages.storyboard],
              ['compose', '4. 合成与导出', episode.stages.compose],
            ] as const
          ).map(([id, label, state]) => (
            <button key={id} className={'ep-detail-tab ' + (tab === id ? 'active' : '')} onClick={() => setTab(id)}>
              {!fishing&&<i className={'ep-stage-dot ' + state} />}
              {label}
            </button>
          ))}
        </nav>

        {err && <div className="ep-alert error">{err}</div>}
        {msg && <div className="ep-alert ok">{msg}</div>}

        <div className="ep-detail-body">
          {tab === 'script' && (
            <div className="ep-form-grid">
              {fishing ? <>
                <div className="rx-detail-lead">
                  <label className="ep-field"><span>第几集</span><input type="number" min={1} max={999} value={episodeNo} onChange={e=>setEpisodeNo(Number(e.target.value)||1)}/></label>
                  <label className="ep-field"><span>片名</span><input value={title} maxLength={80} onChange={e=>setTitle(e.target.value)}/></label>
                  <label className="ep-field"><span>形式</span><select value={seriesMode} onChange={e=>setSeriesMode(e.target.value as typeof seriesMode)}>
                    <option value="standalone">独立短片</option><option value="serial">系列连载</option>
                  </select></label>
                  <label className="ep-field"><span>模型</span><select value={modelId} onChange={e=>setModelId(e.target.value as typeof modelId)}>
                    <option value="happywan">HappyWan</option><option value="wan-3.0">Wan 3.0</option>
                  </select></label>
                </div>
                {modelId==='wan-3.0'&&(voiceAudioIds.length>0||shots.some(s=>s.useEpisodeVoice&&s.voiceAudioIds?.length))&&<div className="ep-alert error">Wan 3.0 不传入参考配音。请在「资产与配音」和分镜中核对绑定，或切换至 HappyWan。</div>}
                <label className="ep-field rx-episode-script"><span>完整剧本 <small>{shots.length} 镜　{shots.reduce((a,s)=>a+s.durationSeconds,0)} 秒　修改剧本后请到「分镜与视频」同步核对画面。</small></span>
                  <textarea rows={10} value={scriptText} maxLength={24000} onChange={e=>setScriptText(e.target.value)} placeholder="先写发生了什么，再写最后一个动作。"/>
                </label>
                <details className="rx-detail-settings" open={seriesMode==='serial'}>
                  <summary>剧情设置与开场　<span>{fishingStories.find(item=>item.id===fishing.storyId)?.title}　·　{fishing.ending==='gameplay'?'接游戏实机':'剧情收尾'}</span></summary>
                  <div className="ep-form-grid">
                    <label className="ep-field"><span>开场画面</span><input value={openingLine} maxLength={240} onChange={e=>setOpeningLine(e.target.value)}/></label>
                    <label className="ep-field"><span>故事摘要</span><input value={summary} maxLength={400} onChange={e=>setSummary(e.target.value)}/></label>
                    <FishingFields serial={seriesMode==='serial'} value={fishing} onChange={setFishing}/>
                  </div>
                </details>
              </> : <>
              <div className="ep-row-2">
                <label className="ep-field">
                  <span>集数编号</span>
                  <input type="number" min={1} max={999} value={episodeNo} onChange={(e) => setEpisodeNo(Number(e.target.value) || 1)} />
                </label>
                <label className="ep-field">
                  <span>单集标题</span>
                  <input value={title} maxLength={80} onChange={(e) => setTitle(e.target.value)} placeholder={'例如：后山撞见长颈鹿？'} />
                </label>
              </div>
              <div className="ep-row-2">
                <label className="ep-field">
                  <span>视频模式</span>
                  <select value={seriesMode} onChange={(e) => setSeriesMode(e.target.value as 'standalone' | 'serial')}>
                    <option value="standalone">{'单集独立奇遇（靠开头一句展开）'}</option>
                    <option value="serial">系列连载（衔接上一集伏笔/老熟人）</option>
                  </select>
                </label>
                <label className="ep-field">
                  <span>默认生成模型</span>
                  <select value={modelId} onChange={(e) => setModelId(e.target.value as 'happywan' | 'wan-3.0')}>
                    <option value="happywan">HappyWan（480p · 支持多图 + 多参考音频 Audio 1~5）</option>
                    <option value="wan-3.0">{'Wan 3.0（30秒）'}</option>
                  </select>
                </label>
              </div>
              <label className="ep-field highlight">
                <span>{'开头 0–3 秒“我”的铺垫句（整集剧情总开关）'}</span>
                <input
                  value={openingLine}
                  maxLength={240}
                  onChange={(e) => setOpeningLine(e.target.value)}
                  placeholder={'例如：不是吧一点吃的都没有了 / 蕾娜，这野生动物多'}
                />
              </label>
              <label className="ep-field">
                <span>单集摘要（显示在宫格卡片上）</span>
                <input
                  value={summary}
                  maxLength={400}
                  onChange={(e) => setSummary(e.target.value)}
                  placeholder="一句话概括本集反转或爆点"
                />
              </label>
              <label className="ep-field">
                <span>{'完整剧本（与 AI 讨论定稿后的分拍剧情与台词）'}</span>
                <textarea
                  rows={7}
                  value={scriptText}
                  onChange={(e) => setScriptText(e.target.value)}
                  placeholder={'Beat 1 开场铺垫 → Beat 2 异常征兆 → Beat 3 贴脸交互 → Beat 4 尾杀/反转收尾'}
                />
              </label>


              </>}
              <div className="ep-sub-block">
                <div className="ep-sub-head">
                  <div>
                    <strong>{fishing?'字幕时间轴 · '+subtitles.length+' 句':'极简白字 & 括号心声字幕时间轴（供 ffmpeg 合成压制）'}</strong>
                    <span className="ep-muted">{fishing?'对白对准说话时间，避开鱼眼、竿尖和游戏操作区。角色潜台词可选「括号心声」。':'居中白字微黑边，不破坏实拍感；玩偶潜台词选「括号心声」'}</span>
                  </div>
                  <div className="ep-inline-btns">
                    <button type="button" className="ep-btn small" onClick={() => addSubtitle('normal')}>
                      + 正常白字
                    </button>
                    <button type="button" className="ep-btn small teal" onClick={() => addSubtitle('paren')}>
                      + 括号心声
                    </button>
                  </div>
                </div>
                {subtitles.length === 0 ? (
                  <p className="ep-empty-inline">{fishing?'无对白的故事可以直接保留空白。':'暂未添加字幕。可在对话定稿后自动写入，或点右上角手动添加。'}</p>
                ) : (
                  <div className="ep-sub-list">
                    {subtitles.map((line, i) => (
                      <div key={line.id} className="ep-sub-row">
                        <input
                          type="number"
                          step="0.1"
                          min="0"
                          className="ep-num-in"
                          value={line.startSec}
                          onChange={(e) =>
                            setSubtitles((prev) => prev.map((x, idx) => (idx === i ? { ...x, startSec: Number(e.target.value) } : x)))
                          }
                          title="开始秒数"
                        />
                        <span>→</span>
                        <input
                          type="number"
                          step="0.1"
                          min="0.1"
                          className="ep-num-in"
                          value={line.endSec}
                          onChange={(e) =>
                            setSubtitles((prev) => prev.map((x, idx) => (idx === i ? { ...x, endSec: Number(e.target.value) } : x)))
                          }
                          title="结束秒数"
                        />
                        <select
                          value={line.style}
                          onChange={(e) =>
                            setSubtitles((prev) =>
                              prev.map((x, idx) => (idx === i ? { ...x, style: e.target.value as EpisodeSubtitleLine['style'] } : x)),
                            )
                          }
                        >
                          <option value="normal">正常白字</option>
                          <option value="paren">括号心声</option>
                          <option value="sfx">强调/拟声</option>
                        </select>
                        <input
                          className="ep-sub-text"
                          value={line.text}
                          onChange={(e) =>
                            setSubtitles((prev) => prev.map((x, idx) => (idx === i ? { ...x, text: e.target.value } : x)))
                          }
                          placeholder="输入字幕原文，例如：这这这这是什么东西？"
                        />
                        <button
                          type="button"
                          className="icon-button small"
                          onClick={() => setSubtitles((prev) => prev.filter((_, idx) => idx !== i))}
                          aria-label="删除字幕"
                        >
                          <Icon name="trash" size={14} />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {tab === 'assets' && (
            <div className="ep-assets-tab">
              {fishing&&<FishingInherit sourceId={sourceId} episodes={episodes} episodeId={episode.id} assets={assets} voices={voices} onSource={setSource}
              onApply={(a,v,next)=>{
                const newArt=[...new Set([...assetIds,...a])];
                const newAudio=[...new Set([...voiceAudioIds,...v])];
                if(newArt.length>20||newAudio.length>5){
                  setErr('引用后超出本集 20 张图或 5 条配音的限制，请减少所选内容。');return false;
                }
                setErr(''); setAssetIds(newArt);setVoiceAudioIds(newAudio);
                if(next){setFishing({...fishing,previous:next});setSeriesMode('serial')}
                return true;
              }}/>}
              <div className="ep-voice-select-box" style={{ flexDirection: 'column', alignItems: 'stretch' }}>
                <div className="ep-sub-head">
                  <div>
                    <strong>本集绑定参考配音（HappyWan 多音频，按点击顺序编号 Audio 1~5）</strong>
                    <p className={selectedVoiceTotalSec > 45 ? 'ep-warn-text' : 'ep-muted'}>
                      {modelId === 'happywan'
                        ? voiceAudioIds.length > 0
                          ? `已选 ${voiceAudioIds.length} 条 · 总时长 ${selectedVoiceTotalSec.toFixed(1)}s / 45s（提示词里直接按 Audio 1 / Audio 2 / Audio 3 对应角色音色）`
                          : defaultVoice
                            ? `未单独勾选时将自动沿用项目默认配音（${defaultVoice.name}）`
                            : '请点击下方配音按顺序绑定为 Audio 1 / Audio 2 / Audio 3'
                        : '当前选的是 Wan 3.0；切换为 HappyWan 可启用多角色参考音频。'}
                    </p>
                  </div>
                  <div className="ep-inline-btns">
                    {voices.length > 0 && (
                      <button
                        type="button"
                        className="ep-btn small teal"
                        onClick={() => setVoiceAudioIds(voices.slice(0, Math.min(3, voices.length)).map((v) => v.id))}
                      >
                        一键绑定前 {Math.min(3, voices.length)} 条
                      </button>
                    )}
                    {voiceAudioIds.length > 0 && (
                      <button type="button" className="ep-btn small ghost" onClick={() => setVoiceAudioIds([])}>
                        清空选择
                      </button>
                    )}
                  </div>
                </div>

                {voices.length === 0 ? (
                  <p className="ep-empty-inline">暂未导入参考配音，请前往「资产与配音中心」导入。</p>
                ) : (
                  <div className="ep-voice-list">
                    {voices.map((v) => {
                      const order = voiceAudioIds.indexOf(v.id);
                      const selected = order >= 0;
                      return (
                        <div key={v.id} className={'ep-voice-row ' + (selected ? 'default' : '')}>
                          <div style={{ cursor: 'pointer', flex: 1 }} onClick={() => toggleEpisodeVoice(v.id)}>
                            <strong>
                              {selected && <span className="ep-default-tag" style={{ marginLeft: 0, marginRight: 6 }}>Audio {order + 1}</span>}
                              {v.name}
                            </strong>
                            <span className="ep-muted">
                              {v.durationSec ? `${v.durationSec.toFixed(1)}s` : ''}
                              {v.notes ? ` · ${v.notes}` : ''}
                            </span>
                          </div>
                          <div className="ep-inline-btns">
                            <button type="button" className="ep-btn small" onClick={() => void previewVoice(v.id)}>
                              试听
                            </button>
                            <button
                              type="button"
                              className={'ep-btn small ' + (selected ? 'ghost' : 'teal')}
                              onClick={() => toggleEpisodeVoice(v.id)}
                            >
                              {selected ? '取消绑定' : '+ 绑定'}
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
              {voicePreviewUrl && <audio className="ep-audio-player" controls src={voicePreviewUrl} />}

              <div className="ep-sub-head" style={{ marginTop: 14 }}>
                <div>
                  <strong>勾选本集出场角色与动物资产（已选 {assetIds.length} 项）</strong>
                  <span className={assetIds.length > 3 ? 'ep-warn-text' : 'ep-muted'}>
                    {fishing?'按照绑定顺序使用。分镜留空会沿用本集所选图。':assetIds.length > 3
                      ? '建议单镜严控“2+1”同框上限（1位原样角色 + 1–2只动物）防画面拥挤！'
                      : '选好后将作为新建分镜的默认绑定图，可在各分镜内单独微调顺序。'}
                  </span>
                </div>
              </div>

              <div className="ep-asset-grid">
                {assets.map((asset) => {
                  const selected = assetIds.includes(asset.assetId);
                  return (
                    <button
                      key={asset.assetId}
                      type="button"
                      className={'ep-asset-card ' + (selected ? 'selected' : '')}
                      onClick={() => toggleAsset(asset.assetId)}
                    >
                      <div className="ep-asset-thumb">
                        {asset.previewUrl ? <img src={asset.previewUrl} alt={asset.displayName} /> : <span>无图</span>}
                        <span className="ep-asset-cat">{asset.category}</span>
                        {selected && <span className="ep-asset-check">✓</span>}
                      </div>
                      <div className="ep-asset-info">
                        <strong>{asset.displayName}</strong>
                        <span>{asset.scaleHint || asset.notes}</span>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {tab === 'shots' && (
            <div className="ep-shots-tab">
              <div className="ep-sub-head">
                <div>
                  <strong>{fishing?'AI 分镜 · '+(modelId==='happywan'?'HappyWan':'Wan 3.0')+' 480p · 录屏另剪，不计入报价':'分镜与视频生成（HappyWan 480p · 建议 20 秒以内，支持多角色参考音频与单镜重抽）'}</strong>
                  <span className="ep-muted">{fishing?'只核算已选镜头。查看报价会保存本集，不会提交生成。':'严格走工作台业务账本与报价确认流程，绝不静默扣费。'}</span>
                </div>
                <div className="ep-inline-btns">
                  <button type="button" className="ep-btn small" onClick={addShot} disabled={Boolean(fishing&&shots.length>=20)}>
                    + 新增分镜
                  </button>
                  <button
                    type="button"
                    className="ep-btn coral small"
                    onClick={() => void quoteShots(fishing?selectedShots:undefined)}
                    disabled={busy || shots.length === 0 || Boolean(fishing&&!selectedShots.length)}
                  >
                    {fishing?'查看所选报价 · '+selectedShots.length+' 镜':'▷ 本集待产镜头汇总报价'}
                  </button>
                </div>
              </div>

              {shots.length === 0 ? (
                <p className="ep-empty-inline">还没有分镜。点击右上角「+ 新增分镜」，或在对话里讨论完剧本后让我通过 MCP 一键写入。</p>
              ) : (
                <div className="ep-shot-list">
                  {shots.map((shot, idx) => (
                    <div key={shot.id} className="ep-shot-card">
                      <div className="ep-shot-head">
                        <div className="ep-shot-head-left">
                          {fishing&&<input type="checkbox" aria-label={'选取镜头 '+shot.shotNo} checked={selectedShots.includes(shot.id)}
                            disabled={!!shot.jobState&&['SAVED','APPROVED','SENDING','ACCEPTED','RUNNING','SUCCEEDED','UNKNOWN'].includes(shot.jobState)}
                            onChange={e=>setSelectedShots(e.target.checked?[...selectedShots,shot.id]:selectedShots.filter(id=>id!==shot.id))}/>}
                          <span className="ep-no-badge">镜头 {shot.shotNo}</span>
                          <input
                            className="ep-shot-title-in"
                            value={shot.title}
                            maxLength={40}
                            onChange={(e) => updateShot(idx, { title: e.target.value })}
                          />
                          <span className={'ep-shot-state ' + (shot.jobState ?? 'IDLE')}>
                            {shot.jobState ? (SHOT_STATE_TEXT[shot.jobState] ?? shot.jobState) : '待报价'}
                          </span>
                          {shot.amountFen > 0 && <span className="ep-muted">{fmtYuan(shot.amountFen)}</span>}
                        </div>
                        <div className="ep-inline-btns">
                          <label className="ep-mini-in">
                            时长
                            <input
                              type="number"
                              min={2}
                              max={45}
                              value={shot.durationSeconds}
                              onChange={(e) => updateShot(idx, { durationSeconds: Number(e.target.value) || 12 })}
                            />
                            秒
                          </label>
                          <select
                            value={shot.aspectRatio}
                            onChange={(e) => updateShot(idx, { aspectRatio: e.target.value as '9:16' | '16:9' | '1:1' })}
                          >
                            <option value="9:16">9:16 竖屏</option>
                            <option value="16:9">16:9 横屏</option>
                            <option value="1:1">1:1 方屏</option>
                          </select>
                          <label className="ep-mini-check">
                            <input
                              type="checkbox"
                              checked={shot.useEpisodeVoice}
                              onChange={(e) => updateShot(idx, { useEpisodeVoice: e.target.checked })}
                            />
                            {(() => {
                              const eff = (shot.voiceAudioIds?.length ? shot.voiceAudioIds : effectiveEpisodeVoices).length;
                              if (fishing && !eff) return '配音可选';
                              return eff > 1 ? `带 Audio 1~${eff}` : eff === 1 ? '带 Audio 1' : '带参考配音';
                            })()}
                          </label>
                          <button
                            type="button"
                            className="ep-btn small teal"
                            onClick={() => void quoteShots([shot.id])}
                            disabled={busy || !shot.prompt.trim()}
                          >
                            {fishing?(shot.jobState==='SAVED'?'单镜重做报价':'单镜报价'):shot.jobState ? '重抽此镜(报价)' : '单镜报价'}
                          </button>
                          <button type="button" className="icon-button small" onClick={() => removeShot(idx)} aria-label="删除镜头">
                            <Icon name="trash" size={14} />
                          </button>
                        </div>
                      </div>

                      <div className="ep-shot-roles">
                        <span className="ep-muted">本镜参考图（按点击顺序为 @图1/@图2…）：</span>
                        {assets.map((asset) => {
                          const order = shot.roles.indexOf(asset.assetId);
                          return (
                            <button
                              key={asset.assetId}
                              type="button"
                              className={'ep-role-chip ' + (order >= 0 ? 'on' : '')}
                              onClick={() => toggleShotRole(idx, asset.assetId)}
                            >
                              {order >= 0 ? `@图${order + 1} ` : ''}
                              {asset.displayName}
                            </button>
                          );
                        })}
                      </div>

                      {shot.useEpisodeVoice && voices.length > 0 && (
                        <div className="ep-shot-roles">
                          <span className="ep-muted">
                            本镜参考配音（不选则继承本集 {effectiveEpisodeVoices.length} 条顺序）：
                          </span>
                          {voices.map((v) => {
                            const cur = shot.voiceAudioIds ?? [];
                            const order = cur.indexOf(v.id);
                            return (
                              <button
                                key={v.id}
                                type="button"
                                className={'ep-role-chip ' + (order >= 0 ? 'on' : '')}
                                onClick={() => toggleShotVoice(idx, v.id)}
                              >
                                {order >= 0 ? `Audio ${order + 1} ` : ''}
                                {v.name}
                              </button>
                            );
                          })}
                        </div>
                      )}

                      <textarea
                        rows={4}
                        className="ep-shot-prompt"
                        value={shot.prompt}
                        onChange={(e) => updateShot(idx, { prompt: e.target.value })}
                        placeholder={fishing?'交代首帧与光向、角色位置、拉力与动作、镜尾衔接、环境音或实际绑定的对白。':'编写本镜 HappyWan 提示词：写清现实场景、Image 1 / Image 2 站位与动作、Audio 1 / Audio 2 / Audio 3 角色音色与台词拖音，无字幕无水印……'}
                      />

                      {shot.errorMessage && <div className="ep-alert error">{shot.errorCode}: {shot.errorMessage}</div>}
                      {shot.jobId && shot.jobState === 'SAVED' && (
                        <div className="ep-shot-preview">
                          <video controls preload="metadata" src={`lumi-media://job/${shot.jobId}`} />
                          <div className="ep-shot-preview-meta">
                            <span>已落盘成片</span>
                            <button
                              type="button"
                              className="ep-btn small"
                              onClick={() => void window.lumi.call('revealVideo', { jobId: shot.jobId })}
                            >
                              打开文件所在目录
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {tab === 'compose' && (
            <div className="ep-compose-tab">
              {fishing&&<FishingHandoff value={fishing} onChange={setFishing}/>}
              <div className="ep-compose-bar">
                <div>
                  <strong>{fishing?'拼接 AI 镜头并导出剪辑单':'ffmpeg 单集自动拼接 & 极简字幕压制'}</strong>
                  <p className="ep-muted">
                    {fishing?'已收片 '+shots.filter(s=>s.jobState==='SAVED').length+'/'+shots.length+' 镜。'+(fishing.ending==='gameplay'?'这里只导出 AI 段，真实录屏请按剪辑单接入。':'收齐所有镜头后可合成，导出后需人工核对。'):allShotsSaved
                      ? `全部分镜 (${shots.length}/${shots.length}) 已成片，可立即合成纯净版与 CAICAI 同款极简白字/括号字幕版。`
                      : `当前仅有 ${shots.filter((s) => s.jobState === 'SAVED').length}/${shots.length} 段分镜成片，全部生成完成后即可一键合成。`}
                  </p>
                </div>
                <div className="ep-inline-btns">
                  <label className="ep-mini-check">
                    <input type="checkbox" checked={burnSubtitles} onChange={(e) => setBurnSubtitles(e.target.checked)} />
                    同时压制极简白字/括号字幕（{subtitles.length} 条）
                  </label>
                  <button
                    type="button"
                    className="ep-btn coral"
                    onClick={() => void handleCompose()}
                    disabled={busy || !allShotsSaved}
                  >
                    {busy ? '合成中…' : fishing?.ending==='gameplay'?'合成 AI 段与剪辑单':'▶ 一键合成单集成片'}
                  </button>
                </div>
              </div>

              {(episode.composedSubtitledPath || episode.composedPath) ? (
                <div className="ep-compose-preview">
                  <video
                    key={composeStamp + (episode.composedSubtitledPath ?? episode.composedPath ?? '')}
                    controls
                    preload="metadata"
                    src={`lumi-media://episode/${projectId}/${episode.id}/${episode.composedSubtitledPath ? 'subtitled' : 'clean'}`}
                  />
                  <div className="ep-compose-files">
                    <div>
                      <strong>成片时长：</strong>
                      {fmtDuration(episode.composedDurationSec)}
                    </div>
                    {episode.composedPath && (
                      <div className="ep-file-row">
                        <span>纯净拼接版：{episode.composedPath}</span>
                        <button
                          type="button"
                          className="ep-btn small"
                          onClick={() => void window.lumi.call('episodeRevealFile', { projectId, episodeId: episode.id, kind: 'clean' })}
                        >
                          打开目录
                        </button>
                      </div>
                    )}
                    {episode.composedSubtitledPath && (
                      <div className="ep-file-row">
                        <span>带字幕成片：{episode.composedSubtitledPath}</span>
                        <button
                          type="button"
                          className="ep-btn small teal"
                          onClick={() =>
                            void window.lumi.call('episodeRevealFile', { projectId, episodeId: episode.id, kind: 'subtitled' })
                          }
                        >
                          打开目录
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              ) : (
                <p className="ep-empty-inline">本集尚未合成成片。分镜全部生成后，点击上方「一键合成单集成片」即可自动输出。</p>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
