import React, { useEffect, useState } from 'react';
import type { DailyProgress, DailyRow } from '../../../../packages/contracts/src/daily.js';
import { accountColorOf, type AccountColor } from '../../../../packages/contracts/src/video-publishing.js';
import { VIDEO_MODELS } from '../../../../packages/providers/src/video/catalog.js';
import type { PublishAccount } from './PublishAccounts.js';
import { Icon } from './ui.js';

const progressLabels: Record<DailyProgress, string> = {
  pending: '待制作',
  failed: '生成失败',
  succeeded: '生成成功',
  published: '已发布',
  discarded: '废弃',
};
const labels: Record<string, string> = {
  OPEN: '待确认',
  APPROVED: '已批准',
  SENDING: '提交中',
  ACCEPTED: '已受理',
  RUNNING: '生成中',
  SUCCEEDED: '待收片',
  SAVED: '已存盘',
  UNKNOWN: '待核对',
  FAILED: '生成失败',
  EXPIRED: '已过期',
  REJECTED: '已拒绝',
};
const issues: Record<string, string> = {
  DAILY_AMBIGUOUS_FILES: '发现多个同版本候选，请核对文件归属。',
  VIDEO_REVIEW_FILE_EXISTS: '目标位置已有同名文件，请核对后重试。',
  VIDEO_REVIEW_FILE_CHANGED: '成片内容或位置与登记不一致。',
  VIDEO_REVIEW_BUSY: '成片正在处理，请稍后重试。',
  DAILY_FILENAME_UNVERIFIED: '无法核对文件编号与视频版本。',
};
const formatDay = new Intl.DateTimeFormat('sv-SE', { year: 'numeric', month: '2-digit', day: '2-digit' });
const rowDate = (row: DailyRow) => row.batchDate ?? formatDay.format(row.createdAt);
const rowKey = (row: { quoteId: string; itemNo: number }) => row.quoteId + ':' + row.itemNo;
const displayTitle = (row: DailyRow) => (row.sequenceNo ? `${row.sequenceNo}-${row.title}` : row.title);
type SyncResult = Pick<DailyRow, 'quoteId' | 'itemNo'> & { status: 'updated' | 'skipped' | 'error'; code?: string };

function resolveAccountColor(accounts: PublishAccount[], suffix: string | null): AccountColor | null {
  if (!suffix) return null;
  const index = accounts.findIndex((item) => item.suffix === suffix);
  if (index >= 0) return accountColorOf(accounts[index]!, index);
  return accountColorOf({ suffix }, 0);
}

function TitleCell({ row, onSave }: { row: DailyRow; onSave: (value: string) => Promise<void> }) {
  const [draft, setDraft] = useState(row.publishTitle ?? '');
  const [editing, setEditing] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState(false);
  if (editing)
    return (
      <form
        className="daily-title-form"
        onSubmit={(event) => {
          event.preventDefault();
          setBusy(true);
          setError(false);
          void onSave(draft)
            .then(() => setEditing(false))
            .catch(() => setError(true))
            .finally(() => setBusy(false));
        }}
      >
        <input
          aria-label={'发布标题 ' + row.title}
          value={draft}
          maxLength={120}
          autoFocus
          onChange={(event) => setDraft(event.target.value)}
        />
        <button disabled={busy}>保存</button>
        <button type="button" disabled={busy} onClick={() => setEditing(false)}>
          取消
        </button>
        {error && <small role="alert">发布标题保存失败</small>}
      </form>
    );
  return (
    <div className="daily-title-wrap">
      <div className="daily-title">
        {row.publishTitle ? (
          <button
            className="text-button daily-publish-copy"
            title="点击复制发布标题"
            onClick={() => {
              void navigator.clipboard
                .writeText(row.publishTitle!)
                .then(() => setCopied(true))
                .catch(() => setError(true));
            }}
          >
            {row.publishTitle}
          </button>
        ) : (
          <span className="muted">待补充发布标题</span>
        )}
        <button
          className="text-button daily-edit-btn"
          aria-label={'编辑发布标题 ' + row.title}
          onClick={() => {
            setDraft(row.publishTitle ?? '');
            setCopied(false);
            setError(false);
            setEditing(true);
          }}
        >
          <Icon name="edit" size={13} />
          编辑
        </button>
      </div>
      {copied && <small role="status">已复制</small>}
      {error && <small role="alert">复制失败</small>}
    </div>
  );
}

