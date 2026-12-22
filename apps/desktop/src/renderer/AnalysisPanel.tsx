import React, { useEffect, useState } from 'react';
import {
  highlightLevels,
  type Highlight,
  type SourceKind,
  type Summary,
  type WorkbookData,
} from '../../../../packages/contracts/src/analytics.js';
import { AnalysisImport } from './AnalysisImport.js';
import { AnalysisMetrics } from './AnalysisMetrics.js';
import { AnalysisStrategy } from './AnalysisStrategy.js';
import { RetentionChart } from './AnalysisChart.js';

const levels = (value: number) => [...highlightLevels].reverse().find((level) => value >= level) ?? 0;
const tabs = [
  ['metrics', '指标分析'],
  ['strategy', '报表整理与账号分发'],
  ['retention', '逐秒留存导入'],
  ['highlights', '爆款分析'],
] as const;
type AnalysisTab = (typeof tabs)[number][0];
const reviewFields = [
  ['subject', '选题'],
  ['content', '主要内容'],
  ['action', '角色动作'],
  ['reason', '表现原因假设'],
  ['evidence', '核验依据'],
  ['reuse', '可复用点'],
] as const;
const blankReview: NonNullable<Highlight['review']> = { subject: '', content: '', action: '', reason: '', evidence: '', reuse: '' };

function HighlightEditor({ projectId, row, onSaved }: { projectId: string; row: Highlight; onSaved: () => void }) {
  const [review, setReview] = useState(row.review ?? blankReview);
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const save = async () => {
    setBusy(true);
    setMessage('');
    try {
      await window.lumi.call('analysisReview', { projectId, id: row.id, review });
      setSaved(true);
      setMessage('复盘已保存。');
      onSaved();
    } catch {
      setMessage('复盘保存失败，请稍后重试。');
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="card feature-card" aria-label="作品复盘">
      <header className="row-between">
        <div>
          <h3>{row.row.title}</h3>
          <p className="muted">
            来源 {row.sourceName} · 第 {row.row.sourceRow} 行 · 观察截至 {row.observedDate}
          </p>
        </div>
        {/^https:\/\//.test(row.row.identity) && (
          <button
            onClick={() =>
              void window.lumi
                .call('analysisOpenLink', {
                  id: row.id,
                  projectId,
                })
                .catch(() => setMessage('作品链接暂时无法打开。'))
            }
          >
            查看作品
          </button>
        )}
      </header>
      <details className="analysis-map">
        <summary>资料位置与作品信息</summary>
        <p className="wrap">{row.copyPath}</p>
        <p>
          {row.row.account || row.row.publisher || '账号未填写'} · {row.row.postedDate ?? '发布日期未填写'}
        </p>
      </details>
      <div className="analysis-review-grid">
        {reviewFields.map(([key, label]) => (
          <label key={key}>
            {label}
            <textarea
              value={review[key]}
              maxLength={key === 'content' ? 2000 : key === 'subject' ? 500 : 1200}
              onChange={(event) => {
                setReview({ ...review, [key]: event.target.value });
                setSaved(false);
              }}
            />
          </label>
        ))}
      </div>
      <footer className="feature-actions">
        <button className="primary" disabled={busy || saved} onClick={() => void save()}>
          保存复盘
        </button>
      </footer>
      {message && (
        <p className="feature-notice" role="status">
          {message}
        </p>
      )}
    </section>
  );
}

