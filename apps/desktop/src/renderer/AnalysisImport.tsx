import React, { useEffect, useRef, useState } from 'react';
import {
  metricFieldNames,
  retentionFieldNames,
  validDay,
  type Column,
  type RatioUnit,
  type RetentionRow,
  type SourceField,
  type SourceKind,
  type Summary,
} from '../../../../packages/contracts/src/analytics.js';
import { RetentionChart } from './AnalysisChart.js';

const fields: Record<SourceField, string> = {
  title: '视频标题',
  views: '播放量',
  completion2: '2秒完播率',
  completion5: '5秒完播率',
  completion: '总完播率',
  share: '转发率',
  watchSeconds: '平均播放时长',
  videoSeconds: '视频时长',
  postedDate: '发布日期',
  account: '账号名称',
  publisher: '发布用户',
  category: '剧情种类（可选，留空自动识别）',
  identity: '作品 ID / 链接',
  observedPerSecond: '原表逐秒留存环比',
  benchmarkPerSecond: '原表对标环比',
  second: '播放秒数',
  accountRatio: '账号留存率',
  benchmarkRatio: '同类作品留存率',
};
const errors: Record<string, string> = {
  ANALYSIS_XLSX_REQUIRED: '请选择不超过 8 MiB 的 .xlsx 或 .csv 报表文件。',
  ANALYSIS_XLSX_INVALID: '无法读取此报表。可另存为未加密的 .xlsx 或 UTF-8 .csv 后重试。',
  ANALYSIS_XLSX_LIMIT: '报表超过导入范围，请缩小行、列或工作表数量。',
  ANALYSIS_SHEET_INVALID: '未找到所选工作表。',
  ANALYSIS_PREVIEW_EXPIRED: '预览已过期，请重新选择文件。',
  ANALYSIS_PREVIEW_REQUIRED: '请先更新预览并处理提示。',
  ANALYSIS_ROOT_UNAVAILABLE: '分析资料目录暂不可用。',
  IPC_COMMAND_INVALID: '报表数据超出工作台接口传输限制，请重启或更新工作台后重试。',
};
export function analysisError(cause: unknown, fallback: string) {
  return Object.entries(errors).find(([code]) => String(cause).includes(code))?.[1] ?? fallback;
}
type Columns = { columns: Column[]; suggested: Partial<Record<SourceField, string>>; sample: string[][]; lastRow: number };
type Preview = {
  id: string;
  warnings: string[];
  errors: string[];
  rowCount: number;
  sample: { title: string; views: number | null; postedDate: string | null }[];
  retention: RetentionRow[];
};
const encode = (file: File): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(reader.error);
    reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '');
    reader.readAsDataURL(file);
  });
const needed = new Set<SourceField>(['title', 'views', 'second', 'accountRatio']);

