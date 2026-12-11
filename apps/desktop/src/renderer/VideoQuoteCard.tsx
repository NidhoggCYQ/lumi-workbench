import React from 'react';
import { canGenerateVideo, VIDEO_REQUOTE_MESSAGE } from '../../../../packages/contracts/src/video-settings.js';
import { Icon } from './ui.js';
import { VideoQuality } from './VideoQuality.js';
import { VideoPublishing } from './VideoPublishing.js';

export type VideoJob = {
  id: string;
  itemNo: number;
  title: string;
  state: string;
  amountFen: number;
  modelId: string;
  category: string;
  filePath: string | null;
  errorCode: string | null;
  errorMessage: string | null;
  createdAt: number;
  resolution: string;
  durationSeconds: number;
  channel: 'seedance' | 'wan';
  qcState?: string;
  qcJson?: string | null;
  publishTitle?: string | null;
  coverPath?: string | null;
  coverState?: string | null;
  reviewStatus?: 'APPROVED' | 'DISCARDED' | null;
  reviewAccount?: string | null;
};
export type VideoQuote = {
  id: string;
  assistantId: string;
  modelId: string;
  resolution: string;
  totalFen: number;
  status: string;
  createdAt: number;
  canvasNodeId?: string | null;
  items: { no: number; title: string; durationSeconds: number; amountFen: number; basis: string; ratio: string }[];
  jobs: VideoJob[];
  confirmations: { userText: string; amountFen: number; createdAt: number }[];
  closedItems?: { itemNo: number; replacementQuoteId: string | null }[];
};

export const yuan = (fen: number) => '¥' + (fen / 100).toFixed(2);

/** Plain-language status per job state. `tone` maps to the shared status colours. */
export const JOB_STATE: Record<string, { label: string; tone: string }> = {
  APPROVED: { label: '已确认 · 待提交', tone: 'run' },
  SENDING: { label: '提交中', tone: 'run' },
  ACCEPTED: { label: '平台已受理 · 排队', tone: 'run' },
  RUNNING: { label: '生成中', tone: 'run' },
  SUCCEEDED: { label: '生成成功 · 下载中', tone: 'run' },
  SAVED: { label: '已存盘', tone: 'ok' },
  FAILED: { label: '生成失败', tone: 'error' },
  CANCELLED: { label: '已取消', tone: 'idle' },
  EXPIRED: { label: '已过期', tone: 'idle' },
  REJECTED: { label: '平台拒绝 · 未扣费', tone: 'error' },
  UNKNOWN: { label: '结果不明 · 可能已扣费', tone: 'unknown' },
  VOID_NOT_CREATED: { label: '已确认未创建', tone: 'idle' },
};

/** Only count videos that actually generated successfully (exclude FAILED/REJECTED/VOID/in-progress). */
export const isBillableVideo = (job: VideoJob) => job.state === 'SAVED' || job.state === 'SUCCEEDED';

export function JobStatus({ state }: { state: string }) {
  const entry = JOB_STATE[state] ?? { label: state, tone: 'idle' };
  return <span className={'status ' + entry.tone}>{entry.label}</span>;
}

const MODEL_LABEL: Record<string, string> = {
  'seedance-2.0': 'Seedance 2.0',
  'seedance-2.0-fast': 'Seedance 2.0 Fast',
  'seedance-2.0-mini': 'Seedance 2.0 Mini',
  'seedance-2.5': 'Seedance 2.5',
  'seedance-2.5-flash': 'Seedance 2.5 Flash',
  'wan-3.0': 'Wan 3.0',
  'wan-3.0-prime': 'Wan 3.0 Prime',
  happywan: 'HappyWan',
};
export const modelLabel = (id: string) => MODEL_LABEL[id] ?? id;

const fileName = (file: string) => file.split(/[\\/]/).at(-1) ?? file;

