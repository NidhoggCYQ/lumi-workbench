import { FishingReader } from './FishingReader.js';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  EpisodeAssetView,
  EpisodeView,
  EpisodeVoiceView,
} from '../../../../packages/contracts/src/episodes.js';
import type { Project } from './ui.js';
import { Icon } from './ui.js';
import { FISHING_PROJECT_ID, fishingStories, type FishingStoryId } from '../../../../packages/contracts/src/project-library.js';
import { FishingStart, FishingRows } from './FishingPicks.js';
import { FishingRemix } from './FishingRemix.js';
import { isRemix } from '../../../../packages/contracts/src/fishing-remix.js';
import { FishingDraft, FishingIdeas, type NewFishingEpisode } from './FishingStudio.js';
import { fishingStatus, fishingCosts } from './FishingFields.js';
import { EpisodeDetailModal } from './EpisodeDetailModal.js';

type Props = {
  projectId: string;
  projects: Project[];
  onProject: (projectId: string) => void;
  onRead: (id: string) => void;
  initialStory?:FishingStoryId|null;
  clearInitialStory?:()=>void;
};

type PendingQuoteState = {
  chatId: string;
  quote: {
    quoteId: string;
    model: string;
    resolution: string;
    total: string;
    readyToGenerate: boolean;
    notReadyReason: string | null;
    items: { no: number; title: string; durationSeconds: number; amount: string; basis: string }[];
  };
  boundShots: {
    itemNo: number;
    episodeId: string;
    shotId: string;
    title: string;
    hasVoiceAudio: boolean;
    voiceAudioCount?: number;
    storyId?: string;
    roleIds?: string[];
    voiceIds?: string[];
    prompt?: string;
  }[];
};

const STAGE_LABELS: { key: keyof EpisodeView['stages']; label: string }[] = [
  { key: 'script', label: '读本' },
  { key: 'assets', label: '资产' },
  { key: 'storyboard', label: '分镜' },
  { key: 'video', label: '视频' },
  { key: 'compose', label: '合成' },
];

function fmtDuration(sec: number | null | undefined) {
  if (!sec || sec <= 0) return '--:--';
  const m = Math.floor(sec / 60);
  const s = Math.round(sec % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

function fmtYuan(fen: number) {
  return '¥' + (fen / 100).toFixed(2);
}

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result ?? '');
      const comma = result.indexOf(',');
      resolve(comma >= 0 ? result.slice(comma + 1) : result);
    };
    reader.onerror = () => reject(new Error('FILE_READ_FAILED'));
    reader.readAsDataURL(file);
  });
}

