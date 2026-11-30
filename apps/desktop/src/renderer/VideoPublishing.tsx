import React, { useState } from 'react';
import type { VideoQcResult } from '../../../../packages/contracts/src/video-qc.js';
import type { VideoJob } from './VideoQuoteCard.js';

export function VideoPublishing({ job, showFrames = false }: { job: VideoJob; showFrames?: boolean }) {
  const [title, setTitle] = useState<string | null>(null);
  const [second, setSecond] = useState(0);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState(false);
  const seconds =
    showFrames && job.qcJson ? Math.ceil(Math.min((JSON.parse(job.qcJson) as VideoQcResult).technical.durationSeconds, 120)) : 0;
  const run = async (method: string, params: { title: string } | { second: number }, success: string) => {
    setBusy(true);
    setError(false);
    setMessage('');
    try {
      await window.lumi.call(method, { jobId: job.id, ...params });
      setTitle(null);
      setMessage(success);
    } catch (cause) {
      setError(true);
      setMessage(
        String(cause).includes('VIDEO_COVER_EXISTS_OR_PENDING') ? '封面文件已存在或正在生成。' : '保存未完成，请核对成片状态后再试。',
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="video-publishing">
      <div className="video-publishing-title">
        <span>{job.publishTitle || '发布标题待定'}</span>
        {title === null && (
          <button className="text-button" onClick={() => setTitle(job.publishTitle ?? '')}>
            编辑发布标题
          </button>
        )}
      </div>
      {title !== null && (
        <form
          className="inline-field"
          onSubmit={(event) => {
            event.preventDefault();
            if (title.trim() && !busy) void run('videoSetTitle', { title }, '已保存发布标题。');
          }}
        >
          <input aria-label="发布标题" value={title} maxLength={120} onChange={(event) => setTitle(event.target.value)} />
          <button disabled={busy || !title.trim()}>保存标题</button>
          <button type="button" onClick={() => setTitle(null)} disabled={busy}>
            取消
          </button>
        </form>
      )}
      {job.coverPath && <img className="publishing-cover" src={'lumi-media://cover/' + job.id} alt="成片封面" />}
      {job.coverState === 'PENDING' && <small className="muted">正在截取封面…</small>}
      {job.coverState === 'FAILED' && <small className="muted">封面未保存。请先检查同名 JPG 文件。</small>}
      {seconds > 0 && !job.coverPath && job.coverState !== 'PENDING' && (
        <details>
          <summary>从抽帧图选择封面</summary>
          <img className="publishing-sheet" src={'lumi-media://sheet/' + job.id} alt="带秒数标记的成片抽帧图" />
          <div className="inline-field">
            <select aria-label="封面秒数" value={second} onChange={(event) => setSecond(Number(event.target.value))}>
              {Array.from({ length: seconds }, (_value, index) => (
                <option key={index} value={index}>
                  {index} 秒
                </option>
              ))}
            </select>
            <button disabled={busy} onClick={() => void run('videoSetCover', { second }, '已排队截取封面。')}>
              保存这一帧
            </button>
          </div>
        </details>
      )}
      {message && (
        <p className={'inline-message ' + (error ? 'error' : 'ok')} role="status">
          {message}
        </p>
      )}
    </div>
  );
}