export function VideoQuoteCard({ quote }: { quote: VideoQuote }) {
  const jobByItem = new Map(quote.jobs.map((job) => [job.itemNo, job]));
  const closed = new Map(quote.closedItems?.map((item) => [item.itemNo, item]));
  const items = quote.items.filter((item) => closed.get(item.no)?.replacementQuoteId !== null);
  const needsRequote = quote.status === 'OPEN' && !canGenerateVideo(quote.modelId, quote.resolution);
  if (!items.length) return null;
  return (
    <article className="card video-quote" aria-label="报价">
      <header className="vq-hd">
        <Icon name="wallet" size={15} />
        <b>报价</b>
        <span className="vq-spec">
          {modelLabel(quote.modelId)} · {quote.resolution.toUpperCase()}
        </span>
        <span className="vq-id mono">{quote.id}</span>
      </header>
      <ol className="vq-items">
        {items.map((item) => {
          const job = jobByItem.get(item.no);
          const revision = closed.get(item.no);
          return (
            <li key={item.no}>
              <span className="num">{item.no}</span>
              <span className="vq-title">
                <span>{item.title}</span>
                <small>
                  {item.durationSeconds} 秒 · {item.ratio} · {item.basis}
                </small>
                {job?.state === 'SAVED' && job.filePath && (
                  <button className="text-button vq-file" onClick={() => void window.lumi.call('revealVideo', { jobId: job.id })}>
                    <Icon name="folder" size={13} />
                    {fileName(job.filePath)}
                  </button>
                )}
                {job?.state === 'SAVED' && <VideoQuality state={job.qcState} json={job.qcJson} />}
                {job?.state === 'SAVED' && <VideoPublishing job={job} showFrames />}
                {job && ['FAILED', 'REJECTED', 'VOID_NOT_CREATED'].includes(job.state) && job.errorMessage && (
                  <small className="vq-error">{job.errorMessage}</small>
                )}
              </span>
              {job ? (
                <JobStatus state={job.state} />
              ) : revision ? (
                <span className="status idle">已换新报价</span>
              ) : (
                needsRequote && <span className="status idle">需重新报价</span>
              )}
              <span className="vq-amount mono">{yuan(item.amountFen)}</span>
            </li>
          );
        })}
      </ol>
      <div className="vq-total">
        <span>
          {closed.size ? '原报价合计' : '合计'} {quote.items.length} 条
        </span>
        <b>{yuan(quote.totalFen)}</b>
      </div>
      <footer className="vq-foot">
        {quote.confirmations.length > 0 && (
          <span className="vq-confirmed">
            <Icon name="check" size={13} />
            已在对话中确认 {quote.confirmations.map((c) => yuan(c.amountFen)).join('、')}
          </span>
        )}
        <span className="muted">
          {quote.status === 'CLOSED'
            ? '这份报价已结束'
            : quote.status === 'CONFIRMED'
              ? '全部条目已确认'
              : needsRequote
                ? VIDEO_REQUOTE_MESSAGE
                : '在对话中确认本报价的有效条目后开始生成'}
          {' · 按官方价目表计算，生成后按平台实际用量对账'}
        </span>
      </footer>
    </article>
  );
}

/** Confirmation shortcuts belong to the latest quote, even if an older quote is still open. */
export function quickReplies(quotes: VideoQuote[]): string[] {
  const open = quotes.at(-1);
  if (open?.status !== 'OPEN' || !canGenerateVideo(open.modelId, open.resolution)) return [];
  const unavailable = new Set([...open.jobs.map(({ itemNo }) => itemNo), ...(open.closedItems ?? []).map(({ itemNo }) => itemNo)]);
  const remaining = open.items.filter((item) => !unavailable.has(item.no));
  if (!remaining.length) return [];
  const sum = remaining.reduce((total, item) => total + item.amountFen, 0);
  const replies = [open.canvasNodeId ? `确认画布报价 ${open.id}，${yuan(sum)}，开始生成` : `确认 ${yuan(sum)}，开始生成（${open.id}）`];
  if (remaining.length > 1) {
    const first = remaining[0]!;
    replies.push(`先生成第 ${first.no} 条，${yuan(first.amountFen)} 我确认（${open.id}）`);
  }
  replies.push('先改一下提示词');
  return replies;
}
