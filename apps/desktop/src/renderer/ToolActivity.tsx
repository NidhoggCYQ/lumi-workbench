import React from 'react';
import { Icon } from './ui.js';
import type { ToolTrace } from '../../../../packages/contracts/src/workspace.js';
const labels: Record<string, string> = {
  lumi_project_read: '读取项目',
  lumi_context_read: '核对剧情全文',
  lumi_assets_search: '核对参考文件',
  lumi_batch_query: '查询原批次',
  lumi_media_command: '修改本地画布',
  lumi_story_draft: '保存制作方案',
  lumi_video_models: '读取视频模型与价目',
  lumi_quote_create: '生成报价',
  lumi_quote_confirm: '核对你的确认并提交',
  lumi_video_status: '查询生成进度',
  lumi_video_qc: '读取成片质检',
  lumi_video_title_set: '核对发布标题',
  lumi_video_cover_set: '排队生成封面',
};
export function ToolActivity({ traces }: { traces: ToolTrace[] }) {
  if (!traces.length) return null;
  const pending = traces.some((trace) => trace.status === 'RUNNING');
  const plan = traces.some((trace) => trace.tool === 'lumi_story_draft');
  const media = traces.some((trace) => trace.tool === 'lumi_media_command');
  // Only a successful confirmation submits anything; say so instead of the default "nothing submitted".
  const submitted = traces.some((trace) => trace.tool === 'lumi_quote_confirm' && trace.status === 'SUCCEEDED');
  const quoted = traces.some((trace) => trace.tool === 'lumi_quote_create' && trace.status === 'SUCCEEDED');
  const scope = submitted
    ? '你已在对话中确认 · 已提交生成'
    : (media ? '本地画布修改' : plan ? '本地制作方案' : quoted ? '报价' : '只读') + ' · 未提交生成';
  return (
    <details className="tool-activity" open={pending}>
      <summary>
        <Icon name={pending ? 'clock' : 'file'} size={13} />
        {pending ? (media ? '正在处理本地画布…' : '正在核对项目资料…') : `本轮工具记录 · ${traces.length} 项`}
        <span>{scope}</span>
      </summary>
      <ol>
        {traces.map((trace) => (
          <li key={trace.id}>
            <div className="row-between">
              <strong>{labels[trace.tool] ?? '业务查询'}</strong>
              <span className={'status ' + (trace.status === 'SUCCEEDED' ? 'ok' : trace.status === 'RUNNING' ? 'run' : 'warn')}>
                {trace.status === 'SUCCEEDED' && trace.tool === 'lumi_media_command'
                  ? '已保存'
                  : { RUNNING: '进行中', SUCCEEDED: '已核对', FAILED: '未完成', INTERRUPTED: '已中断' }[trace.status]}
              </span>
            </div>
            <p>{trace.label}</p>
            {trace.code && <code>{trace.code}</code>}
            {trace.sourceSha256 && (
              <div className="tool-source">
                正文 SHA-256 <code>{trace.sourceSha256}</code>
              </div>
            )}
            <small>记录 {trace.id}</small>
          </li>
        ))}
      </ol>
    </details>
  );
}
