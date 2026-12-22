import React, { useMemo, useState } from 'react';
import {
  blankQuery,
  filterMetrics,
  metricNames,
  metrics,
  metricValue,
  pivot,
  summarize,
  validDay,
  type AnalysisQuery,
  type Metric,
  type MetricRow,
  type WorkbookData,
} from '../../../../packages/contracts/src/analytics.js';
import { AnalysisChart } from './AnalysisChart.js';
import { analysisError } from './AnalysisImport.js';

const metricText = (metric: Metric, value: number | null) => {
  if (value === null) return '—';
  if (metrics[metric].unit === 'ratio') return (value * 100).toLocaleString('zh-CN', { maximumFractionDigits: 2 }) + '%';
  return (
    value.toLocaleString('zh-CN', { maximumFractionDigits: metric === 'count' || metric === 'total' ? 0 : 2 }) +
    (metrics[metric].unit === 'seconds' ? ' 秒' : '')
  );
};
const commonFields = [
  { id: 'category', label: '剧情种类' },
  { id: 'account', label: '账号名称' },
  { id: 'publisher', label: '发布用户' },
  { id: 'postedDate', label: '发布日期' },
];
function trend(rows: MetricRow[], groupBy: string, metric: Metric) {
  const dated = rows.filter((row) => row.postedDate);
  const dates = dated.map((row) => row.postedDate!).sort();
  if (!dates.length) return { days: [], lines: [], note: '当前筛选没有有效的发布日期。' };
  const groupNames = [...new Set(dated.map((row) => (groupBy ? metricValue(row, groupBy) || '未填写' : '全部作品')))];
  const from = new Date(dates[0]! + 'T00:00:00Z').getTime();
  const to = new Date(dates.at(-1)! + 'T00:00:00Z').getTime();
  const count = (to - from) / 86_400_000 + 1;
  if (count > 366 || groupNames.length > 8) return { days: [], lines: [], note: '趋势图最多比较 366 天和 8 组，请缩小筛选范围。' };
  const full = Array.from({ length: count }, (_, i) => new Date(from + i * 86_400_000).toISOString().slice(0, 10));
  const index = new Map<string, MetricRow[]>();
  for (const row of dated) {
    const key = JSON.stringify([groupBy ? metricValue(row, groupBy) || '未填写' : '全部作品', row.postedDate]);
    const cell = index.get(key) ?? [];
    cell.push(row);
    index.set(key, cell);
  }
  return {
    days: full.map((day) => day.slice(5)),
    note: '按视频发布日期汇总，纳入 ' + dated.length + ' 条，排除日期缺失 ' + (rows.length - dated.length) + ' 条。',
    lines: groupNames.map((name) => ({
      name,
      values: full.map((date) => {
        const grouped = index.get(JSON.stringify([name, date]));
        return grouped ? summarize(grouped)[metric] : null;
      }),
    })),
  };
}