export function EpisodesPanel({ projectId, projects, onProject, onRead,initialStory,clearInitialStory }: Props) {
  const fishing=projectId===FISHING_PROJECT_ID;
  const [template,setTemplate]=useState<FishingStoryId|null>(initialStory??null);
  const [reference,setReference]=useState(false);
  function selectTemplate(id:FishingStoryId,ref=false){setBanner(null);setReference(ref);setTemplate(id)}
  useEffect(()=>{if(initialStory)clearInitialStory?.()},[initialStory,clearInitialStory]);
  const [ideas,setIdeas]=useState(false);
  const [episodes, setEpisodes] = useState<EpisodeView[]>([]);
  const [assets, setAssets] = useState<EpisodeAssetView[]>([]);
  const [voices, setVoices] = useState<EpisodeVoiceView[]>([]);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [concurrency, setConcurrency] = useState(3);
  const [activeEpisodeId, setActiveEpisodeId] = useState<string | null>(null);
  const [assetManagerOpen, setAssetManagerOpen] = useState(false);
  const [pendingQuote, setPendingQuote] = useState<PendingQuoteState | null>(null);
  const [confirmText, setConfirmText] = useState('');
  const [busy, setBusy] = useState(false);
  const quoteBar = useRef<HTMLElement>(null);
  useEffect(() => {
    if (pendingQuote && fishing) quoteBar.current?.scrollIntoView({ block: 'nearest' });
  }, [pendingQuote, fishing]);
  const [banner, setBanner] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);

  // Asset/Voice drawer state
  const [editingAsset, setEditingAsset] = useState<EpisodeAssetView | null>(null);
  const [newAssetName, setNewAssetName] = useState('');
  const [newAssetScale, setNewAssetScale] = useState('');
  const [newAssetNotes, setNewAssetNotes] = useState('');
  const [newVoiceName, setNewVoiceName] = useState('');
  const [voicePreviewUrl, setVoicePreviewUrl] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    if (!projectId) return;
    try {
      const [epList, assetList, voiceList, vSettings] = await Promise.all([
        window.lumi.call('episodesList', { projectId }),
        window.lumi.call('episodeAssetsList', { projectId }),
        window.lumi.call('episodeVoicesList', { projectId }),
        window.lumi.call('videoSettings'),
      ]);
      setEpisodes(epList as EpisodeView[]);
      setAssets(assetList as EpisodeAssetView[]);
      setVoices(voiceList as EpisodeVoiceView[]);
      const wanConc = Number(vSettings?.settings?.concurrency?.wan ?? 3);
      if (Number.isFinite(wanConc) && wanConc >= 1) setConcurrency(wanConc);
    } catch (e) {
      setBanner({ kind: 'error', text: e instanceof Error ? e.message : String(e) });
    }
  }, [projectId]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  // External AI can write a new script without starting a video job.
  useEffect(() => {
    if (!fishing || activeEpisodeId || assetManagerOpen || template || busy) return;
    let current = true;
    let fetching = false;
    const refresh = async () => {
      if (fetching || document.hidden) return;
      fetching = true;
      try {
        const rows: EpisodeView[] = await window.lumi.call('episodesList', { projectId });
        if (current) setEpisodes(previous => previous.length === rows.length &&
          previous.every((e,i) => e.id === rows[i]?.id && e.updatedAt === rows[i]?.updatedAt) ? previous : rows);
      } catch (err) {
        if (current) setBanner({ kind: 'error', text: err instanceof Error ? err.message : String(err) });
      } finally {
        fetching = false;
      }
    };
    const timer = setInterval(refresh, 9000);
    window.addEventListener('focus', refresh);
    return () => {
      current = false;
      clearInterval(timer);
      window.removeEventListener('focus', refresh);
    };
  }, [fishing, projectId, activeEpisodeId, assetManagerOpen, template, busy]);

  // Poll gently while any episode is actively generating
  useEffect(() => {
    const running = episodes.some((ep) => ep.stages.video === 'active');
    if (!running) return;
    if (
      fishing &&
      (activeEpisodeId ||
        !episodes.some((ep) =>
          ep.shots.some((s) => s.jobState && ['APPROVED', 'SENDING', 'ACCEPTED', 'RUNNING', 'SUCCEEDED'].includes(s.jobState)),
        ))
    )
      return;
    let stopped = false;
    let loading = false;
    const timer = setInterval(async () => {
      if (!fishing) {
        void loadAll();
        return;
      }
      if (loading) return;
      loading = true;
      try {
        const fresh = await window.lumi.call('episodesList', { projectId });
        if (!stopped) setEpisodes(fresh);
      } catch (err) {
        if (!stopped) setBanner({ kind: 'error', text: err instanceof Error ? err.message : String(err) });
      } finally {
        loading = false;
      }
    }, 4000);
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, [episodes, loadAll, activeEpisodeId, fishing, projectId]);

  const readyCount = useMemo(() => episodes.filter((e) => e.status === 'ready').length, [episodes]);
  const pendingEpisodes = useMemo(
    () =>
      episodes.filter((e) =>
        fishing
          ? e.shots.some((s) => s.prompt.trim() && s.jobState !== 'SAVED') &&
            !e.shots.some((s) => s.jobState && ['APPROVED', 'SENDING', 'ACCEPTED', 'RUNNING', 'SUCCEEDED', 'UNKNOWN'].includes(s.jobState))
          : e.status !== 'ready',
      ),
    [episodes, fishing],
  );
  const allPendingSelected = pendingEpisodes.length > 0 && pendingEpisodes.every((e) => selectedIds.has(e.id));
  const activeEpisode = useMemo(() => episodes.find((e) => e.id === activeEpisodeId) ?? null, [episodes, activeEpisodeId]);
  const defaultVoice = useMemo(() => voices.find((v) => v.isDefault) ?? null, [voices]);

  function clearPendingFishingQuote() {
    if (!fishing) return;
    setPendingQuote(null);
    setConfirmText('');
  }

  function toggleSelect(id: string) {
    clearPendingFishingQuote();
    setSelectedIds((prev) => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  }

  function toggleSelectAllPending() {
    clearPendingFishingQuote();
    if (allPendingSelected || (fishing && !pendingEpisodes.length)) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(pendingEpisodes.map((e) => e.id)));
    }
  }

  async function handleConcurrencyChange(next: number) {
    setConcurrency(next);
    try {
      const current = await window.lumi.call('videoSettings');
      const settings = current?.settings ?? {};
      await window.lumi.call('saveVideoSettings', {
        ...settings,
        concurrency: { ...(settings.concurrency ?? {}), wan: next },
      });
    } catch {
      // keep UI responsive even if videoSettings save fails
    }
  }

  async function createEpisode(draft?:NewFishingEpisode) {
    if(fishing && !draft) {selectTemplate('fish-relay');return;}
    setBusy(true);
    setBanner(null);
    try {
      const nextNo = episodes.length ? Math.max(...episodes.map((e) => e.episodeNo)) + 1 : 1;
      const created = (await window.lumi.call('episodeUpsert', {
        projectId,
        episodeNo: nextNo,
        title: draft?.title ?? `第 ${String(nextNo).padStart(2, '0')} 集 · 新奇遇`,
        openingLine: draft?.openingLine??'',
        summary: draft?.summary??'待与 AI 讨论开场铺垫句与分镜剧本',
        seriesMode: draft?.seriesMode??'standalone',
        modelId: 'happywan',
        scriptText: draft?.scriptText??'',
        ...(draft?{voiceAudioIds:[], fishing:{
          storyId:draft.storyId,ending:draft.ending,transition:draft.transition,next:draft.next,
          code:'DY-'+String(nextNo).padStart(3,'0')+'-A',
          tags:draft.tags??(draft.storyId==='fish-lab'?'实验':''),
        }}:{}),
        assetIds: [],
        shots: draft?.shots??[],
        subtitles: draft?.subtitles??[],
      })) as EpisodeView;
      await loadAll();
      setTemplate(null);
      setActiveEpisodeId(created.id);
    } catch (e) {
      setBanner({ kind: 'error', text: e instanceof Error ? e.message : String(e) });
    } finally {
      setBusy(false);
    }
  }

  async function requestQuote(
    episodeIds: string[],
    shotFilter?: { episodeId: string; shotId: string }[],
    modelId: 'happywan' | 'wan-3.0' = 'happywan',
    saved?: EpisodeView,
  ) {
    setBusy(true);
    setBanner(null);
    try {
      if (fishing) {
        setPendingQuote(null);
        setConfirmText('');
        const choices = saved ? [saved] : episodes.filter((e) => episodeIds.includes(e.id));
        if (!choices.length) throw new Error('请先勾选分集。');
        if (!shotFilter) {
          if (choices.some((e) => !e.shots.length)) throw new Error('所选草稿缺少分镜，请先补好再报价。');
          if (choices.some((e) => e.modelId !== choices[0]!.modelId)) throw new Error('选中了不同模型，请按模型分别报价。');
          modelId = choices[0]!.modelId;
        }
      }
      const res = (await window.lumi.call('episodeQuoteBatch', {
        projectId,
        episodeIds,
        ...(shotFilter ? { shotFilter } : {}),
        modelId,
      })) as PendingQuoteState;
      setPendingQuote(res);
      setConfirmText(fishing ? '' : `费用 ${res.quote.total} 我确认，开始生成`);
      setActiveEpisodeId(null);
      await loadAll();
    } catch (e) {
      if (fishing && saved) throw e;
      setBanner({ kind: 'error', text: '生成报价失败：' + (e instanceof Error ? e.message : String(e)) });
    } finally {
      setBusy(false);
    }
  }

  async function confirmPendingQuote() {
    if (!pendingQuote) return;
    setBusy(true);
    setBanner(null);
    try {
      const res = await window.lumi.call('episodeConfirmQuote', {
        projectId,
        chatId: pendingQuote.chatId,
        quoteId: pendingQuote.quote.quoteId,
        userConfirmation: confirmText.trim(),
      });
      setPendingQuote(null);
      setBanner({ kind: 'ok', text: `已确认报价 ${res.quoteId}（${res.amount}），并发派发生成中！` });
      await loadAll();
    } catch (e) {
      setBanner({ kind: 'error', text: '确认未通过：' + (e instanceof Error ? e.message : String(e)) });
    } finally {
      setBusy(false);
    }
  }

  async function handleCompileSelected() {
    const readySelected = episodes.filter((e) => selectedIds.has(e.id) && (e.composedSubtitledPath || e.composedPath));
    if (fishing && readySelected.length !== selectedIds.size) {
      setBanner({ kind: 'error', text: '请只勾选已合成的分集。合并只包含 AI 画面，游戏录屏需要另剪。' });
      return;
    }
    const target = fishing || readySelected.length >= 2 ? readySelected : episodes.filter((e) => e.composedSubtitledPath || e.composedPath);
    if (target.length < 2) {
      setBanner({ kind: 'error', text: '合并大合集至少需要 2 集已完成「合成」的单集成片。' });
      return;
    }
    setBusy(true);
    setBanner(null);
    try {
      const res = (await window.lumi.call('episodeCompile', {
        projectId,
        episodeIds: target.map((e) => e.id),
        title: fishing ? `巨物猎手-AI合集-${target.length}集` : `凡应奇异大合集(1-${target.length}集)`,
        useSubtitled: true,
      })) as { filePath: string; durationSec: number | null };
      setBanner({
        kind: 'ok',
        text: `大合集已导出（时长 ${fmtDuration(res.durationSec)}）：${res.filePath}`,
      });
    } catch (e) {
      setBanner({ kind: 'error', text: e instanceof Error ? e.message : String(e) });
    } finally {
      setBusy(false);
    }
  }

  async function handleUploadAsset(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setBusy(true);
    try {
      const base64 = await fileToBase64(file);
      const updated = (await window.lumi.call('episodeAssetImport', {
        projectId,
        fileName: file.name,
        base64,
        displayName: newAssetName.trim() || file.name.replace(/\.[^.]+$/, ''),
        category: fishing?'钓鱼角色':'自定义动物',
        scaleHint: newAssetScale.trim(),
        notes: newAssetNotes.trim() || (fishing?'本项目参考图':'自定义导入动物资产图'),
      })) as EpisodeAssetView[];
      setAssets(updated);
      setNewAssetName('');
      setNewAssetScale('');
      setNewAssetNotes('');
      setBanner({ kind: 'ok', text: fishing ? '已导入参考图 ' + file.name : `已导入新动物资产图：${file.name}` });
    } catch (err) {
      setBanner({ kind: 'error', text: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveAssetMeta() {
    if (!editingAsset) return;
    setBusy(true);
    try {
      await window.lumi.call('episodeAssetSave', {
        projectId,
        assetId: editingAsset.assetId,
        displayName: editingAsset.displayName,
        category: editingAsset.category,
        scaleHint: editingAsset.scaleHint,
        voiceWhitelist: editingAsset.voiceWhitelist,
        notes: editingAsset.notes,
      });
      setEditingAsset(null);
      await loadAll();
    } catch (err) {
      setBanner({ kind: 'error', text: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusy(false);
    }
  }

  async function handleUploadVoice(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setBusy(true);
    try {
      const base64 = await fileToBase64(file);
      await window.lumi.call('episodeVoiceImport', {
        projectId,
        name: newVoiceName.trim() || file.name.replace(/\.[^.]+$/, ''),
        fileName: file.name,
        base64,
        setDefault: voices.length === 0,
      });
      setNewVoiceName('');
      await loadAll();
      setBanner({ kind: 'ok', text: fishing ? '已导入角色声音 ' + file.name : `已导入主角参考配音：${file.name}` });
    } catch (err) {
      setBanner({ kind: 'error', text: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusy(false);
    }
  }

  async function previewVoice(voiceId: string) {
    try {
      const res = (await window.lumi.call('episodeVoiceData', { projectId, voiceId })) as { dataUrl: string };
      setVoicePreviewUrl(res.dataUrl);
    } catch (err) {
      setBanner({ kind: 'error', text: err instanceof Error ? err.message : String(err) });
    }
  }

  const batchTargetIds = fishing || selectedIds.size > 0 ? [...selectedIds] : pendingEpisodes.map((e) => e.id);

  const assetLabel = projectId === 'fanying-qiyi' ? '动物资产' : '角色资产';

  return (
    <div className={'ep-board-shell'+(fishing?' fishing-board':'')}>
      {fishing&&<>
        <FishingReader episodes={episodes} refresh={() => void loadAll()} read={onRead}/>
        {template&&isRemix(template)&&<FishingRemix mode="draft" id={template} episodes={episodes} busy={busy} error={banner?.kind==='error'?banner.text:''} reference={reference} onClose={()=>setTemplate(null)} onCreate={d=>void createEpisode(d)}/>}
        {template&&!isRemix(template)&&<FishingDraft template={template} episodes={episodes} busy={busy} onClose={()=>setTemplate(null)} onCreate={d=>void createEpisode(d)}/>}
        {ideas&&<FishingIdeas episodes={episodes} onClose={()=>setIdeas(false)}/>}
      </>}
      {!fishing&&<>
      {/* Top Bar */}
      <header className="ep-topbar">
        <div className="ep-topbar-left">
          <label className="ep-select-all">
            <input type="checkbox" disabled={fishing&&!pendingEpisodes.length&&!selectedIds.size} checked={allPendingSelected} onChange={toggleSelectAllPending} />
            <span>
              {fishing?'全选待制作分集（'+pendingEpisodes.length+'）':'全选待生产分集 ('+selectedIds.size+'/'+(pendingEpisodes.length || episodes.length)+')'}
            </span>
          </label>
          <span className="ep-topbar-meta">
            {fishing?'已合成':'已成片'} {readyCount}/{episodes.length} 集
          </span>
          <select
            className="ep-project-select"
            aria-label="切换项目"
            value={projectId}
            onChange={(e) => onProject(e.target.value)}
          >
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                项目：{p.name}
              </option>
            ))}
          </select>
        </div>

        <div className="ep-topbar-right">
          <button type="button" className="ep-btn ghost" onClick={() => setAssetManagerOpen(true)}>
            {assetLabel}({assets.length}) & 配音({voices.length})
          </button>
          <button type="button" className="ep-btn ghost" onClick={() => void createEpisode()} disabled={busy}>
            + 新增分集
          </button>
          <button type="button" className="ep-btn ghost" onClick={() => void handleCompileSelected()} disabled={busy || (fishing&&selectedIds.size<2)}>
            {fishing?'合并所选 AI 片段':'合并大合集'}
          </button>
          {!fishing&&<label className="ep-concurrency">
            <span>并发 ·</span>
            <select value={concurrency} onChange={(e) => void handleConcurrencyChange(Number(e.target.value))}>
              {[1, 2, 3, 4, 5, 6].map((n) => (
                <option key={n} value={n}>
                  最多 {n} 路
                </option>
              ))}
            </select>
          </label>}
          <button
            type="button"
            className="ep-btn coral"
            onClick={() => void requestQuote(batchTargetIds)}
            disabled={busy || batchTargetIds.length === 0}
          >
            {fishing?'查看报价 · 已选 '+selectedIds.size+' 集':'▷ 一键批量报价制作'}
          </button>
        </div>
      </header>

      {/* Default voice reminder strip */}
      <div className="ep-substrip">
        <span>
          角色参考配音（HappyWan <code>Audio 1~5</code>）：
          <strong>
            {voices.length > 0
              ? `已就绪 ${voices.length} 条（${voices.slice(0, 3).map((v) => v.name).join(' / ')}${voices.length > 3 ? '…' : ''}）`
              : defaultVoice
                ? `${defaultVoice.name} (${defaultVoice.durationSec ? defaultVoice.durationSec.toFixed(1) + 's' : '已就绪'})`
                : '尚未导入参考音频'}
          </strong>
        </span>
        <button type="button" className="ep-link-btn" onClick={() => setAssetManagerOpen(true)}>
          {fishing?'导入角色图与配音 →':'管理 / 试听配音与动物资产 →'}
        </button>
      </div>

      </>}
      {banner && <div className={'ep-alert ' + banner.kind}>{banner.text}</div>}

      {/* Explicit Quote Confirmation Strip (preserves AGENTS.md ledger approval invariant) */}
      {pendingQuote && (
        <section ref={quoteBar} className="ep-quote-confirm-card" role="region" aria-label="分集批量报价确认">
          <div className="ep-quote-head">
            <div>
              <strong>
                待确认报价单 {pendingQuote.quote.quoteId} · {pendingQuote.quote.model} ({pendingQuote.quote.resolution})
              </strong>
              <span>
                {fishing&&<>{new Set(pendingQuote.boundShots.map(s=>s.episodeId)).size} 集 · {pendingQuote.quote.items.reduce((s,it)=>s+it.durationSeconds,0)} 秒 AI 画面 · </>}共 {pendingQuote.quote.items.length} 段镜头 · 合计 <b>{pendingQuote.quote.total}</b>
                {(() => {
                  const maxVoices = Math.max(0, ...pendingQuote.boundShots.map((s) => s.voiceAudioCount ?? (s.hasVoiceAudio ? 1 : 0)));
                  if (fishing) return maxVoices > 0 ? ' · 每镜最多 ' + maxVoices + ' 条参考音色' : ' · 无参考音色';
                  if (maxVoices > 1) return ` · 已自动附带 ${maxVoices} 条参考音色 (Audio 1~${maxVoices})`;
                  if (maxVoices === 1) return ' · 已自动附带 1 条参考音色 (Audio 1)';
                  return '';
                })()}
              </span>
            </div>
            <button type="button" className="ep-btn small ghost" onClick={() => setPendingQuote(null)} disabled={busy}>
              暂不生成
            </button>
          </div>
          <div className="ep-quote-items">
            {pendingQuote.quote.items.map((it) => (
              <div key={it.no} className="ep-quote-item-pill">
                <span>
                  #{it.no} {it.title} ({it.durationSeconds}s)
                </span>
                <b>{it.amount}</b>
              </div>
            ))}
          </div>
          {fishing&&<div className="fish-checklist">
            {pendingQuote.boundShots.map(b=><details key={b.itemNo}><summary>
              #{b.itemNo} · {fishingStories.find(s=>s.id===b.storyId)?.title} · {b.roleIds?.length??0} 张图 · {b.voiceIds?.length??0} 条声音 · 查看提示词
            </summary>
            {b.roleIds?.map((id,i)=><div key={id}>图 {i+1}　{assets.find(a=>a.assetId===id)?.displayName??'请核对参考图'}</div>)}
            {b.voiceIds?.map((id,i)=><div key={id}>Audio {i+1}　{voices.find(a=>a.id===id)?.name??'请核对配音'}</div>)}
            <p>{b.prompt}</p></details>)}
          </div>}
          {!pendingQuote.quote.readyToGenerate && (
            <div className="ep-alert error">通道未就绪：{pendingQuote.quote.notReadyReason}（请先到「设置」填写阿里云百炼 Key 与业务空间 ID）</div>
          )}
          <div className="ep-quote-confirm-bar">
            <input
              value={confirmText}
              onChange={(e) => setConfirmText(e.target.value)}
              placeholder={`输入确认原话，例如：费用 ${pendingQuote.quote.total} 我确认，开始生成`}
            />
            <button
              type="button"
              className="ep-btn coral"
              onClick={() => void confirmPendingQuote()}
              disabled={busy || !pendingQuote.quote.readyToGenerate || !confirmText.trim()}
            >
              确认金额并提交并发生成
            </button>
          </div>
        </section>
      )}

      {/* 4-Column Episode Card Grid */}
      {fishing ? <details className="fr-archive">
        <summary>分集管理与旧版工具</summary>
        <FishingRows episodes={episodes} selected={selectedIds} onToggle={toggleSelect} onOpen={setActiveEpisodeId} onAll={toggleSelectAllPending}
        all={allPendingSelected} pending={pendingEpisodes.length} busy={busy} onAssets={()=>setAssetManagerOpen(true)} onAdd={()=>void createEpisode()}
        onCompile={()=>void handleCompileSelected()} onQuote={()=>void requestQuote(batchTargetIds)}/>
        <details><summary>旧版手动起稿</summary><FishingStart onRead={onRead} onSelect={selectTemplate} onIdeas={()=>setIdeas(true)}/></details>
      </details>
        : episodes.length === 0 ? (
        <div className="ep-empty-board">
          <h3>还没有创建分集</h3>
          <p>
            你可以先在对话里和 AI 讨论定稿每集的<strong>「开场铺垫句」</strong>、出场角色与分镜（定稿后由 AI 通过 MCP 一键写入本宫格），或者直接点上方
            <strong>「+ 新增分集」</strong>手动建第 01 集。
          </p>
          <div className="ep-inline-btns">
            <button type="button" className="ep-btn coral" onClick={() => void createEpisode()}>
              + 创建第 01 集
            </button>
            <button type="button" className="ep-btn ghost" onClick={() => setAssetManagerOpen(true)}>
              查看 {assets.length} 张{assetLabel}图 & 导入主角配音
            </button>
          </div>
        </div>
      ) : (
        <div className="ep-grid">
          {episodes.map((ep) => {
            const checked = selectedIds.has(ep.id);
            const totalShotSec = ep.shots.reduce((sum, s) => sum + s.durationSeconds, 0);
            const displayDur = ep.composedDurationSec ?? (totalShotSec > 0 ? totalShotSec : null);
            return (
              <article
                key={ep.id}
                className={'ep-card ' + ep.status + (checked ? ' selected' : '')}
                onClick={() => setActiveEpisodeId(ep.id)}
              >
                <div className="ep-card-top">
                  <label
                    className="ep-card-check"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <input type="checkbox" checked={checked} onChange={() => toggleSelect(ep.id)} />
                    <span>第 {String(ep.episodeNo).padStart(2, '0')} 集</span>
                  </label>
                  <span className={'ep-status-pill ' + ep.status}>
                    {fishing?fishingStatus(ep):ep.status === 'ready'
                      ? '● 已成片'
                      : ep.status === 'failed'
                        ? '● 有失败'
                        : ep.status === 'in_progress'
                          ? '● 生产中'
                          : '● 待生产'}
                  </span>
                </div>

                {ep.fishing&&<div className="fish-meta">{ep.fishing.code||'未编号'} · {fishingStories.find(s=>s.id===ep.fishing!.storyId)?.title} · {ep.seriesMode==='serial'?'连载':'单篇'} · {ep.modelId==='happywan'?'HappyWan':'Wan 3.0'}
                  <div>{ep.fishing.ending==='gameplay'?(ep.fishing.recording&&ep.fishing.timeRange?'实机待剪辑':'待补实机'):'剧情收尾'} {ep.fishing.tags}</div></div>}
                <h4 className="ep-card-title" title={ep.title}>
                  {ep.title}
                </h4>
                <p className="ep-card-sub" title={ep.openingLine || ep.summary}>
                  {ep.openingLine ? `开场：“${ep.openingLine}”` : ep.summary || '点击进入编辑开场铺垫句与分镜'}
                </p>

                <div className="ep-card-progress-meta">
                  <span>{fishing?'已收片 '+ep.shots.filter(s=>s.jobState==='SAVED').length+'/'+ep.shots.length+' 镜':'进度 '+ep.progressPct+'%'}</span>
                  <span>
                    {ep.composedDurationSec ? '成片 ' : '预计 '}
                    {fmtDuration(displayDur)}
                  </span>
                </div>
                <div className="ep-progress-track">
                  <div className={'ep-progress-fill ' + ep.status} style={{ width: `${Math.max(4, ep.progressPct)}%` }} />
                </div>

                <div className="ep-stage-row">
                  {STAGE_LABELS.map(({ key, label }) => (
                    <span key={key} className={'ep-stage-pill ' + ep.stages[key]}>
                      {label}
                    </span>
                  ))}
                </div>

                <div className="ep-card-foot">
                  <span className="ep-card-cost">{fishing?fishingCosts(ep):'费用 '+fmtYuan(ep.costFen)}</span>
                  <span className="ep-card-enter">进入详情 ↗</span>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Episode Detail Modal */}
      {activeEpisode && (
        <EpisodeDetailModal
          projectId={projectId}
          episode={activeEpisode}
          episodes={episodes}
          assets={assets}
          voices={voices}
          onClose={() => setActiveEpisodeId(null)}
          onSaved={() => {if(fishing)setPendingQuote(null);void loadAll()}}
          onDeleted={() => {
            if (fishing) {
              setPendingQuote(null);
              setConfirmText('');
              setSelectedIds((old) => {
                const next = new Set(old);
                next.delete(activeEpisode.id);
                return next;
              });
            }
            setActiveEpisodeId(null);
            void loadAll();
          }}
          onRequestQuote={requestQuote}
        />
      )}

      {/* Animal Assets & Protagonist Voice Library Modal */}
      {assetManagerOpen && (
        <div
          className="modal-backdrop ep-modal-backdrop"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget && !busy) setAssetManagerOpen(false);
          }}
        >
          <div className="ep-detail-modal" role="dialog" aria-modal="true" aria-label={fishing?'钓鱼参考图库与配音':'动物资产与主角配音库'}>
            <header className="ep-detail-head">
              <div>
                <div className="ep-detail-kicker">
                  <span className="ep-no-badge">资产与配音中心</span>
                  <span className="ep-cost-badge">{fishing?'按出场顺序选择参考图和音频':'支持随时改名、导入咕嘎动物图与切换主角配音'}</span>
                </div>
                <h3>{fishing?'钓鱼参考图库':'动物资产图库'}（{assets.length} 张） & {fishing?'角色配音':'主角参考音频'}（{voices.length} 条）</h3>
              </div>
              <button className="icon-button" onClick={() => setAssetManagerOpen(false)} aria-label="关闭">
                <Icon name="close" />
              </button>
            </header>

            <div className="ep-detail-body">
              {/* Voice Section */}
              <section className="ep-sub-block" style={{ marginBottom: 18 }}>
                <div className="ep-sub-head">
                  <div>
                    <strong>角色参考配音库（HappyWan Audio 1~5，合计总时长 ≤ 45 秒）</strong>
                    <span className="ep-muted">{fishing?'仅使用钓鱼项目内导入的音频。单集可按顺序选择多条。':'已内置“我 / 糯糯 / 菲比”三常驻配音，也可继续导入新角色试音；在单集「资产与配音」里可多选绑定'}</span>
                  </div>
                  <div className="ep-inline-btns">
                    <input
                      className="ep-inline-input"
                      placeholder="音频名称（如：新角色-参考音色）"
                      value={newVoiceName}
                      onChange={(e) => setNewVoiceName(e.target.value)}
                    />
                    <label className="ep-btn small teal ep-upload-label">
                      + 导入本地 MP3/WAV
                      <input type="file" accept=".mp3,.wav,.m4a,audio/*" onChange={(e) => void handleUploadVoice(e)} />
                    </label>
                  </div>
                </div>

                {voicePreviewUrl && <audio className="ep-audio-player" controls src={voicePreviewUrl} />}

                {voices.length === 0 ? (
                  <p className="ep-empty-inline">暂未导入参考配音。从试音文件夹挑选最满意的 .mp3 点右上角导入即可。</p>
                ) : (
                  <div className="ep-voice-list">
                    {voices.map((v, idx) => (
                      <div key={v.id} className={'ep-voice-row ' + (v.isDefault ? 'default' : '')}>
                        <div>
                          <strong>
                            {v.name} {v.isDefault && <span className="ep-default-tag">默认 Audio 1</span>}
                            {!v.isDefault && idx < 5 && <span className="ep-default-tag">建议 Audio {idx + 1}</span>}
                          </strong>
                          <span className="ep-muted">
                            {v.durationSec ? `${v.durationSec.toFixed(1)}s` : ''} · {(v.bytes / 1024).toFixed(0)} KB
                            {v.notes ? ` · ${v.notes}` : ''}
                          </span>
                        </div>
                        <div className="ep-inline-btns">
                          <button type="button" className="ep-btn small" onClick={() => void previewVoice(v.id)}>
                            试听
                          </button>
                          {!v.isDefault && (
                            <button
                              type="button"
                              className="ep-btn small teal"
                              onClick={() =>
                                void window.lumi.call('episodeVoiceSetDefault', { projectId, voiceId: v.id }).then(() => loadAll())
                              }
                            >
                              设为默认
                            </button>
                          )}
                          <button
                            type="button"
                            className="icon-button small"
                            onClick={() =>
                              void window.lumi.call('episodeVoiceDelete', { projectId, voiceId: v.id }).then(() => loadAll())
                            }
                            aria-label="删除配音"
                          >
                            <Icon name="trash" size={14} />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>

              {/* Animal Assets Section */}
              <section className="ep-sub-block">
                <div className="ep-sub-head">
                  <div>
                    <strong>{fishing?'角色、道具与场景参考图':'角色与动物资产图库（点任意卡片可修改角色名称与比例说明）'}</strong>
                    <span className="ep-muted">{fishing?'导入本项目的角色、鱼竿或场景参考图':'后续新增的咕嘎动物图或其他跨界资产图，直接在此上传入库'}</span>
                  </div>
                  <div className="ep-inline-btns">
                    <input
                      className="ep-inline-input"
                      placeholder={fishing?'参考图名称，如小鱼侧面':'新动物名（如：咕嘎-长颈鹿）'}
                      value={newAssetName}
                      onChange={(e) => setNewAssetName(e.target.value)}
                    />
                    <input
                      className="ep-inline-input small"
                      placeholder="体型如：3米高"
                      value={newAssetScale}
                      onChange={(e) => setNewAssetScale(e.target.value)}
                    />
                    <label className="ep-btn small coral ep-upload-label">
                      {fishing?'+ 导入参考图':'+ 导入新动物图'}
                      <input type="file" accept=".png,.jpg,.jpeg,.webp,image/*" onChange={(e) => void handleUploadAsset(e)} />
                    </label>
                  </div>
                </div>

                {editingAsset && (
                  <div className="ep-asset-editor">
                    <div className="ep-row-2">
                      <label className="ep-field">
                        <span>显示名称（可随时自定义微调）</span>
                        <input
                          value={editingAsset.displayName}
                          onChange={(e) => setEditingAsset({ ...editingAsset, displayName: e.target.value })}
                        />
                      </label>
                      <label className="ep-field">
                        <span>默认体型/比例尺</span>
                        <input
                          value={editingAsset.scaleHint}
                          onChange={(e) => setEditingAsset({ ...editingAsset, scaleHint: e.target.value })}
                          placeholder="例如：3D写实毛绒 · 约3米高"
                        />
                      </label>
                    </div>
                    <div className="ep-row-2">
                      <label className="ep-field">
                        <span>拟声词/叫声白名单</span>
                        <input
                          value={editingAsset.voiceWhitelist}
                          onChange={(e) => setEditingAsset({ ...editingAsset, voiceWhitelist: e.target.value })}
                          placeholder={fishing?'例如小鱼、鱼妈':'例如：咕嘎 / 啾比 / 闷哼'}
                        />
                      </label>
                      <label className="ep-field">
                        <span>外观与人设备注</span>
                        <input
                          value={editingAsset.notes}
                          onChange={(e) => setEditingAsset({ ...editingAsset, notes: e.target.value })}
                        />
                      </label>
                    </div>
                    <div className="ep-inline-btns">
                      <button type="button" className="ep-btn small teal" onClick={() => void handleSaveAssetMeta()} disabled={busy}>
                        保存资产信息
                      </button>
                      {!editingAsset.isBuiltin && (
                        <button
                          type="button"
                          className="ep-btn small danger-ghost"
                          onClick={() =>
                            void window.lumi
                              .call('episodeAssetDelete', { projectId, assetId: editingAsset.assetId })
                              .then(() => {
                                setEditingAsset(null);
                                return loadAll();
                              })
                          }
                        >
                          删除自定义图
                        </button>
                      )}
                      <button type="button" className="ep-btn small ghost" onClick={() => setEditingAsset(null)}>
                        取消
                      </button>
                    </div>
                  </div>
                )}

                <div className="ep-asset-grid">
                  {assets.map((asset) => (
                    <button
                      key={asset.assetId}
                      type="button"
                      className={'ep-asset-card ' + (editingAsset?.assetId === asset.assetId ? 'selected' : '')}
                      onClick={() => setEditingAsset({ ...asset })}
                    >
                      <div className="ep-asset-thumb">
                        {asset.previewUrl ? <img src={asset.previewUrl} alt={asset.displayName} /> : <span>无图</span>}
                        <span className="ep-asset-cat">{asset.category}</span>
                      </div>
                      <div className="ep-asset-info">
                        <strong>{asset.displayName}</strong>
                        <span>{asset.scaleHint || asset.notes}</span>
                      </div>
                    </button>
                  ))}
                </div>
              </section>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
