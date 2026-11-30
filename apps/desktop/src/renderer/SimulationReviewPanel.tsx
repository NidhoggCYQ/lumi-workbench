import React, { useEffect, useState } from 'react';
import type { SimulationResult } from '../../../../packages/contracts/src/simulation-result.js';
import { Empty, Icon, Status, shortId } from './ui.js';

function Preview({ result, onChange }: { result: SimulationResult; onChange: () => Promise<unknown> }) {
  const { projectId, batchId, sha256 } = result;
  const [src, setSrc] = useState('');
  const [error, setError] = useState('');
  const [played, setPlayed] = useState(false);
  const [listened, setListened] = useState(false);
  const [busy, setBusy] = useState(false);
  const [archive, setArchive] = useState<{ file: string; manifest: string } | null>(null);
  const [loadFailure, setLoadFailure] = useState(false);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let active = true;
    let url = '';
    void window.lumi
      .call('previewSimulationResult', { projectId, batchId, sha256 })
      .then((clip) => {
        if (!active) return;
        const bytes = Uint8Array.from(atob(clip.base64), (value) => value.charCodeAt(0));
        url = URL.createObjectURL(new Blob([bytes], { type: clip.mime }));
        setSrc(url);
      })
      .catch((failure) => {
        if (!active) return;
        setSrc('');
        setPlayed(false);
        setLoadFailure(true);
        setError(
          String(failure).includes('SIMULATION_FILE_CHANGED')
            ? '本地文件与原任务指纹不一致。请核对文件位置。'
            : '找不到已记录的测试片。可以按原任务重新核对收片。',
        );
      });
    return () => {
      active = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [projectId, batchId, sha256, reload]);

  const perform = async (action: () => Promise<unknown>) => {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await action();
      await onChange();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : '操作未完成');
    } finally {
      setBusy(false);
    }
  };
  const review = (decision: 'PASSED' | 'REJECTED') =>
    perform(() => window.lumi.call('reviewSimulationResult', { projectId, batchId, sha256, decision, watched: played, listened }));

  return (
    <article className="card simulation-preview" aria-label="本地测试片">
      <header className="card-header">
        <strong>{result.title}</strong>
        <span className="tag">离线测试素材</span>
      </header>
      <div className="review-package-body">
        <div className="simulation-player">
          {src ? (
            <video
              aria-label="测试片预览"
              src={src}
              controls
              playsInline
              preload="metadata"
              onEnded={() => setPlayed(true)}
              onError={() => setError('本机播放失败，仍可查看文件校验与来源。')}
            />
          ) : (
            <span>{error ? '预览不可用' : '正在读取测试片…'}</span>
          )}
        </div>
        <p className="muted">
          固定测试片 · {result.metadata?.width} × {result.metadata?.height} · {(result.metadata?.durationMs ?? 0) / 1000} 秒 ·{' '}
          {result.metadata?.hasAudio ? '含音轨' : '无音轨'}
        </p>
        <div className="review-dimensions">
          <Status axis="storage" state={loadFailure ? 'OFFLINE' : 'SAVED'} />
          <Status axis="review" state={result.review} />
          <Status axis="delivery" state={result.archivedAt ? 'DELIVERED' : 'NOT_DELIVERED'} />
        </div>
        <details className="evidence-details">
          <summary>文件校验与原任务</summary>
          <dl className="metadata">
            <dt>任务 ID</dt>
            <dd className="mono wrap">{result.taskId}</dd>
            <dt>SHA-256</dt>
            <dd className="mono wrap">{sha256}</dd>
            <dt>文件大小</dt>
            <dd>{result.bytes} B</dd>
          </dl>
        </details>
        {error && (
          <p className="field-error" role="alert">
            {error}
          </p>
        )}
        {loadFailure && (
          <button
            className="outline"
            disabled={busy}
            onClick={() =>
              void perform(async () => {
                await window.lumi.call('receiveSimulationResult', { projectId, batchId });
                setLoadFailure(false);
                setReload((count) => count + 1);
              })
            }
          >
            按原任务核对收片
          </button>
        )}
        {!result.archivedAt && !loadFailure && (
          <div className="simulation-actions">
            {result.metadata?.hasAudio && (
              <label>
                <input type="checkbox" checked={listened} onChange={(event) => setListened(event.target.checked)} />
                声音已听完
              </label>
            )}
            {result.review !== 'PASSED' && (
              <button
                className="primary"
                disabled={busy || !played || Boolean(result.metadata?.hasAudio && !listened)}
                onClick={() => void review('PASSED')}
              >
                记录已看完并通过
              </button>
            )}
            {result.review !== 'REJECTED' && (
              <button className="outline" disabled={busy || !src} onClick={() => void review('REJECTED')}>
                标记未通过
              </button>
            )}
            {result.review === 'PASSED' && (
              <button
                className="primary"
                disabled={busy}
                onClick={() =>
                  void perform(async () => {
                    setArchive(await window.lumi.call('archiveSimulationResult', { projectId, batchId, sha256 }));
                  })
                }
              >
                归档测试片
              </button>
            )}
          </div>
        )}
        {result.review !== 'PASSED' && !played && <p className="muted">播放到结尾后可以记录审核通过。</p>}
        {result.archivedAt && <p className="muted">已归档到当前开发资料的 simulation-archive 目录。</p>}
        {archive && (
          <dl className="metadata">
            <dt>归档文件</dt>
            <dd className="mono wrap">{archive.file}</dd>
            <dt>作品记录</dt>
            <dd className="mono wrap">{archive.manifest}</dd>
          </dl>
        )}
      </div>
    </article>
  );
}

export function SimulationReviewPanel({
  results,
  selected,
  onSelect,
  onChange,
}: {
  results: SimulationResult[];
  selected: string | null;
  onSelect: (batchId: string) => void;
  onChange: () => Promise<unknown>;
}) {
  const saved = results.filter((result) => result.metadata);
  const result = saved.find((result) => result.batchId === selected) ?? saved[0];
  return (
    <div className="review-page">
      <header className="page-heading">
        <div>
          <h2>审核与作品</h2>
          <p>播放测试片后记录审核，审核通过后可以归档。</p>
        </div>
        <span className="tag">当前 {saved.length} 份可审核测试片</span>
      </header>
      {!result ? (
        <Empty icon="review" title="还没有可审核的测试片">
          原任务受理后，可在批次里收取模拟测试片。
        </Empty>
      ) : (
        <>
          {saved.length > 1 && (
            <label className="form-label">
              选择原批次
              <select value={result.batchId} onChange={(event) => onSelect(event.target.value)}>
                {saved.map((item) => (
                  <option key={item.batchId} value={item.batchId}>
                    {item.title} · {shortId(item.batchId)}
                  </option>
                ))}
              </select>
            </label>
          )}
          <Preview key={result.batchId + result.sha256} result={result} onChange={onChange} />
        </>
      )}
    </div>
  );
}
