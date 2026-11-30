import React, { useEffect, useState } from 'react';
import { Icon, dateTime } from './ui.js';
import { JobStatus, modelLabel, yuan, type VideoJob } from './VideoQuoteCard.js';

/** Real video generation jobs of the current project (newest first). */
export function VideoJobsPanel({ projectId, cursor }: { projectId: string; cursor: unknown }) {
  const [jobs, setJobs] = useState<VideoJob[]>([]);
  useEffect(() => {
    let current = true;
    window.lumi.call('videoJobs', { projectId }).then((rows: VideoJob[]) => current && setJobs(rows)).catch(() => undefined);
    return () => { current = false; };
  }, [projectId, cursor]);
  const active = jobs.filter((j) => ['APPROVED', 'SENDING', 'ACCEPTED', 'RUNNING', 'SUCCEEDED'].includes(j.state)).length;
  const unknown = jobs.filter((j) => j.state === 'UNKNOWN');
  const saved = jobs.filter((j) => j.state === 'SAVED').length;
  return (
    <section className="video-jobs" aria-label="视频生成任务">
      <header className="page-top"><h2>视频生成</h2><span className="muted">按“对话中确认”的报价提交；结果不明的任务只查原任务，不会重发。</span></header>
      <div className="stats">
        <div className="stat"><div className="l">进行中</div><div className="v">{active}</div></div>
        <div className="stat"><div className="l">已存盘</div><div className="v">{saved}</div></div>
        <div className="stat"><div className="l">待核对</div><div className={'v' + (unknown.length ? ' warn-text' : '')}>{unknown.length}<small>{unknown.length ? '可能已扣费 ' + yuan(unknown.reduce((s, j) => s + j.amountFen, 0)) : ''}</small></div></div>
        <div className="stat"><div className="l">已确认金额</div><div className="v">{yuan(jobs.filter((j) => j.state !== 'REJECTED').reduce((s, j) => s + j.amountFen, 0))}</div></div>
      </div>
      <div className="tbl jobs-tbl">
        <div className="tr h"><span>条目</span><span>模型</span><span>状态</span><span>费用</span><span>时间</span></div>
        {jobs.length === 0 && <div className="tr"><span className="muted">还没有真实生成任务。在对话里确认报价后会出现在这里。</span></div>}
        {jobs.map((job) => (
          <div className="tr" key={job.id}>
            <span className="cell-title">
              <b>{job.title}</b>
              <small className="muted">{job.category} · {job.durationSeconds} 秒 · {job.resolution.toUpperCase()}</small>
              {job.state === 'SAVED' && <button className="text-button" onClick={() => void window.lumi.call('revealVideo', { jobId: job.id })}><Icon name="folder" size={13} />打开所在文件夹</button>}
            </span>
            <span>{modelLabel(job.modelId)}</span>
            <span><JobStatus state={job.state} /></span>
            <span className="mono">{yuan(job.amountFen)}</span>
            <span className="mono">{dateTime(job.createdAt)}</span>
          </div>
        ))}
      </div>
    </section>
  );
}
