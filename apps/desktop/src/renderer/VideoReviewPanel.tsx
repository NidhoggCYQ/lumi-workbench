import React, { useEffect, useState } from 'react';
import { accountColorOf, type AccountColor } from '../../../../packages/contracts/src/video-publishing.js';
import { dateTime } from './ui.js';
import type { PublishAccount } from './PublishAccounts.js';
import { VideoPublishing } from './VideoPublishing.js';
import { VideoQuality } from './VideoQuality.js';
import type { VideoJob } from './VideoQuoteCard.js';

type ReviewAction = {
  action: string;
  createdAt: number;
  detail: { watched?: boolean; heard?: boolean; account?: string | null };
};
const REVIEW_ERRORS: Record<string, string> = {
  VIDEO_REVIEW_FILE_CHANGED: '文件校验失败，原文件仍保留。请先核对成片。',
  VIDEO_REVIEW_FILE_EXISTS: '目标位置已有同名文件，原文件仍保留。',
  VIDEO_REVIEW_ACCOUNT_UNKNOWN: '发布账号已变更，请重新选择。',
  VIDEO_REVIEW_BUSY: '封面或文件正在处理，请稍后重试。',
};
const REVIEW_LABELS: Record<string, string> = {
  APPROVED: '已通过',
  DISCARDED: '已废弃',
  REVIEW_APPROVE: '审核通过',
  REVIEW_DISCARD: '移入废片',
};

function resolveAccountColor(accounts: PublishAccount[], suffix: string | null | undefined): AccountColor | null {
  if (!suffix) return null;
  const index = accounts.findIndex((item) => item.suffix === suffix);
  if (index >= 0) return accountColorOf(accounts[index]!, index);
  return accountColorOf({ suffix }, 0);
}

