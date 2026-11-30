import React from 'react';
import { Icon } from './ui.js';
import type { ToolTrace } from '../../../../packages/contracts/src/workspace.js';
const labels: Record<string, string> = {
  lumi_project_read: '读取项目', lumi_context_read: '核对剧情全文',
  lumi_assets_search: '核对参考文件', lumi_batch_query: '查询原批次', lumi_media_command:'修改本地画布', lumi_story_draft:'保存制作方案',
};
export function ToolActivity({ traces }: { traces: ToolTrace[] }) {
  if (!traces.length) return null;
  const pending = traces.some(trace => trace.status === 'RUNNING');
  const plan = traces.some(trace => trace.tool === 'lumi_story_draft');
  const media = traces.some(trace => trace.tool === 'lumi_media_command');
  return <details className="tool-activity" open={pending}>
    <summary><Icon name={pending ? 'clock' : 'file'} size={13}/>{pending ? media ? '正在处理本地画布…' : '正在核对项目资料…' : `本轮工具记录 · ${traces.length} 项`}<span>{media?'本地画布修改':plan?'本地制作方案':'只读'} · 未提交生成</span></summary>
    <ol>{traces.map(trace => <li key={trace.id}>
      <div className="row-between"><strong>{labels[trace.tool] ?? '业务查询'}</strong><span className={'status ' + (trace.status === 'SUCCEEDED' ? 'ok' : trace.status === 'RUNNING' ? 'run' : 'warn')}>{trace.status==='SUCCEEDED'&&trace.tool==='lumi_media_command'?'已保存':({ RUNNING: '进行中', SUCCEEDED: '已核对', FAILED: '未完成', INTERRUPTED: '已中断' })[trace.status]}</span></div>
      <p>{trace.label}</p>{trace.code && <code>{trace.code}</code>}
      {trace.sourceSha256 && <div className="tool-source">正文 SHA-256 <code>{trace.sourceSha256}</code></div>}
      <small>记录 {trace.id}</small>
    </li>)}</ol>
  </details>;
}
