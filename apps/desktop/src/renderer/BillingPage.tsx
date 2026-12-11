import React, { useEffect, useState } from 'react';
import { Icon, dateTime } from './ui.js';
import { modelLabel, yuan as fenToYuan } from './VideoQuoteCard.js';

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

type DailyVideoRow = {
  day: string;
  generatedCount: number;
  generatedFen: number;
  durationSeconds: number;
  failedCount: number;
  failedFen: number;
  approvedCount: number;
  discardedCount: number;
};

type CategoryVideoRow = {
  category: string;
  generatedCount: number;
  generatedFen: number;
  durationSeconds: number;
  discardedCount: number;
};

type ModelVideoRow = {
  modelId: string;
  generatedCount: number;
  generatedFen: number;
  durationSeconds: number;
};

type VideoBillingSummary = {
  today: {
    day: string;
    generatedCount: number;
    generatedFen: number;
    durationSeconds: number;
    failedCount: number;
    failedFen: number;
  };
  totals: {
    generatedCount: number;
    generatedFen: number;
    durationSeconds: number;
    failedCount: number;
    failedFen: number;
    inProgressCount: number;
    unknownCount: number;
    unknownFen: number;
    approvedCount: number;
    approvedFen: number;
    discardedCount: number;
    discardedFen: number;
  };
  daily: DailyVideoRow[];
  byCategory: CategoryVideoRow[];
  byModel: ModelVideoRow[];
};

const PERIODS = [
  { id: 'day', label: '今日' },
  { id: 'week', label: '本周' },
  { id: 'month', label: '本月' },
  { id: 'all', label: '全部' },
] as const;
type Period = (typeof PERIODS)[number]['id'];

const PALETTE = ['#5b9cff', '#34d399', '#fbbf24', '#c084fc', '#f472b6', '#fb923c', '#2dd4bf', '#94a3b8'];

