import React, { useEffect, useState } from 'react';
import { Icon, dateTime } from './ui.js';
import { isBillableVideo, modelLabel, yuan as fenToYuan, type VideoJob } from './VideoQuoteCard.js';

type UsageRow = {
  provider: string;
  model: string;
  calls: number;
  inputTokens: number;
  outputTokens: number;
  estimatedCostCny: number | null;
};
type Recent = { provider: string; model: string; inputTokens: number; outputTokens: number; estimatedCostCny: number | null; at: number };
type Summary = { byModel: UsageRow[]; recent: Recent[] };

const PERIODS = [
  { id: 'day', label: '今日' },
  { id: 'week', label: '本周' },
  { id: 'month', label: '本月' },
  { id: 'all', label: '全部' },
] as const;
type Period = (typeof PERIODS)[number]['id'];

function since(period: Period): number {
  const now = new Date();
  if (period === 'all') return 0;
  if (period === 'day') return new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  if (period === 'week') {
    const start = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    start.setDate(start.getDate() - ((start.getDay() + 6) % 7));
    return start.getTime();
  }
  return new Date(now.getFullYear(), now.getMonth(), 1).getTime();
}

const tokens = (n: number) => (n >= 1_000_000 ? (n / 1_000_000).toFixed(2) + 'M' : n >= 1000 ? (n / 1000).toFixed(1) + 'K' : String(n));
const yuan = (n: number) => '¥ ' + (n < 0.01 && n > 0 ? n.toFixed(4) : n.toFixed(2));

export function BillingPage({ simulatedBatches }: { simulatedBatches: number }) {
  const [period, setPeriod] = useState<Period>('month');
  const [summary, setSummary] = useState<Summary | null>(null);
  const [error, setError] = useState('');
  const [jobs, setJobs] = useState<VideoJob[]>([]);
  useEffect(() => {
    let current = true;
    window.lumi
      .call('aiUsage', { since: since(period) })
      .then((value: Summary) => current && setSummary(value))
      .catch((e: Error) => current && setError(e.message));
    window.lumi
      .call('videoJobs', {})
      .then((rows: VideoJob[]) => current && setJobs(rows.filter((job) => job.createdAt >= since(period))))
      .catch(() => undefined);
    return () => {
      current = false;
    };
  }, [period]);

  const rows = summary?.byModel ?? [];
  const totalIn = rows.reduce((sum, row) => sum + row.inputTokens, 0);
  const totalOut = rows.reduce((sum, row) => sum + row.outputTokens, 0);
  const priced = rows.filter((row) => row.estimatedCostCny !== null);
  const totalCost = priced.reduce((sum, row) => sum + (row.estimatedCostCny ?? 0), 0);
  const maxTokens = Math.max(1, ...rows.map((row) => row.inputTokens + row.outputTokens));
  const billable = jobs.filter(isBillableVideo);
  const unknown = jobs.filter((job) => job.state === 'UNKNOWN');
  const videoTotal = billable.reduce((sum, job) => sum + job.amountFen, 0);
  const byModel = new Map<string, number>();
  for (const job of billable) byModel.set(job.modelId, (byModel.get(job.modelId) ?? 0) + job.amountFen);
  const maxModel = Math.max(1, ...byModel.values());

  return (
    <div className="billing-page">
      <header className="page-top">
        <h2>计费</h2>
        <div className="seg" role="tablist" aria-label="统计时间">
          {PERIODS.map((item) => (
            <button
              key={item.id}
              role="tab"
              aria-selected={period === item.id}
              className={period === item.id ? 'on' : ''}
              onClick={() => setPeriod(item.id)}
            >
              {item.label}
            </button>
          ))}
        </div>
      </header>
      {error && (
        <p role="alert" className="inline-message error">
          {error}
        </p>
      )}
      <div className="bgrid">
        <section className="bc" aria-label="AI 对话费用">
          <div className="hd2">
            <Icon name="chat" size={16} />
            AI 对话<span className="status">按 token 估算</span>
          </div>
          <div className="amt">
            {priced.length ? yuan(totalCost) : '—'}
            <small>
              {tokens(totalIn)} 输入 · {tokens(totalOut)} 输出 token
            </small>
          </div>
          {priced.length < rows.length && <p className="help-text">部分模型没有填写价格，费用未计入。可在“设置 · 模型与 Key”里填写。</p>}
          <div className="mbar">
            {rows.length === 0 && <p className="muted">这段时间没有调用过真实对话模型。</p>}
            {rows.map((row) => (
              <div className="mb" key={row.provider + row.model}>
                <span title={row.provider}>{row.model}</span>
                <div className="tk">
                  <i style={{ width: ((row.inputTokens + row.outputTokens) / maxTokens) * 100 + '%' }} />
                </div>
                <span>{row.estimatedCostCny === null ? tokens(row.inputTokens + row.outputTokens) : yuan(row.estimatedCostCny)}</span>
              </div>
            ))}
          </div>
        </section>
        <section className="bc" aria-label="视频生成费用">
          <div className="hd2">
            <Icon name="canvas" size={16} />
            视频生成
            {unknown.length > 0 ? (
              <span className="status unknown">
                {unknown.length} 条待核对 {fenToYuan(unknown.reduce((s, j) => s + j.amountFen, 0))}
              </span>
            ) : (
              <span className="status">按报价</span>
            )}
          </div>
          <div className="amt">
            {fenToYuan(videoTotal)}
            <small>
              {billable.length} 条已确认 · 按官方价目表报价
              {simulatedBatches ? ' · 另有 ' + simulatedBatches + ' 个本机模拟批次（不收费）' : ''}
            </small>
          </div>
          <div className="mbar">
            {byModel.size === 0 && <p className="muted">这段时间没有确认过视频生成。</p>}
            {[...byModel.entries()].map(([model, fen]) => (
              <div className="mb" key={model}>
                <span>{modelLabel(model)}</span>
                <div className="tk">
                  <i style={{ width: (fen / maxModel) * 100 + '%' }} />
                </div>
                <span>{fenToYuan(fen)}</span>
              </div>
            ))}
          </div>
          <p className="help-text">金额是确认时的报价；平台实际扣费以账单为准，“待核对”的任务可能已扣费。</p>
        </section>
      </div>
      <section className="tbl" aria-label="最近的 AI 调用">
        <div className="tr h">
          <span>时间</span>
          <span>模型</span>
          <span>输入</span>
          <span>输出</span>
          <span>估算费用</span>
        </div>
        {(summary?.recent ?? []).length === 0 && (
          <div className="tr">
            <span className="muted">暂无记录</span>
          </div>
        )}
        {(summary?.recent ?? []).map((row, index) => (
          <div className="tr" key={index}>
            <span className="mono">{dateTime(row.at)}</span>
            <span>{row.model}</span>
            <span className="mono">{tokens(row.inputTokens)}</span>
            <span className="mono">{tokens(row.outputTokens)}</span>
            <span className="mono">{row.estimatedCostCny === null ? '未设价格' : yuan(row.estimatedCostCny)}</span>
          </div>
        ))}
      </section>
    </div>
  );
}