export function AnalysisImport({ projectId, kind, onSaved }: { projectId: string; kind: SourceKind; onSaved: (summary: Summary) => void }) {
  const fileInput = useRef<HTMLInputElement>(null);
  const fileVersion = useRef(0);
  const [source, setSource] = useState<{ name: string; token: string; sheets: string[] } | null>(null);
  const [sheet, setSheet] = useState('');
  const [header, setHeader] = useState('1');
  const [columns, setColumns] = useState<Columns | null>(null);
  const [mapping, setMapping] = useState<Columns['suggested']>({});
  const [unit, setUnit] = useState<RatioUnit>('auto');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [approximate, setApproximate] = useState(false);
  const [note, setNote] = useState('');
  const [preview, setPreview] = useState<Preview | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [saved, setSaved] = useState(false);
  const [loadState, setLoadState] = useState(false);
  const [dragging, setDragging] = useState(false);
  const invalidate = () => {
    setPreview(null);
    setSaved(false);
  };
  const read = async (file?: File) => {
    if (!file) return;
    const number = ++fileVersion.current;
    invalidate();
    setColumns(null);
    setSource(null);
    setMessage('');
    if (!/\.(?:xlsx|csv)$/i.test(file.name) || file.size > 8 * 1024 * 1024) {
      setMessage('请选择不超过 8 MiB 的 .xlsx 或 .csv 报表文件。');
      return;
    }
    setBusy(true);
    try {
      const { token, sheets } = (await window.lumi.call('analysisOpen', {
        projectId,
        kind,
        name: file.name,
        base64: await encode(file),
      })) as { token: string; sheets: string[] };
      if (number !== fileVersion.current) return;
      setSource({ name: file.name, token, sheets });
      setSheet(sheets[0] ?? '');
      setHeader('1');
      setMapping({});
    } catch (error) {
      if (number === fileVersion.current) setMessage(analysisError(error, '文件读取失败。'));
    } finally {
      if (number === fileVersion.current) setBusy(false);
    }
  };
  useEffect(() => {
    if (!source || !sheet || !/^\d+$/.test(header) || Number(header) < 1 || Number(header) > 5000) return;
    let current = true;
    setLoadState(true);
    void window.lumi
      .call('analysisSheet', { projectId, token: source.token, sheet, header: Number(header) })
      .then((value: Columns) => {
        if (current) {
          setColumns(value);
          setMapping(value.suggested);
        }
      })
      .catch((error) => {
        if (current) setMessage(analysisError(error, '无法读取表头。'));
      })
      .finally(() => {
        if (current) setLoadState(false);
      });
    return () => {
      current = false;
    };
  }, [source, sheet, header, projectId]);
  const requestPreview = async () => {
    if (!source) return;
    if (!validDay(from) || !validDay(to) || from > to) {
      setMessage('请填写有效的数据覆盖起止日期。');
      return;
    }
    setBusy(true);
    setMessage('');
    try {
      setPreview(
        await window.lumi.call('analysisPreview', {
          projectId,
          token: source.token,
          sheet,
          header: Number(header),
          mapping,
          unit,
          from,
          to,
          approximate,
          note,
        }),
      );
    } catch (error) {
      setMessage(analysisError(error, '预览未生成，请核对工作表及字段。'));
    } finally {
      setBusy(false);
    }
  };
  const save = async () => {
    if (!source || !preview) return;
    setBusy(true);
    setMessage('');
    try {
      const summary = (await window.lumi.call('analysisSave', { projectId, token: source.token, preview: preview.id })) as Summary;
      setSaved(true);
      onSaved(summary);
    } catch (error) {
      setMessage(analysisError(error, '导入未保存，请检查存放目录。'));
    } finally {
      setBusy(false);
    }
  };
  const template = async () => {
    setBusy(true);
    try {
      const output = await window.lumi.call('analysisTemplate', { projectId });
      setMessage('模板已保存到 ' + output.path);
    } catch (error) {
      setMessage(analysisError(error, '模板暂时无法保存。'));
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="feature-card card analysis-import" aria-label={kind === 'metrics' ? '指标 Excel 导入' : '逐秒留存 Excel 导入'}>
      <header className="row-between">
        <h3>{kind === 'metrics' ? '导入作品数据' : '导入逐秒留存'}</h3>
        {kind === 'retention' && (
          <button disabled={busy} onClick={() => void template()}>
            下载 Excel 模板
          </button>
        )}
      </header>
      <div
        className={'analysis-drop' + (dragging ? ' dragging' : '')}
        onDragOver={(event) => {
          event.preventDefault();
          if (!busy) setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(event) => {
          event.preventDefault();
          setDragging(false);
          if (!busy) void read(event.dataTransfer.files[0]);
        }}
      >
        <input
          ref={fileInput}
          type="file"
          aria-label={kind === 'metrics' ? '选择作品 Excel' : '选择逐秒留存 Excel'}
          accept=".xlsx,.csv"
          hidden
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = '';
            void read(file);
          }}
        />
        <button onClick={() => fileInput.current?.click()} disabled={busy}>
          选择报表（Excel / CSV）
        </button>
        <span>{source ? (saved ? '已导入 · ' : '待导入 · ') + source.name : '也可拖入 .xlsx / .csv · 最大 8 MiB'}</span>
      </div>
      {message && (
        <p className="feature-notice" role="status">
          {message}
        </p>
      )}
      {source && (
        <fieldset disabled={busy}>
          <div className="feature-toolbar">
            <label>
              工作表
              <select
                value={sheet}
                onChange={(event) => {
                  setColumns(null);
                  setSheet(event.target.value);
                  invalidate();
                }}
              >
                {source.sheets.map((item) => (
                  <option key={item}>{item}</option>
                ))}
              </select>
            </label>
            <label>
              表头行
              <input
                type="number"
                min={1}
                max={5000}
                value={header}
                onChange={(event) => {
                  setColumns(null);
                  setHeader(event.target.value);
                  invalidate();
                }}
              />
            </label>
            <label>
              数据开始日期
              <input
                type="date"
                value={from}
                onChange={(event) => {
                  setFrom(event.target.value);
                  invalidate();
                }}
              />
            </label>
            <label>
              数据结束日期
              <input
                type="date"
                value={to}
                onChange={(event) => {
                  setTo(event.target.value);
                  invalidate();
                }}
              />
            </label>
            <label>
              百分比口径
              <select
                value={unit}
                onChange={(event) => {
                  setUnit(event.target.value as RatioUnit);
                  invalidate();
                }}
              >
                <option value="auto">自动核对</option>
                <option value="fraction">小数 0–1</option>
                <option value="percent">百分数 0–100</option>
              </select>
            </label>
          </div>
          {kind === 'retention' && (
            <div className="feature-toolbar">
              <label>
                数据来源
                <select
                  value={approximate ? 'approximate' : 'original'}
                  onChange={(event) => {
                    setApproximate(event.target.value === 'approximate');
                    invalidate();
                  }}
                >
                  <option value="original">原始逐秒数据</option>
                  <option value="approximate">截图取点等近似数据</option>
                </select>
              </label>
              <label className="analysis-source-note">
                来源说明
                <input
                  maxLength={500}
                  value={note}
                  onChange={(event) => {
                    setNote(event.target.value);
                    invalidate();
                  }}
                />
              </label>
            </div>
          )}
          {loadState && <p className="feature-notice">正在读取表头和样例…</p>}
          {columns && (
            <>
              <details open className="analysis-map">
                <summary>字段映射</summary>
                <div className="analysis-map-grid">
                  {(kind === 'metrics' ? metricFieldNames : retentionFieldNames).map((field) => (
                    <label key={field}>
                      {fields[field]}
                      {needed.has(field) && '（必填）'}
                      <select
                        value={mapping[field] ?? ''}
                        onChange={(event) => {
                          const value = event.target.value;
                          setMapping((current) => {
                            const next = { ...current };
                            if (value) next[field] = value;
                            else delete next[field];
                            return next;
                          });
                          invalidate();
                        }}
                      >
                        <option value="">未映射</option>
                        {columns.columns.map((column) => (
                          <option key={column.id} value={column.id}>
                            {column.label}
                          </option>
                        ))}
                      </select>
                    </label>
                  ))}
                </div>
              </details>
              <details className="analysis-map">
                <summary>查看源表样例</summary>
                <div className="feature-table-scroll">
                  <table className="feature-table">
                    <thead>
                      <tr>
                        {columns.columns.map((column) => (
                          <th key={column.id}>{column.label}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {columns.sample.map((row, index) => (
                        <tr key={index}>
                          {row.map((cell, ci) => (
                            <td key={ci}>{cell || '—'}</td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </details>
            </>
          )}
          <div className="feature-actions analysis-preview-actions">
            <button disabled={loadState || !columns?.columns.length} onClick={() => void requestPreview()}>
              更新预览
            </button>
            <button className="primary" disabled={!preview || !!preview.errors.length || saved} onClick={() => void save()}>
              {saved ? '已保存' : kind === 'metrics' ? '确认保存导入' : '确认保存留存'}
            </button>
          </div>
          {preview && !saved && (
            <section aria-label="导入预览" className="analysis-preview">
              <strong>{preview.rowCount} 行有效明细</strong>
              {approximate && <p>近似数据 · {note}</p>}
              {preview.errors.length > 0 && (
                <ul className="field-error">
                  {preview.errors.map((line) => (
                    <li key={line}>{line}</li>
                  ))}
                </ul>
              )}
              {preview.warnings.length > 0 && (
                <ul className="muted">
                  {preview.warnings.map((line) => (
                    <li key={line}>{line}</li>
                  ))}
                </ul>
              )}
              {kind === 'retention' && preview.retention.length > 0 && <RetentionChart rows={preview.retention} />}
              {preview.sample.length > 0 && (
                <div className="feature-table-scroll">
                  <table className="feature-table">
                    <thead>
                      <tr>
                        <th>视频标题</th>
                        <th>播放量</th>
                        <th>发布日期</th>
                      </tr>
                    </thead>
                    <tbody>
                      {preview.sample.map((row, i) => (
                        <tr key={i}>
                          <td>{row.title}</td>
                          <td>{row.views?.toLocaleString('zh-CN') ?? '—'}</td>
                          <td>{row.postedDate ?? '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          )}
        </fieldset>
      )}
    </section>
  );
}