function formatLocalDay(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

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

function sinceDayStr(period: Period): string | null {
  if (period === 'all') return null;
  return formatLocalDay(new Date(since(period)));
}

const tokens = (n: number) => (n >= 1_000_000 ? (n / 1_000_000).toFixed(2) + 'M' : n >= 1000 ? (n / 1000).toFixed(1) + 'K' : String(n));
const yuan = (n: number) => '¥' + (n < 0.01 && n > 0 ? n.toFixed(4) : n.toFixed(2));
const shortDay = (day: string) => (day.length >= 10 ? day.slice(5) : day);
const formatDuration = (sec: number) => {
  if (sec < 60) return `${sec} 秒`;
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return s ? `${m} 分 ${s} 秒` : `${m} 分钟`;
};

function DailyBarChart({
  daily,
  todayDay,
  selectedDay,
  onSelect,
}: {
  daily: DailyVideoRow[];
  todayDay: string;
  selectedDay: string | null;
  onSelect: (day: string | null) => void;
}) {
  const [hovered, setHovered] = useState<string | null>(null);
  const visible = daily.filter((d) => d.generatedCount > 0 || d.failedCount > 0);
  if (visible.length === 0) {
    return <p className="muted billing-empty">该时间段内暂无已成功生成的视频记录。</p>;
  }

  const maxFen = Math.max(100, ...visible.map((d) => d.generatedFen));
  const chartW = Math.max(560, visible.length * 74 + 68);
  const chartH = 212;
  const padL = 52;
  const padR = 16;
  const padT = 26;
  const padB = 34;
  const plotW = chartW - padL - padR;
  const plotH = chartH - padT - padB;
  const step = plotW / visible.length;
  const barW = Math.min(40, Math.max(18, step * 0.52));

  const activeDay = hovered ?? selectedDay;
  const activeRow = visible.find((d) => d.day === activeDay) ?? null;

  const ticks = [0, 0.25, 0.5, 0.75, 1];

  return (
    <div className="billing-chart-wrap">
      <div className="billing-chart-meta">
        {activeRow ? (
          <div className="billing-hover-pill">
            <b className="mono">{activeRow.day}</b>
            <span>
              出片 <b>{fenToYuan(activeRow.generatedFen)}</b>
            </span>
            <span>{activeRow.generatedCount} 条成功</span>
            <span>{activeRow.durationSeconds} 秒</span>
            {activeRow.failedCount > 0 && <span className="muted-tag">{activeRow.failedCount} 条失败未计费</span>}
          </div>
        ) : (
          <span className="billing-chart-hint">悬停或点击柱体可查看并高亮对应日期明细</span>
        )}
      </div>
      <div className="billing-svg-scroll">
        <svg viewBox={`0 0 ${chartW} ${chartH}`} className="billing-bar-svg" role="img" aria-label="每日视频生成费用柱状图">
          <defs>
            <linearGradient id="lumiBarGrad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#60a5fa" stopOpacity="0.95" />
              <stop offset="100%" stopColor="#3b82f6" stopOpacity="0.45" />
            </linearGradient>
            <linearGradient id="lumiBarTodayGrad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#34d399" stopOpacity="1" />
              <stop offset="100%" stopColor="#059669" stopOpacity="0.55" />
            </linearGradient>
          </defs>
          {ticks.map((ratio) => {
            const y = padT + plotH * (1 - ratio);
            const valFen = Math.round(maxFen * ratio);
            return (
              <g key={ratio}>
                <line x1={padL} x2={chartW - padR} y1={y} y2={y} className="chart-grid-line" />
                <text x={padL - 8} y={y + 3.5} textAnchor="end" className="chart-axis-text">
                  ¥{(valFen / 100).toFixed(0)}
                </text>
              </g>
            );
          })}
          {visible.map((row, idx) => {
            const cx = padL + step * idx + step / 2;
            const h = row.generatedFen > 0 ? Math.max(4, (row.generatedFen / maxFen) * plotH) : 0;
            const y = padT + plotH - h;
            const isToday = row.day === todayDay;
            const isActive = row.day === activeDay;
            return (
              <g
                key={row.day}
                className={'chart-bar-group' + (isActive ? ' active' : '')}
                onMouseEnter={() => setHovered(row.day)}
                onMouseLeave={() => setHovered(null)}
                onClick={() => onSelect(selectedDay === row.day ? null : row.day)}
              >
                <rect x={cx - step / 2 + 2} y={padT} width={step - 4} height={plotH} className="chart-bar-hit" />
                {h > 0 && (
                  <rect
                    x={cx - barW / 2}
                    y={y}
                    width={barW}
                    height={h}
                    rx={6}
                    fill={isToday ? 'url(#lumiBarTodayGrad)' : 'url(#lumiBarGrad)'}
                    className={isActive ? 'chart-bar-rect selected' : 'chart-bar-rect'}
                  />
                )}
                <text x={cx} y={Math.max(13, y - 6)} textAnchor="middle" className="chart-val-text">
                  {row.generatedFen > 0 ? fenToYuan(row.generatedFen) : '¥0'}
                </text>
                <text x={cx} y={chartH - 12} textAnchor="middle" className={'chart-day-text' + (isToday ? ' today' : '')}>
                  {shortDay(row.day)}
                  {isToday ? ' 今' : ''}
                </text>
              </g>
            );
          })}
        </svg>
      </div>
    </div>
  );
}

function CategoryDonut({ categories, totalFen, totalCount }: { categories: CategoryVideoRow[]; totalFen: number; totalCount: number }) {
  if (categories.length === 0 || totalFen <= 0) {
    return <p className="muted billing-empty">该时间段内暂无剧情分类费用。</p>;
  }
  const r = 52;
  const circ = 2 * Math.PI * r;
  let offset = 0;

  return (
    <div className="donut-layout">
      <div className="donut-box">
        <svg viewBox="0 0 140 140" className="donut-svg" role="img" aria-label="剧情分类费用占比">
          <circle cx="70" cy="70" r={r} className="donut-track" />
          {categories.map((cat, idx) => {
            const frac = cat.generatedFen / totalFen;
            const dash = Math.max(0, frac * circ - 1.5);
            const seg = (
              <circle
                key={cat.category}
                cx="70"
                cy="70"
                r={r}
                fill="none"
                stroke={PALETTE[idx % PALETTE.length]}
                strokeWidth="16"
                strokeDasharray={`${dash} ${circ}`}
                strokeDashoffset={-offset}
                transform="rotate(-90 70 70)"
              />
            );
            offset += frac * circ;
            return seg;
          })}
        </svg>
        <div className="donut-center">
          <b className="mono">{fenToYuan(totalFen)}</b>
          <span>{totalCount} 条</span>
        </div>
      </div>
      <div className="donut-legend">
        {categories.map((cat, idx) => {
          const pct = totalFen > 0 ? Math.round((cat.generatedFen / totalFen) * 100) : 0;
          return (
            <div className="legend-row" key={cat.category}>
              <span className="legend-dot" style={{ background: PALETTE[idx % PALETTE.length] }} />
              <span className="legend-name" title={cat.category}>
                {cat.category}
              </span>
              <span className="legend-count">
                {cat.generatedCount} 条 · {pct}%
              </span>
              <span className="legend-amt mono">{fenToYuan(cat.generatedFen)}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function BillingPage({ simulatedBatches }: { simulatedBatches: number }) {
  const [period, setPeriod] = useState<Period>('month');
  const [summary, setSummary] = useState<Summary | null>(null);
  const [video, setVideo] = useState<VideoBillingSummary | null>(null);
  const [selectedDay, setSelectedDay] = useState<string | null>(null);
  const [detailTab, setDetailTab] = useState<'daily' | 'ai'>('daily');
  const [error, setError] = useState('');

  useEffect(() => {
    let current = true;
    const todayDay = formatLocalDay(new Date());
    setSelectedDay(null);
    window.lumi
      .call('aiUsage', { since: since(period) })
      .then((value: Summary) => current && setSummary(value))
      .catch((e: Error) => current && setError(e.message));
    window.lumi
      .call('videoBilling', { sinceDay: sinceDayStr(period), todayDay })
      .then((value: VideoBillingSummary) => current && setVideo(value))
      .catch((e: Error) => current && setError(e.message));
    return () => {
      current = false;
    };
  }, [period]);

  const rows = summary?.byModel ?? [];
  const totalIn = rows.reduce((sum, row) => sum + row.inputTokens, 0);
  const totalOut = rows.reduce((sum, row) => sum + row.outputTokens, 0);
  const priced = rows.filter((row) => row.estimatedCostCny !== null);
  const totalAiCost = priced.reduce((sum, row) => sum + (row.estimatedCostCny ?? 0), 0);
  const maxTokens = Math.max(1, ...rows.map((row) => row.inputTokens + row.outputTokens));

  const totals = video?.totals ?? {
    generatedCount: 0,
    generatedFen: 0,
    durationSeconds: 0,
    failedCount: 0,
    failedFen: 0,
    inProgressCount: 0,
    unknownCount: 0,
    unknownFen: 0,
    approvedCount: 0,
    approvedFen: 0,
    discardedCount: 0,
    discardedFen: 0,
  };
  const today = video?.today ?? {
    day: formatLocalDay(new Date()),
    generatedCount: 0,
    generatedFen: 0,
    durationSeconds: 0,
    failedCount: 0,
    failedFen: 0,
  };
  const daily = video?.daily ?? [];
  const dailyDesc = [...daily].reverse();
  const activeDays = daily.filter((d) => d.generatedCount > 0).length;
  const avgPerVideoFen = totals.generatedCount > 0 ? Math.round(totals.generatedFen / totals.generatedCount) : 0;
  const avgPerDayFen = activeDays > 0 ? Math.round(totals.generatedFen / activeDays) : 0;
  const byCategory = video?.byCategory ?? [];
  const byModel = video?.byModel ?? [];
  const maxModelFen = Math.max(1, ...byModel.map((m) => m.generatedFen));
  const reviewedCount = totals.approvedCount + totals.discardedCount;

  return (
    <div className="billing-page">
      <header className="page-top billing-header">
        <div className="billing-title-group">
          <h2>计费</h2>
          <span className="billing-rule-badge">仅统计成功生成视频 · 失败不计费</span>
        </div>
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

      {/* 4 核心 KPI 概览卡 */}
      <div className="kpi-grid">
        <section className="bc kpi-card kpi-today" aria-label="今日视频费用">
          <div className="hd2">
            <Icon name="wallet" size={15} />
            今日费用
            <span className="status ok">{shortDay(today.day)}</span>
          </div>
          <div className="amt">{fenToYuan(today.generatedFen)}</div>
          <p className="kpi-sub">
            {today.generatedCount} 条已生成 · {formatDuration(today.durationSeconds)}
            {today.failedCount > 0 ? ` · ${today.failedCount} 条失败未计费` : ''}
          </p>
        </section>

        <section className="bc kpi-card" aria-label="区间视频费用">
          <div className="hd2">
            <Icon name="canvas" size={15} />
            {PERIODS.find((p) => p.id === period)?.label}视频费用
            {totals.unknownCount > 0 ? (
              <span className="status unknown">{totals.unknownCount} 条待核对</span>
            ) : (
              <span className="status">实出片</span>
            )}
          </div>
          <div className="amt">{fenToYuan(totals.generatedFen)}</div>
          <p className="kpi-sub">
            {totals.generatedCount} 条成功 · 均价 {fenToYuan(avgPerVideoFen)}/条
            {totals.inProgressCount > 0 ? ` · ${totals.inProgressCount} 条生成中` : ''}
          </p>
        </section>

        <section className="bc kpi-card" aria-label="日均费用与剔除统计">
          <div className="hd2">
            <Icon name="folder" size={15} />
            日均出片费用
            <span className="status">{activeDays} 个出片日</span>
          </div>
          <div className="amt">{fenToYuan(avgPerDayFen)}</div>
          <p className="kpi-sub">
            总时长 {formatDuration(totals.durationSeconds)}
            {totals.failedCount > 0 ? ` · 已剔除 ${totals.failedCount} 条失败(${fenToYuan(totals.failedFen)})` : ' · 无失败单'}
          </p>
        </section>

        <section className="bc kpi-card" aria-label="AI 对话费用">
          <div className="hd2">
            <Icon name="chat" size={15} />
            AI 对话估算
            <span className="status">token</span>
          </div>
          <div className="amt">{priced.length ? yuan(totalAiCost) : '¥0.00'}</div>
          <p className="kpi-sub">
            {tokens(totalIn)} 输入 · {tokens(totalOut)} 输出
            {simulatedBatches ? ` · ${simulatedBatches} 模拟批不收费` : ''}
          </p>
        </section>
      </div>

      {/* 可视化模块 1：每日费用趋势柱状图 */}
      <section className="bc" aria-label="每日视频费用趋势">
        <div className="hd2">
          <Icon name="canvas" size={16} />
          每日视频费用趋势
          <span className="status">按实际成功生成统计</span>
        </div>
        <DailyBarChart daily={daily} todayDay={today.day} selectedDay={selectedDay} onSelect={setSelectedDay} />
      </section>

      {/* 可视化模块 2：剧情分类占比 + 模型/质量分布 */}
      <div className="bgrid">
        <section className="bc" aria-label="剧情分类费用占比">
          <div className="hd2">
            <Icon name="folder" size={16} />
            剧情分类费用占比
            <span className="status">{byCategory.length} 类</span>
          </div>
          <CategoryDonut categories={byCategory} totalFen={totals.generatedFen} totalCount={totals.generatedCount} />
        </section>

        <section className="bc" aria-label="模型分布与审片参考">
          <div className="hd2">
            <Icon name="wallet" size={16} />
            模型费用与出片质量
            <span className="status">按官方价目</span>
          </div>
          <div className="mbar">
            {byModel.length === 0 && <p className="muted">这段时间没有成功生成的视频。</p>}
            {byModel.map((m) => (
              <div className="mb mb-wide" key={m.modelId}>
                <span>
                  {modelLabel(m.modelId)}
                  <small className="mb-note">
                    {m.generatedCount} 条 · {m.durationSeconds}s
                  </small>
                </span>
                <div className="tk">
                  <i style={{ width: (m.generatedFen / maxModelFen) * 100 + '%' }} />
                </div>
                <span>{fenToYuan(m.generatedFen)}</span>
              </div>
            ))}
          </div>

          <div className="review-cost-box">
            <div className="review-cost-hd">
              <span>审片留用 / 废片参考</span>
              <span className="mono">
                {reviewedCount > 0 ? `已审 ${reviewedCount} 条 · 留用 ${totals.approvedCount} / 废片 ${totals.discardedCount}` : '暂无审片标记'}
              </span>
            </div>
            {reviewedCount > 0 ? (
              <>
                <div className="review-bar">
                  <i className="ok" style={{ width: `${(totals.approvedCount / reviewedCount) * 100}%` }} />
                  <i className="err" style={{ width: `${(totals.discardedCount / reviewedCount) * 100}%` }} />
                </div>
                <p className="help-text">
                  已留用成片 {fenToYuan(totals.approvedFen)}，已标记废片 {fenToYuan(totals.discardedFen)}（废片已由上游生成，仍计入实际出片费用）。
                </p>
              </>
            ) : (
              <p className="help-text">仅统计已实际生成落盘的视频；生成失败、被拒或未创建的任务不计入费用。</p>
            )}
          </div>
        </section>
      </div>

      {/* 可视化模块 3：底部明细切换（每日视频费用 / AI 对话） */}
      <section className="tbl billing-detail-card" aria-label="费用明细">
        <div className="billing-detail-tabs">
          <button
            type="button"
            className={detailTab === 'daily' ? 'on' : ''}
            onClick={() => setDetailTab('daily')}
          >
            每日视频费用明细（{dailyDesc.length} 天）
          </button>
          <button
            type="button"
            className={detailTab === 'ai' ? 'on' : ''}
            onClick={() => setDetailTab('ai')}
          >
            AI 对话调用明细（{(summary?.recent ?? []).length} 条）
          </button>
          {selectedDay && detailTab === 'daily' && (
            <button type="button" className="clear-day-btn" onClick={() => setSelectedDay(null)}>
              清除选中日期 {selectedDay} ×
            </button>
          )}
        </div>

        {detailTab === 'daily' ? (
          <>
            <div className="tr tr-daily h">
              <span>日期</span>
              <span>成功生成</span>
              <span>失败(不计费)</span>
              <span>总时长</span>
              <span>单条均价</span>
              <span className="num-right">当日费用</span>
            </div>
            {dailyDesc.length === 0 && (
              <div className="tr tr-daily">
                <span className="muted">该时间段暂无视频生成记录</span>
              </div>
            )}
            {dailyDesc.map((row) => {
              const avg = row.generatedCount > 0 ? Math.round(row.generatedFen / row.generatedCount) : 0;
              const isSelected = selectedDay === row.day;
              const isToday = row.day === today.day;
              return (
                <div
                  className={'tr tr-daily clickable' + (isSelected ? ' selected' : '')}
                  key={row.day}
                  onClick={() => setSelectedDay(isSelected ? null : row.day)}
                >
                  <span className="mono">
                    {row.day}
                    {isToday && <em className="today-chip">今日</em>}
                  </span>
                  <span className="mono">{row.generatedCount} 条</span>
                  <span className="mono muted">{row.failedCount > 0 ? `${row.failedCount} 条` : '0'}</span>
                  <span className="mono">{formatDuration(row.durationSeconds)}</span>
                  <span className="mono">{row.generatedCount > 0 ? fenToYuan(avg) : '—'}</span>
                  <span className="mono num-right strong">{fenToYuan(row.generatedFen)}</span>
                </div>
              );
            })}
            {dailyDesc.length > 0 && (
              <div className="tr tr-daily total-row">
                <span>合计</span>
                <span className="mono">{totals.generatedCount} 条</span>
                <span className="mono muted">{totals.failedCount} 条</span>
                <span className="mono">{formatDuration(totals.durationSeconds)}</span>
                <span className="mono">{fenToYuan(avgPerVideoFen)}</span>
                <span className="mono num-right strong">{fenToYuan(totals.generatedFen)}</span>
              </div>
            )}
          </>
        ) : (
          <>
            {rows.length > 0 && (
              <div className="ai-sub-bars">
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
            )}
            <div className="tr h">
              <span>时间</span>
              <span>模型</span>
              <span>输入</span>
              <span>输出</span>
              <span>估算费用</span>
            </div>
            {(summary?.recent ?? []).length === 0 && (
              <div className="tr">
                <span className="muted">这段时间没有调用过真实对话模型</span>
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
          </>
        )}
      </section>
    </div>
  );
}