function Highlights({ projectId }: { projectId: string }) {
  const [rows, setRows] = useState<Highlight[]>([]);
  const [level, setLevel] = useState(0);
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState('');
  const [message, setMessage] = useState('');
  const reload = () =>
    void window.lumi
      .call('analysisHighlights', { projectId })
      .then(setRows)
      .catch(() => setMessage('暂时无法读取爆款资料。'));
  useEffect(reload, [projectId]);
  const needle = search.trim().toLowerCase();
  const shown = rows.filter(
    (item) =>
      (!level || levels(item.peakViews) === level) &&
      [item.row.title, item.row.account, item.row.publisher].some((value) => value.toLowerCase().includes(needle)),
  );
  const current = shown.find((row) => row.id === selected);
  return (
    <>
      <section className="card feature-card" aria-label="爆款资料库">
        <header>
          <h3>爆款资料库</h3>
          <p className="muted">作品导入后按 7 万播放起入库，逐次记录最新和峰值播放。</p>
        </header>
        <div className="feature-toolbar">
          <label>
            播放量档位
            <select value={level} onChange={(event) => setLevel(Number(event.target.value))}>
              <option value={0}>所有档位</option>
              {highlightLevels.map((value) => (
                <option key={value} value={value}>
                  {value / 10000} 万档
                </option>
              ))}
            </select>
          </label>
          <label>
            搜索作品
            <input value={search} maxLength={150} onChange={(event) => setSearch(event.target.value)} />
          </label>
        </div>
        {message && <p role="status">{message}</p>}
        <div className="feature-table-scroll">
          <table className="feature-table">
            <thead>
              <tr>
                <th>作品</th>
                <th>账号</th>
                <th>最新播放</th>
                <th>峰值播放</th>
                <th>档位</th>
                <th>复盘</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((item) => (
                <tr key={item.id}>
                  <th>
                    {item.row.title}
                    <small>
                      {item.sourceName} · {item.row.postedDate ?? '日期未知'}
                    </small>
                  </th>
                  <td>{item.row.account || item.row.publisher || '—'}</td>
                  <td>{item.latestViews.toLocaleString('zh-CN')}</td>
                  <td>{item.peakViews.toLocaleString('zh-CN')}</td>
                  <td>{levels(item.peakViews) / 10000} 万档</td>
                  <td>
                    <button className="text-button" onClick={() => setSelected(item.id)}>
                      {item.review ? '查看复盘' : '写复盘'}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!shown.length && <p className="feature-empty">当前筛选没有爆款记录。</p>}
      </section>
      {current && <HighlightEditor key={current.id} row={current} projectId={projectId} onSaved={reload} />}
    </>
  );
}

export function AnalysisPanel({ projectId, projectName }: { projectId: string; projectName: string }) {
  const [tab, setTab] = useState<AnalysisTab>('metrics');
  const [imports, setImports] = useState<Summary[]>([]);
  const [selection, setSelection] = useState<Record<SourceKind, string>>({ metrics: '', retention: '' });
  const [record, setRecord] = useState<WorkbookData | null>(null);
  const [message, setMessage] = useState('');
  const selected = tab === 'highlights' || tab === 'strategy' ? '' : selection[tab] || imports.find((item) => item.kind === tab)?.id || '';
  const reload = () =>
    void window.lumi
      .call('analysisList', { projectId })
      .then(setImports)
      .catch(() => setMessage('暂时无法读取导入历史。'));
  useEffect(reload, [projectId]);
  useEffect(() => {
    setRecord(null);
    if (!selected) return;
    let active = true;
    void window.lumi
      .call('analysisLoad', { projectId, id: selected })
      .then((value: WorkbookData | null) => {
        if (active) setRecord(value);
      })
      .catch(() => {
        if (active) setMessage('暂时无法打开这份导入记录。');
      });
    return () => {
      active = false;
    };
  }, [projectId, selected]);
  const current = record?.id === selected ? record : null;
  return (
    <div className="feature-page analysis-workspace">
      <header className="page-heading">
        <div>
          <h2>数据分析</h2>
          <p>{projectName} · 作品表现、留存与复盘</p>
        </div>
      </header>
      <div className="segments" role="tablist" aria-label="数据分析类别">
        {tabs.map(([id, label]) => (
          <button
            key={id}
            role="tab"
            aria-selected={id === tab}
            className={id === tab ? 'active' : ''}
            onClick={() => {
              setTab(id);
              setMessage('');
            }}
          >
            {label}
          </button>
        ))}
      </div>
      {message && (
        <p className="feature-notice" role="status">
          {message}
        </p>
      )}
      {tab === 'highlights' ? (
        <Highlights projectId={projectId} />
      ) : tab === 'strategy' ? (
        <AnalysisStrategy projectId={projectId} />
      ) : (
        <>
          <AnalysisImport
            key={tab}
            kind={tab}
            projectId={projectId}
            onSaved={(summary) => {
              setImports((current) => [summary, ...current.filter((item) => item.id !== summary.id)]);
              setSelection((current) => ({ ...current, [summary.kind]: summary.id }));
            }}
          />
          <section className="card feature-card">
            <div className="feature-toolbar">
              <label>
                {tab === 'metrics' ? '已保存的作品数据' : '已保存的逐秒留存'}
                <select value={selected} onChange={(event) => setSelection({ ...selection, [tab]: event.target.value })}>
                  <option value="" disabled>
                    选择导入记录
                  </option>
                  {imports
                    .filter((item) => item.kind === tab)
                    .map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.name} · {item.sheet} · {item.from} 至 {item.to}
                      </option>
                    ))}
                </select>
              </label>
            </div>
            {current && <p className="muted wrap">已导入 · {current.copyPath}</p>}
          </section>
          {current?.kind === 'metrics' && <AnalysisMetrics key={current.id} projectId={projectId} data={current} />}
          {current?.kind === 'retention' && (
            <section className="card feature-card">
              <header>
                <h3>逐秒留存对比</h3>
                <p className="muted">
                  {current.approximate ? '近似数据' : '原始逐秒数据'}
                  {current.note && ' · ' + current.note} · {current.from} 至 {current.to}
                </p>
              </header>
              <RetentionChart rows={current.retentionRows} />
              {current.warnings.length > 0 && (
                <ul className="muted">
                  {current.warnings.map((line) => (
                    <li key={line}>{line}</li>
                  ))}
                </ul>
              )}
            </section>
          )}
        </>
      )}
    </div>
  );
}