export function DailyPanel({ projectId, projectName, onSettings }: { projectId: string; projectName: string; onSettings: () => void }) {
  const [rows, setRows] = useState<DailyRow[]>([]);
  const [accounts, setAccounts] = useState<PublishAccount[]>([]);
  const [date, setDate] = useState<string | null>(null);
  const [batchNo, setBatchNo] = useState('');
  const [category, setCategory] = useState('');
  const [model, setModel] = useState('');
  const [progress, setProgress] = useState('');
  const [selection, setSelection] = useState<string[]>([]);
  const [detail, setDetail] = useState<DailyRow | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<DailyRow | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [confirmSync, setConfirmSync] = useState(false);
  const [busyRows, setBusyRows] = useState<string[]>([]);
  const [ready, setReady] = useState(false);
  const [message, setMessage] = useState('');
  const [issuesByRow, setIssuesByRow] = useState<Record<string, string>>({});

  const load = async () => {
    const value = (await window.lumi.call('dailyRows', { projectId })) as { rows: DailyRow[] };
    setRows(value.rows);
    setDate((previous) => previous ?? [...new Set(value.rows.map(rowDate))].sort().at(-1) ?? '');
    setReady(true);
  };
  useEffect(() => {
    if (!projectId) return;
    void load().catch(() => setMessage('暂时无法读取每日批次。'));
    void window.lumi
      .call('videoPublishAccounts')
      .then((value) => setAccounts(value.accounts))
      .catch(() => setMessage('暂时无法读取发布账号。'));
  }, [projectId]);

  const dates = [...new Set(rows.map(rowDate))].sort().reverse();
  const dayRows = rows.filter((row) => !date || rowDate(row) === date);
  const dayTaskRows = dayRows.filter((row) => row.jobId !== null);
  const showingQuotes = progress === 'quote';
  const dayScopeRows = showingQuotes ? dayRows.filter((row) => row.jobId === null) : dayTaskRows;
  const batchNumbers = [...new Set(dayScopeRows.map((row) => row.batchNo))].sort((a, b) => b - a);
  const activeBatchNo = batchNo && batchNumbers.includes(Number(batchNo)) ? batchNo : '';
  const batchRows = activeBatchNo ? dayRows.filter((row) => String(row.batchNo) === activeBatchNo) : dayRows;
  const taskRows = batchRows.filter((row) => row.jobId !== null);
  const scopeRows = showingQuotes ? batchRows.filter((row) => row.jobId === null) : taskRows;
  const shown = scopeRows
    .filter(
      (row) =>
        (!category || row.category === category) &&
        (!model || row.modelId === model) &&
        (showingQuotes || !progress || row.progress === progress),
    )
    .slice()
    .sort((a, b) => {
      const dateCmp = rowDate(b).localeCompare(rowDate(a));
      if (dateCmp !== 0) return dateCmp;
      if (a.batchNo !== b.batchNo) return b.batchNo - a.batchNo;
      const catCmp = a.category.localeCompare(b.category, 'zh-CN');
      if (catCmp !== 0) return catCmp;
      const seqA = a.sequenceNo ?? Number.MAX_SAFE_INTEGER;
      const seqB = b.sequenceNo ?? Number.MAX_SAFE_INTEGER;
      if (seqA !== seqB) return seqA - seqB;
      return a.itemNo - b.itemNo;
    });
  const visibleSelected = shown.filter((row) => selection.includes(rowKey(row)));
  const targets = visibleSelected.length ? visibleSelected : shown;
  const sync = async () => {
    setConfirmSync(false);
    setSyncing(true);
    setMessage('');
    setIssuesByRow({});
    try {
      const { results } = (await window.lumi.call('dailySync', {
        projectId,
        rows: targets.map(({ quoteId, itemNo }) => ({ quoteId, itemNo })),
      })) as { results: SyncResult[] };
      const failed = results.filter((row) => row.status === 'error');
      setIssuesByRow(Object.fromEntries(failed.map((row) => [rowKey(row), issues[row.code ?? ''] ?? '文件暂时无法整理，请核对路径。'])));
      setMessage(
        '已核对整理 ' +
          results.filter((row) => row.status === 'updated').length +
          ' 条，跳过未收片 ' +
          results.filter((row) => row.status === 'skipped').length +
          ' 条，待核对 ' +
          failed.length +
          ' 条。',
      );
      await load();
    } catch {
      setMessage('整理未完成，请稍后重试。');
    } finally {
      setSyncing(false);
    }
  };
  const deleteDraft = async (row: DailyRow) => {
    setDeleting(true);
    setMessage('');
    try {
      const { quoteId, itemNo } = row;
      await window.lumi.call('dailyDeleteDrafts', { projectId, rows: [{ quoteId, itemNo }] });
      const key = rowKey(row);
      setRows((current) => current.filter((entry) => rowKey(entry) !== key));
      setSelection((current) => current.filter((item) => item !== key));
      setMessage('已删除未确认报价。');
    } catch {
      setMessage('这条报价可能已提交或换成新报价，列表已尝试刷新。');
      void load().catch(() => setMessage('删除未完成，暂时无法刷新列表。'));
    } finally {
      setDeleting(false);
      setDeleteTarget(null);
    }
  };
  const edit = async (row: DailyRow, field: string, value: string | null) => {
    const key = rowKey(row);
    setBusyRows((current) => [...current, key]);
    try {
      await window.lumi.call('dailyEdit', { projectId, quoteId: row.quoteId, itemNo: row.itemNo, change: { field, value } });
      await load();
    } catch (error) {
      setMessage('保存失败，请检查发布账号或稍后重试。');
      throw error;
    } finally {
      setBusyRows((current) => current.filter((item) => item !== key));
    }
  };
  return (
    <div className="batch-workspace feature-page">
      <header className="page-heading">
        <div>
          <h2>每日批次</h2>
          <p>{projectName} · 按制作日期与批次查看与整理</p>
        </div>
        <div className="feature-actions">
          <button onClick={() => void load().catch(() => setMessage('刷新失败。'))}>刷新列表</button>
          <button
            className="primary"
            disabled={!targets.length || targets.length > 500 || syncing || busyRows.length > 0}
            onClick={() => setConfirmSync(true)}
          >
            {syncing ? '正在整理…' : '一键更新'}
          </button>
        </div>
      </header>
      <div className="batch-summary">
        <div>
          <strong>{taskRows.length}</strong>
          <span>制作任务</span>
        </div>
        <div>
          <strong>{taskRows.filter((row) => row.filePath).length}</strong>
          <span>视频已保存</span>
        </div>
        {Object.entries(progressLabels)
          .filter(([key]) => key !== 'pending')
          .map(([key, label]) => (
            <div key={key} className={'summary-' + key}>
              <strong>{taskRows.filter((row) => row.progress === key).length}</strong>
              <span>{label}</span>
            </div>
          ))}
      </div>
      <div className="card feature-card">
        <div className="feature-toolbar">
          <label>
            制作日期
            <select
              aria-label="制作日期"
              value={date ?? ''}
              onChange={(event) => {
                setDate(event.target.value);
                setBatchNo('');
                setCategory('');
                setModel('');
                setSelection([]);
              }}
            >
              <option value="">全部日期</option>
              {dates.map((value) => (
                <option key={value}>{value}</option>
              ))}
            </select>
          </label>
          <label>
            制作批次
            <select
              aria-label="制作批次"
              value={activeBatchNo}
              onChange={(event) => {
                setBatchNo(event.target.value);
                setCategory('');
                setModel('');
                setSelection([]);
              }}
            >
              <option value="">全部批次</option>
              {batchNumbers.map((value) => (
                <option value={String(value)} key={value}>
                  第 {value} 批（{dayScopeRows.filter((row) => row.batchNo === value).length}条）
                </option>
              ))}
            </select>
          </label>
          <label>
            剧情系列
            <select aria-label="剧情系列" value={category} onChange={(event) => setCategory(event.target.value)}>
              <option value="">全部系列</option>
              {[...new Set(scopeRows.map((row) => row.category))].map((value) => (
                <option key={value}>{value}</option>
              ))}
            </select>
          </label>
          <label>
            制作工具
            <select aria-label="制作工具" value={model} onChange={(event) => setModel(event.target.value)}>
              <option value="">全部工具</option>
              {[...new Set(scopeRows.map((row) => row.modelId))].map((value) => (
                <option value={value} key={value}>
                  {VIDEO_MODELS.find((item) => item.id === value)?.label ?? value}
                </option>
              ))}
            </select>
          </label>
          <label>
            当前进度
            <select
              aria-label="筛选当前进度"
              value={progress}
              onChange={(event) => {
                const next = event.target.value;
                setProgress(next);
                if ((next === 'quote') !== showingQuotes) {
                  setBatchNo('');
                  setCategory('');
                  setModel('');
                  setSelection([]);
                }
              }}
            >
              <option value="">全部进度</option>
              <option value="quote">未确认报价</option>
              {Object.entries(progressLabels).map(([key, label]) => (
                <option value={key} key={key}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <span className="muted">
            {shown.length} 条 · 已选 {visibleSelected.length} 条
          </span>
        </div>
        {message && (
          <p className="feature-notice" role="status">
            {message}
          </p>
        )}
        {targets.length > 500 && <p className="feature-notice">一次最多整理 500 条，请缩小筛选范围。</p>}
        {!accounts.length && (
          <p className="feature-notice">
            发布账号用于本地标记。
            <button className="text-button" onClick={onSettings}>
              前往设置添加账号
            </button>
          </p>
        )}
        <div className="feature-table-scroll">
          <table className="feature-table daily-table">
            <thead>
              <tr>
                <th className="daily-col-check">
                  <input
                    type="checkbox"
                    aria-label="选中当前筛选的任务"
                    checked={!!shown.length && visibleSelected.length === shown.length}
                    onChange={(event) => setSelection(event.target.checked ? shown.map(rowKey) : [])}
                  />
                </th>
                <th className="daily-col-title">剧情与发布标题</th>
                <th className="daily-col-account">发布账号</th>
                <th className="daily-col-prompt">提示词</th>
                <th className="daily-col-series">系列 / 工具</th>
                <th className="daily-col-duration">时长</th>
                <th className="daily-col-file">成片与版本</th>
                <th className="daily-col-progress">当前进度</th>
                <th className="daily-col-detail">详情</th>
                <th className="daily-delete-column">操作</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((row) => {
                const key = rowKey(row);
                const busy = syncing || deleting || busyRows.includes(key);
                const version = row.filePath?.match(/-v(\d+)(?:[-.]|$)/i)?.[1];
                const accountColor = resolveAccountColor(accounts, row.account);
                const hasEdited = row.derivativePaths.length > 0;
                const fullTitle = displayTitle(row);
                return (
                  <tr key={key}>
                    <td className="daily-col-check">
                      <input
                        type="checkbox"
                        aria-label={'选择 ' + fullTitle}
                        checked={selection.includes(key)}
                        onChange={(event) => {
                          const checked = event.target.checked;
                          setSelection((current) => (checked ? [...current, key] : current.filter((item) => item !== key)));
                        }}
                      />
                    </td>
                    <td className="daily-col-title">
                      <strong className="daily-story-title">{fullTitle}</strong>
                      <TitleCell row={row} onSave={(value) => edit(row, 'title', value)} />
                      {issuesByRow[key] && <small className="field-error">{issuesByRow[key]}</small>}
                    </td>
                    <td className="daily-col-account">
                      <select
                        className={accountColor ? 'account-pill account-color-' + accountColor : undefined}
                        aria-label={'发布账号 ' + fullTitle}
                        disabled={busy}
                        value={row.account ?? ''}
                        onChange={(event) => void edit(row, 'account', event.target.value || null).catch(() => undefined)}
                      >
                        <option value="">无账号</option>
                        {row.account && !accounts.some((item) => item.suffix === row.account) && (
                          <option value={row.account}>{row.account}</option>
                        )}
                        {accounts.map((item) => (
                          <option key={item.suffix} value={item.suffix}>
                            {item.name}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="daily-col-prompt">
                      <button className="text-button daily-nowrap-btn" onClick={() => setDetail(row)}>
                        查看提示词
                      </button>
                    </td>
                    <td className="daily-col-series">
                      <span className="daily-nowrap">{row.category}</span>
                      <small>{VIDEO_MODELS.find((item) => item.id === row.modelId)?.label ?? row.modelId}</small>
                      <span className={row.batchNo > 1 ? 'daily-batch-tag daily-batch-tag-multi' : 'daily-batch-tag'}>
                        第 {row.batchNo} 批
                      </span>
                    </td>
                    <td className="daily-col-duration">
                      <span className="daily-nowrap">{row.durationSeconds} 秒</span>
                    </td>
                    <td className="daily-col-file">
                      <span className="daily-nowrap">{version ? '视频 v' + version : '待存盘'}</span>
                      {hasEdited && (
                        <span className="daily-edited-tag">
                          {row.progress === 'discarded' ? '含剪辑版' : '已剪辑（原片已归档）'}
                        </span>
                      )}
                      {row.filePath && (
                        <button
                          className="text-button daily-nowrap-btn"
                          title={hasEdited ? '优先定位到最新剪辑版' : '在文件夹中查看成片'}
                          onClick={() =>
                            void window.lumi.call('revealVideo', { jobId: row.jobId }).catch(() => setMessage('暂时无法打开成片文件夹。'))
                          }
                        >
                          打开位置
                        </button>
                      )}
                    </td>
                    <td className="daily-col-progress">
                      <select
                        className={'progress-pill progress-' + row.progress}
                        aria-label={'设置进度 ' + fullTitle}
                        disabled={busy}
                        value={row.progress}
                        onChange={(event) => void edit(row, 'progress', event.target.value).catch(() => undefined)}
                      >
                        {Object.entries(progressLabels).map(([key, label]) => (
                          <option value={key} key={key}>
                            {label}
                          </option>
                        ))}
                      </select>
                      <small className="daily-nowrap">
                        {row.jobId ? '平台' : '报价'} · {labels[row.cloudState] ?? '待处理'}
                      </small>
                    </td>
                    <td className="daily-col-detail">
                      <button className="text-button daily-nowrap-btn" onClick={() => setDetail(row)}>
                        查看详情
                      </button>
                    </td>
                    <td className="daily-delete-column">
                      <button
                        type="button"
                        className="daily-delete-button"
                        aria-label={'删除未确认报价 ' + fullTitle}
                        title={row.jobId ? '制作任务可通过废弃操作处理' : '删除未确认报价'}
                        disabled={busy || row.jobId !== null}
                        onClick={() => setDeleteTarget(row)}
                      >
                        <Icon name="trash" size={16} />
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {!shown.length && (
          <p className="feature-empty">
            {!ready
              ? '正在读取每日批次…'
              : showingQuotes
                ? '当前筛选范围没有未确认报价。'
                : '当前筛选范围没有制作任务。确认报价后，制作任务会出现在这里。'}
          </p>
        )}
      </div>
      {detail && (
        <div className="feature-overlay" onClick={() => setDetail(null)}>
          <section className="card feature-dialog" role="dialog" aria-label="任务详情" onClick={(event) => event.stopPropagation()}>
            <header className="row-between">
              <div className="daily-detail-heading">
                <h3>{displayTitle(detail)}</h3>
                <span className={detail.batchNo > 1 ? 'daily-batch-tag daily-batch-tag-multi' : 'daily-batch-tag'}>
                  {rowDate(detail)} · 第 {detail.batchNo} 批
                </span>
              </div>
              <button onClick={() => setDetail(null)}>关闭</button>
            </header>
            <h4>提示词</h4>
            <div className="feature-prompt">{detail.prompt}</div>
            <h4>文件位置</h4>
            {detail.filePath ? (
              <ul>
                {[...detail.derivativePaths, detail.filePath, detail.coverPath].filter(Boolean).map((file) => (
                  <li key={file}>{file}</li>
                ))}
              </ul>
            ) : (
              <p>成片待存盘。</p>
            )}
          </section>
        </div>
      )}
      {deleteTarget && (
        <div className="feature-overlay">
          <section className="card feature-dialog" role="dialog" aria-modal="true" aria-label="删除未确认报价">
            <h3>删除未确认报价？</h3>
            <p>「{deleteTarget.title}」将从待制作列表移除。以后再制作时需重新报价。</p>
            <footer className="feature-actions">
              <button disabled={deleting} onClick={() => setDeleteTarget(null)}>
                取消
              </button>
              <button className="daily-delete-button" disabled={deleting} onClick={() => void deleteDraft(deleteTarget)}>
                {deleting ? '正在删除…' : '删除报价'}
              </button>
            </footer>
          </section>
        </div>
      )}
      {confirmSync && (
        <div className="feature-overlay">
          <section className="card feature-dialog" role="dialog" aria-label="确认整理视频">
            <h3>整理 {targets.length} 条任务？</h3>
            <p>按当前账号、进度和剪辑版本同步整理文件：剪辑片留主目录并自动将原片归档至「原片」，拖入「废片」的任务自动标记废弃。</p>
            <footer className="feature-actions">
              <button onClick={() => setConfirmSync(false)}>取消</button>
              <button className="primary" onClick={() => void sync()}>
                开始整理
              </button>
            </footer>
          </section>
        </div>
      )}
    </div>
  );
}
