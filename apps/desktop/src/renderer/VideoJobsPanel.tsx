import React, { useEffect, useState } from 'react';
import { Icon, dateTime } from './ui.js';
import { isBillableVideo, JobStatus, modelLabel, yuan, type VideoJob } from './VideoQuoteCard.js';
import { VideoQuality } from './VideoQuality.js';

const RECOVERY_ERRORS: Record<string, string> = {
  VIDEO_PLATFORM_TASK_NOT_FOUND: '平台查不到这个任务号。请核对任务号和业务空间。',
  VIDEO_TASK_ID_IN_USE: '这个任务号已关联到另一条任务。',
  VIDEO_CHANNEL_NOT_READY: '请先在「模型与 Key」核对这个通道的配置。',
  VIDEO_TASK_LOOKUP_FAILED: '暂时无法查询平台。请检查网络或 Key 后再试。',
  VIDEO_JOB_STATE_CONFLICT: '任务状态已更新，请刷新后查看。',
};

function UnknownJobActions({ job, onUpdated }: { job: VideoJob; onUpdated: (job: VideoJob) => void }) {
  const [action, setAction] = useState<'attach' | 'void' | null>(null);
  const [taskId, setTaskId] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const consolePlace = job.channel === 'seedance' ? '方舟控制台「视频生成任务」' : '百炼控制台「任务管理」';

  const submit = async (method: 'videoAttachTask' | 'videoMarkNotCreated', details: Record<string, string>) => {
    setBusy(true);
    setError('');
    try {
      const updated = await window.lumi.call(method, { jobId: job.id, ...details });
      onUpdated(updated);
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : String(cause);
      const code = Object.keys(RECOVERY_ERRORS).find((entry) => message.includes(entry));
      setError(code ? RECOVERY_ERRORS[code]! : '这次处理未完成，请核对任务后再试。');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="job-recovery">
      <small className="muted">到{consolePlace}查询原任务。</small>
      {action === null && (
        <div className="job-recovery-actions">
          <button
            onClick={() => {
              setError('');
              setAction('attach');
            }}
          >
            填入平台任务号
          </button>
          <button
            onClick={() => {
              setError('');
              setAction('void');
            }}
          >
            我已在平台确认没有这条任务
          </button>
        </div>
      )}
      {action === 'attach' && (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            if (!busy && /^[A-Za-z0-9_-]{1,128}$/.test(taskId.trim())) {
              void submit('videoAttachTask', { taskId: taskId.trim() });
            }
          }}
        >
          <label>
            <span>平台任务号</span>
            <input value={taskId} maxLength={128} disabled={busy} onChange={(event) => setTaskId(event.target.value)} />
          </label>
          <div className="job-recovery-actions">
            <button className="primary" disabled={busy || !/^[A-Za-z0-9_-]{1,128}$/.test(taskId.trim())}>
              核对并继续跟进
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setError('');
                setAction(null);
              }}
            >
              取消
            </button>
          </div>
        </form>
      )}
      {action === 'void' && (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            if (!busy) void submit('videoMarkNotCreated', { note: note.trim() || '已在平台控制台核对，未找到原任务。' });
          }}
        >
          <p>确认后，这条任务停止查询并释放并发名额。如果平台其实已生成，仍会产生费用。</p>
          <label>
            <span>核对备注（选填）</span>
            <input value={note} maxLength={500} disabled={busy} onChange={(event) => setNote(event.target.value)} />
          </label>
          <div className="job-recovery-actions">
            <button className="primary" disabled={busy}>
              确认未创建
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setError('');
                setAction(null);
              }}
            >
              取消
            </button>
          </div>
        </form>
      )}
      {error && (
        <p className="inline-message error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

/** Real video generation jobs of the current project (newest first). */
export function VideoJobsPanel({ projectId, cursor }: { projectId: string; cursor: unknown }) {
  const [jobs, setJobs] = useState<VideoJob[]>([]);
  useEffect(() => {
    let current = true;
    window.lumi
      .call('videoJobs', { projectId })
      .then((rows: VideoJob[]) => current && setJobs(rows))
      .catch(() => undefined);
    return () => {
      current = false;
    };
  }, [projectId, cursor]);
  const active = jobs.filter((j) => ['APPROVED', 'SENDING', 'ACCEPTED', 'RUNNING', 'SUCCEEDED'].includes(j.state)).length;
  const unknown = jobs.filter((j) => j.state === 'UNKNOWN');
  const saved = jobs.filter((j) => j.state === 'SAVED').length;
  return (
    <section className="video-jobs" aria-label="视频生成任务">
      <header className="page-top">
        <h2>视频生成</h2>
        <span className="muted">按“对话中确认”的报价提交；结果不明的任务只查原任务，不会重发。</span>
      </header>
      <div className="stats">
        <div className="stat">
          <div className="l">进行中</div>
          <div className="v">{active}</div>
        </div>
        <div className="stat">
          <div className="l">已存盘</div>
          <div className="v">{saved}</div>
        </div>
        <div className="stat">
          <div className="l">待核对</div>
          <div className={'v' + (unknown.length ? ' warn-text' : '')}>
            {unknown.length}
            <small>{unknown.length ? '可能已扣费 ' + yuan(unknown.reduce((s, j) => s + j.amountFen, 0)) : ''}</small>
          </div>
        </div>
        <div className="stat">
          <div className="l">已确认金额</div>
          <div className="v">{yuan(jobs.filter(isBillableVideo).reduce((s, j) => s + j.amountFen, 0))}</div>
        </div>
      </div>
      <div className="tbl jobs-tbl">
        <div className="tr h">
          <span>条目</span>
          <span>模型</span>
          <span>状态</span>
          <span>费用</span>
          <span>时间</span>
        </div>
        {jobs.length === 0 && (
          <div className="tr">
            <span className="muted">还没有真实生成任务。在对话里确认报价后会出现在这里。</span>
          </div>
        )}
        {jobs.map((job) => (
          <div className="tr" key={job.id}>
            <span className="cell-title">
              <b>{job.title}</b>
              <small className="muted">
                {job.category} · {job.durationSeconds} 秒 · {job.resolution.toUpperCase()}
              </small>
              {job.state === 'VOID_NOT_CREATED' && job.errorMessage && <small className="muted">{job.errorMessage}</small>}
              {job.state === 'SAVED' && (
                <button className="text-button" onClick={() => void window.lumi.call('revealVideo', { jobId: job.id })}>
                  <Icon name="folder" size={13} />
                  打开所在文件夹
                </button>
              )}
              {job.state === 'SAVED' && <VideoQuality state={job.qcState} json={job.qcJson} />}
            </span>
            <span>{modelLabel(job.modelId)}</span>
            <span>
              <JobStatus state={job.state} />
            </span>
            <span className="mono">{isBillableVideo(job) ? yuan(job.amountFen) : '—'}</span>
            <span className="mono">{dateTime(job.createdAt)}</span>
            {job.state === 'UNKNOWN' && (
              <UnknownJobActions
                job={job}
                onUpdated={(updated) => setJobs((rows) => rows.map((row) => (row.id === updated.id ? updated : row)))}
              />
            )}
          </div>
        ))}
      </div>
    </section>
  );
}