export function AnalysisMetrics({ projectId, data }: { projectId: string; data: WorkbookData }) {
  const [applied, setApplied] = useState<AnalysisQuery>(() => ({
    ...blankQuery,
    group: data.metricRows.some((row) => row.publisher) ? 'publisher' : '',
  }));
  const [query, setQuery] = useState(applied);
  const [metric, setMetric] = useState<Metric>('total');
  const [compare, setCompare] = useState('');
  const [chosen, setChosen] = useState('');
  const [message, setMessage] = useState('');
  const [exporting, setExporting] = useState(false);
  const sourceFields = [...commonFields, ...data.columns];
  const labelFor = (id: string) => sourceFields.find((field) => field.id === id)?.label ?? '范围';
  const filtered = useMemo(() => filterMetrics(data.metricRows, applied), [data, applied]);
  const displayed = useMemo(() => pivot(filtered, applied), [applied, filtered]);
  const total = useMemo(() => summarize(filtered), [filtered]);
  const chart = useMemo(() => trend(filtered, compare, metric), [filtered, compare, metric]);
  const difference = JSON.stringify(query) !== JSON.stringify(applied);
  const groups = [applied.group, applied.subgroup].filter(Boolean).map(labelFor);
  const valueChoices = [...new Set(data.metricRows.map((row) => metricValue(row, query.filterField)).filter(Boolean))].sort((a, b) =>
    a.localeCompare(b),
  );
  const dates = [...new Set(data.metricRows.flatMap((item) => (item.postedDate ? [item.postedDate] : [])))].sort().reverse();
  const individual = filtered.filter((row) => row.observedPerSecond.length || row.benchmarkPerSecond.length);
  const selection = individual.find((row) => String(row.sourceRow) === chosen) ?? individual[0];
  const curveLength = selection ? Math.max(selection.observedPerSecond.length, selection.benchmarkPerSecond.length) : 0;
  const apply = () => {
    if ((query.from && !validDay(query.from)) || (query.to && !validDay(query.to)) || (query.from && query.to && query.from > query.to)) {
      setMessage('发布日期筛选的起止日期无效。');
      return;
    }
    setApplied(query);
    setMessage('');
  };
  const sort = (key: Metric, descending: boolean) => {
    setApplied({ ...applied, sort: key, descending });
    setQuery({ ...query, sort: key, descending });
  };
  const exportTable = async () => {
    setExporting(true);
    try {
      const result = await window.lumi.call('analysisExport', { projectId, id: data.id, query: applied });
      setMessage('已导出 ' + result.path);
    } catch (error) {
      setMessage(analysisError(error, '导出失败，请核对工作簿副本的位置。'));
    } finally {
      setExporting(false);
    }
  };
  const fieldOptions = sourceFields.map((field) => (
    <option key={field.id} value={field.id}>
      {field.label}
    </option>
  ));
  return (
    <>
      <section className="card feature-card analysis-metrics" aria-label="指标透视">
        <header className="row-between">
          <div>
            <h3>指标透视</h3>
            <p className="muted">
              {filtered.length} 条视频 · 数据覆盖 {data.from} 至 {data.to}
            </p>
          </div>
          <button disabled={difference || exporting} onClick={() => void exportTable()}>
            {exporting ? '导出中…' : '导出 Excel'}
          </button>
        </header>
        <div className="feature-toolbar">
          <label>
            第一层分组
            <select
              value={query.group}
              onChange={(event) => {
                const group = event.target.value;
                setQuery({ ...query, group, subgroup: !group || group === query.subgroup ? '' : query.subgroup });
              }}
            >
              <option value="">不分组</option>
              {fieldOptions}
            </select>
          </label>
          <label>
            第二层分组
            <select
              disabled={!query.group}
              value={query.subgroup}
              onChange={(event) => setQuery({ ...query, subgroup: event.target.value })}
            >
              <option value="">不分组</option>
              {sourceFields
                .filter((field) => field.id !== query.group)
                .map((field) => (
                  <option key={field.id} value={field.id}>
                    {field.label}
                  </option>
                ))}
            </select>
          </label>
          <label>
            发布日期起
            <input type="date" value={query.from} onChange={(event) => setQuery({ ...query, from: event.target.value })} />
          </label>
          <label>
            发布日期止
            <input type="date" value={query.to} onChange={(event) => setQuery({ ...query, to: event.target.value })} />
          </label>
          <label>
            查看当天
            <select
              aria-label="查看当天"
              value={query.from && query.from === query.to ? query.from : ''}
              onChange={(event) => {
                const date = event.target.value;
                setQuery({ ...query, from: date, to: date });
                setApplied({ ...applied, from: date, to: date });
              }}
            >
              <option value="">全部日期</option>
              {dates.map((item) => (
                <option key={item}>{item}</option>
              ))}
            </select>
          </label>
          <label>
            关键词
            <input maxLength={150} value={query.search} onChange={(event) => setQuery({ ...query, search: event.target.value })} />
          </label>
          <label>
            筛选字段
            <select
              value={query.filterField}
              onChange={(event) => setQuery({ ...query, filterField: event.target.value, filterValues: [] })}
            >
              <option value="">不限字段</option>
              {fieldOptions}
            </select>
          </label>
          {query.filterField && (
            <label>
              字段取值
              <select
                multiple
                size={3}
                value={query.filterValues}
                onChange={(event) =>
                  setQuery({ ...query, filterValues: Array.from(event.target.selectedOptions, (option) => option.value).slice(0, 200) })
                }
              >
                {valueChoices.map((value) => (
                  <option key={value}>{value}</option>
                ))}
              </select>
            </label>
          )}
          <button className="primary" onClick={apply}>
            应用筛选
          </button>
        </div>
        {difference && <p className="feature-notice">有条件尚未应用，当前表格和曲线使用上一套筛选。</p>}
        {message && (
          <p className="feature-notice" role="status">
            {message}
          </p>
        )}
        {data.warnings.length > 0 && (
          <details className="analysis-map">
            <summary>导入提示</summary>
            <ul>
              {data.warnings.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          </details>
        )}
        <div className="feature-table-scroll">
          <table className="feature-table analytics-table">
            <thead>
              <tr>
                {(groups.length ? groups : ['范围']).map((group, index) => (
                  <th key={index}>{group}</th>
                ))}
                {metricNames.map((metric) => (
                  <th key={metric} aria-sort={applied.sort === metric ? (applied.descending ? 'descending' : 'ascending') : 'none'}>
                    <span>{metrics[metric].name}</span>
                    <button className="text-button" aria-label={metrics[metric].name + '升序'} onClick={() => sort(metric, false)}>
                      ↑
                    </button>
                    <button className="text-button" aria-label={metrics[metric].name + '降序'} onClick={() => sort(metric, true)}>
                      ↓
                    </button>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {displayed.map(({ labels, values }) => (
                <tr key={JSON.stringify(labels)}>
                  {(labels.length ? labels : ['全部']).map((label, index) => (
                    <th key={index}>{label}</th>
                  ))}
                  {metricNames.map((metric) => (
                    <td key={metric}>{metricText(metric, values[metric])}</td>
                  ))}
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <th colSpan={groups.length || 1}>总计</th>
                {metricNames.map((metric) => (
                  <td key={metric}>{metricText(metric, total[metric])}</td>
                ))}
              </tr>
            </tfoot>
          </table>
        </div>
      </section>
      <section className="card feature-card" aria-label="发布日期趋势">
        <header>
          <h3>发布日期趋势</h3>
          <p className="muted">{chart.note}</p>
        </header>
        <div className="feature-toolbar">
          <label>
            趋势指标
            <select value={metric} onChange={(event) => setMetric(event.target.value as Metric)}>
              {metricNames.map((id) => (
                <option key={id} value={id}>
                  {metrics[id].name}
                </option>
              ))}
            </select>
          </label>
          <label>
            对比字段
            <select value={compare} onChange={(event) => setCompare(event.target.value)}>
              <option value="">全部汇总</option>
              {fieldOptions}
            </select>
          </label>
        </div>
        <AnalysisChart
          title="按发布日期绘制的指标趋势"
          labels={chart.days}
          lines={chart.lines}
          percentage={metrics[metric].unit === 'ratio'}
        />
      </section>
      <section className="card feature-card" aria-label="单视频原表环比">
        <header>
          <h3>单视频原表环比</h3>
        </header>
        {selection ? (
          <>
            <div className="feature-toolbar">
              <label>
                选择视频
                <select value={selection.sourceRow} onChange={(event) => setChosen(event.target.value)}>
                  {individual.slice(0, 2000).map((row) => (
                    <option key={row.sourceRow} value={row.sourceRow}>
                      {row.title} · {row.postedDate ?? '日期未知'}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            {individual.length > 2000 && <p className="feature-notice">当前可选视频较多，请缩小筛选范围。</p>}
            <AnalysisChart
              title="单视频原表逐秒环比"
              percentage
              labels={Array.from({ length: curveLength }, (_, index) => index + 1 + ' 秒')}
              lines={[
                { name: '账号环比', values: Array.from({ length: curveLength }, (_, i) => selection.observedPerSecond[i] ?? null) },
                { name: '对标环比', values: Array.from({ length: curveLength }, (_, i) => selection.benchmarkPerSecond[i] ?? null) },
              ]}
            />
          </>
        ) : (
          <p className="muted">当前筛选中的视频没有原表逐秒环比数据。</p>
        )}
      </section>
    </>
  );
}