function ReviewDetails({
  job,
  accounts,
  cursor,
  onChange,
}: {
  job: VideoJob;
  accounts: PublishAccount[];
  cursor: unknown;
  onChange: (job: VideoJob) => void;
}) {
  const [actions, setActions] = useState<ReviewAction[]>([]);
  const [watched, setWatched] = useState(false);
  const [heard, setHeard] = useState(false);
  const [account, setAccount] = useState(job.reviewAccount ?? '');
  const [discarding, setDiscarding] = useState(false);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState('');
  useEffect(() => {
    let active = true;
    void window.lumi
      .call('videoReviewRecord', { jobId: job.id })
      .then((result: { actions: ReviewAction[] }) => {
        if (active) setActions(result.actions.filter((entry) => ['REVIEW_APPROVE', 'REVIEW_DISCARD'].includes(entry.action)));
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [job.id, cursor]);

  const submit = async (action: 'approve' | 'discard') => {
    setBusy(true);
    setFeedback('');
    try {
      const result = await window.lumi.call('videoReview', {
        jobId: job.id,
        action,
        watched,
        heard,
        ...(action === 'approve' ? { account } : {}),
      });
      onChange(result);
      setDiscarding(false);
      setFeedback(action === 'approve' ? '审核通过，已按账号整理文件。' : '成片已移入废片目录。');
    } catch (error) {
      const message = String(error);
      const code = Object.keys(REVIEW_ERRORS).find((key) => message.includes(key));
      setFeedback(code ? REVIEW_ERRORS[code]! : '审核操作未完成。');
    } finally {
      setBusy(false);
    }
  };

  const selectedColor = resolveAccountColor(accounts, account);

  return (
    <>
      <div className="review-video-player">
        <video key={job.filePath} controls preload="metadata" src={'lumi-media://job/' + job.id} aria-label="成片预览" />
      </div>
      <div className="review-video-details">
        <b>{job.filePath?.split(/[\\/]/).at(-1) ?? job.title}</b>
        <small className="review-file-path muted">{job.filePath}</small>
        <VideoQuality state={job.qcState} json={job.qcJson} />
        <VideoPublishing job={job} showFrames />
        <div className="review-flags">
          <label>
            <input type="checkbox" checked={watched} onChange={(event) => setWatched(event.target.checked)} />
            已看完
          </label>
          <label>
            <input type="checkbox" checked={heard} onChange={(event) => setHeard(event.target.checked)} />
            已听
          </label>
        </div>
        <select
          className={selectedColor ? 'account-pill account-color-' + selectedColor : undefined}
          aria-label="发布账号"
          value={account}
          onChange={(event) => setAccount(event.target.value)}
        >
          <option value="">选择发布账号</option>
          {accounts.map((item) => (
            <option key={item.suffix} value={item.suffix}>
              {item.name}
            </option>
          ))}
        </select>
        {!accounts.length && <small className="muted">在「设置 → 存放与资料」添加发布账号。</small>}
        <button
          className="primary"
          disabled={busy || !watched || !heard || !accounts.some((item) => item.suffix === account)}
          onClick={() => void submit('approve')}
        >
          通过并整理文件
        </button>
        {job.reviewStatus !== 'DISCARDED' &&
          (!discarding ? (
            <button disabled={busy} onClick={() => setDiscarding(true)}>
              废弃
            </button>
          ) : (
            <div className="review-discard">
              <small>将成片和封面移到同类别的「废片」文件夹。</small>
              <div className="inline-field">
                <button disabled={busy} onClick={() => void submit('discard')}>
                  确认废弃
                </button>
                <button disabled={busy} onClick={() => setDiscarding(false)}>
                  取消
                </button>
              </div>
            </div>
          ))}
        {feedback && <p role="status">{feedback}</p>}
        <details>
          <summary>检查记录</summary>
          {!actions.length && <p className="muted">暂无人工审核记录。</p>}
          <ul>
            {actions.map((entry, index) => (
              <li key={entry.createdAt + ':' + index}>
                {dateTime(entry.createdAt)} · {REVIEW_LABELS[entry.action]} · {entry.detail.watched ? '已看完' : '画面未核'}
                {' · '}
                {entry.detail.heard ? '已听' : '声音未核'}
                {entry.detail.account && ' · ' + entry.detail.account}
              </li>
            ))}
          </ul>
        </details>
      </div>
    </>
  );
}

export function VideoReviewPanel({ projectId, cursor }: { projectId: string; cursor: unknown }) {
  const [jobs, setJobs] = useState<VideoJob[]>([]);
  const [accounts, setAccounts] = useState<PublishAccount[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    void window.lumi
      .call('videoJobs', { projectId })
      .then((rows: VideoJob[]) => {
        if (active) setJobs(rows.filter((job) => job.state === 'SAVED'));
      })
      .catch(() => undefined);
    void window.lumi
      .call('videoPublishAccounts')
      .then((view: { accounts: PublishAccount[] }) => {
        if (active) setAccounts(view.accounts);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [projectId, cursor]);
  const job = jobs.find((row) => row.id === selected) ?? jobs[0];

  return (
    <section className="video-review" aria-label="成片审核">
      <header className="page-top">
        <h2>成片审核</h2>
      </header>
      {job ? (
        <div className="video-review-layout">
          <nav aria-label="已存盘成片">
            {jobs.map((row) => {
              const badgeColor = resolveAccountColor(accounts, row.reviewAccount);
              const statusClass =
                row.reviewStatus === 'APPROVED' ? 'status ok' : row.reviewStatus === 'DISCARDED' ? 'status warn' : 'status info';
              return (
                <button key={row.id} className="review-clip" aria-pressed={row.id === job.id} onClick={() => setSelected(row.id)}>
                  <b>{row.title}</b>
                  <span className="review-clip-meta">
                    <span className={statusClass}>{row.reviewStatus ? REVIEW_LABELS[row.reviewStatus] : '待审核'}</span>
                    {row.reviewAccount && badgeColor && (
                      <span className={'account-badge account-color-' + badgeColor}>
                        <i className="account-dot" />
                        {row.reviewAccount}
                      </span>
                    )}
                  </span>
                </button>
              );
            })}
          </nav>
          <ReviewDetails
            key={job.id}
            job={job}
            accounts={accounts}
            cursor={cursor}
            onChange={(updated) => setJobs((rows) => rows.map((row) => (row.id === updated.id ? updated : row)))}
          />
        </div>
      ) : (
        <p className="muted">生成并存盘的成片会出现在这里。</p>
      )}
    </section>
  );
}
