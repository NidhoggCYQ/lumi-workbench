import React from 'react';
import type { VideoQcResult } from '../../../../packages/contracts/src/video-qc.js';

export function VideoQuality({ state, json }: { state: string | undefined; json: string | null | undefined }) {
  if (state !== 'DONE' || !json) return <small className="muted">{state === 'PENDING' ? '等待自动质检' : '质检未核'}</small>;
  const { cuts, technical } = JSON.parse(json) as VideoQcResult;
  const cutText = cuts.length
    ? `检测到切镜 ${cuts.length} 处（${cuts.map((time) => time.toFixed(2).replace(/\.?0+$/, '') + 's').join('、')}）`
    : '未发现切镜';
  const fps = technical.fps ? ` · ${Number(technical.fps.toFixed(1))} fps` : '';
  return (
    <small className="muted">
      {cutText} · {Number(technical.durationSeconds.toFixed(2))} 秒 · {technical.width}×{technical.height}
      {fps}
      {' · '}
      {technical.hasAudio ? '有音轨' : '无音轨'}
    </small>
  );
}
