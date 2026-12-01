import React, { useEffect, useRef } from 'react';
import uPlot from 'uplot';
import 'uplot/dist/uPlot.min.css';
import type { RetentionRow } from '../../../../packages/contracts/src/analytics.js';

export type ChartLine = { name: string; values: (number | null)[] };
const palette = ['#775ce6', '#d36536', '#148577', '#357fcd', '#b6508c', '#8b772d', '#bf5c59', '#5369a8'];

export function AnalysisChart({
  title,
  labels,
  lines,
  percentage = false,
}: {
  title: string;
  labels: string[];
  lines: ChartLine[];
  percentage?: boolean;
}) {
  const host = useRef<HTMLDivElement>(null);
  const charted = lines.filter((line) => line.values.some((value) => value !== null));
  useEffect(() => {
    const element = host.current;
    if (!element || !labels.length || !charted.length) return;
    const color = getComputedStyle(element).color;
    const grid = 'rgba(127,127,145,.2)';
    const format = (value?: number | null) =>
      value == null
        ? '—'
        : percentage
          ? (value * 100).toLocaleString('zh-CN', { maximumFractionDigits: 2 }) + '%'
          : value.toLocaleString('zh-CN', { maximumFractionDigits: 2 });
    const x = labels.map((_, index) => index);
    const graph = new uPlot(
      {
        width: Math.max(260, element.clientWidth),
        height: 244,
        scales: {
          x: { time: false, range: [-0.15, Math.max(0.15, labels.length - 0.85)] },
          ...(percentage ? { y: { range: [0, 1] } } : {}),
        },
        axes: [
          {
            stroke: color,
            grid: { stroke: grid },
            values: (_graph, splits) => splits.map((index) => (Number.isInteger(index) ? (labels[index] ?? '') : '')),
          },
          { stroke: color, grid: { stroke: grid }, values: (_graph, splits) => splits.map(format), size: 62 },
        ],
        legend: { live: true },
        series: [
          { label: '位置', value: (_graph, value) => (value == null ? '—' : (labels[value] ?? '—')) },
          ...charted.map((line, index): uPlot.Series => ({
            label: line.name,
            stroke: palette[index % palette.length]!,
            width: 2,
            points: { show: labels.length < 16, size: 5 },
            spanGaps: false,
            value: (_graph, value) => format(value),
          })),
        ],
      },
      [x, ...charted.map((line) => line.values)],
      element,
    );
    const resize = new ResizeObserver(() => graph.setSize({ width: Math.max(260, element.clientWidth), height: 244 }));
    resize.observe(element);
    return () => {
      resize.disconnect();
      graph.destroy();
    };
  }, [labels, lines, percentage]);
  return (
    <div className="analysis-chart" aria-label={title}>
      {charted.length && labels.length ? <div ref={host} /> : <p className="muted">当前范围没有可绘制的数据。</p>}
    </div>
  );
}

export function RetentionChart({ rows }: { rows: RetentionRow[] }) {
  const bySecond = new Map(rows.map((row) => [row.second, row]));
  const indices = Array.from({ length: Math.max(0, ...rows.map((row) => row.second)) }, (_, index) => index + 1);
  return (
    <AnalysisChart
      title="逐秒留存曲线"
      percentage
      labels={indices.map((second) => second + ' 秒')}
      lines={[
        { name: '账号留存率', values: indices.map((second) => bySecond.get(second)?.account ?? null) },
        { name: '同类作品留存率', values: indices.map((second) => bySecond.get(second)?.benchmark ?? null) },
      ]}
    />
  );
}
