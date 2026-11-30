import React, { useMemo, useRef, useState } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import { Icon, Status, ResultStorage, Empty, shortId, type BatchRow, type BatchDetail, type Overview } from './ui.js';
import { BatchCard } from './BatchCard.js';

export function TaskPanel({
  overview,
  rows,
  selected,
  onSelect,
  detail,
  onCreate,
  onApprove,
  onReconcile,
  onRenewQuote,
  onReceive,
  onReview,
  ackLoss,
  setAckLoss,
  busy,
}: {
  overview: Overview;
  rows: BatchRow[];
  selected: string | null;
  onSelect: (id: string | null) => void;
  detail: BatchDetail | null;
  onCreate: () => void;
  onApprove: () => void;
  onReconcile: () => void;
  onRenewQuote: () => void;
  onReceive: () => void;
  onReview: () => void;
  ackLoss: boolean;
  setAckLoss: (v: boolean) => void;
  busy: boolean;
}) {
  const [filter, setFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [stress, setStress] = useState(false);
  const parent = useRef<HTMLDivElement>(null);
  const source = useMemo(
    () =>
      stress
        ? Array.from({ length: 1000 }, (_, index) => ({
            id: 'synthetic-' + index,
            projectId: 'presentation-only',
            state: index % 17 === 0 ? 'UNKNOWN' : 'DRAFT',
            reviewJson: '{}',
          }))
        : rows,
    [stress, rows],
  );
  const visible = useMemo(
    () =>
      source.filter(
        (row) =>
          (!search || row.id.toLowerCase().includes(search.toLowerCase())) &&
          (filter === 'all' ||
            (filter === 'attention' ? row.state === 'UNKNOWN' || row.state === 'SENDING' : !row.state || row.state === 'DRAFT')),
      ),
    [source, search, filter],
  );
  const virtual = useVirtualizer({
    count: visible.length,
    getScrollElement: () => parent.current,
    estimateSize: () => 78,
    getItemKey: (index) => visible[index]!.id,
    overscan: 4,
  });
  const selection = visible.find((row) => row.id === selected);
  const results = new Map(overview.simulationResults?.map((result) => [result.batchId, result]));
  return (
    <div className="task-page">
      <header className="page-heading">
        <div>
          <h2>批次与任务</h2>
          <p>按原请求跟进。云端受理、收片和检查分别记录。</p>
        </div>
        <button className="primary" onClick={onCreate} disabled={busy}>
          <Icon name="plus" />
          新建本地实验
        </button>
      </header>
      <section className="metric-grid" aria-label="任务统计">
        <div className="metric card">
          <span>
            <i className="dot run" />
            云端已受理 · 全局
          </span>
          <strong>
            {overview.counters.cloudActive ?? 0}
            <small>/ 5</small>
          </strong>
        </div>
        <div className="metric card attention">
          <span>
            <i className="dot unknown" />
            本地未知保留 · 全局
          </span>
          <strong>{overview.counters.unknownReservations ?? 0}</strong>
        </div>
        <div className="metric card">
          <span>
            <i className="dot idle" />
            本项目待审阅
          </span>
          <strong>{rows.filter((row) => !row.state).length}</strong>
        </div>
        <div className="metric card">
          <span>本次假平台创建 POST</span>
          <strong>{overview.fakeStats.wirePosts ?? 0}</strong>
        </div>
      </section>
      <div className="list-toolbar">
        <div className="segments" aria-label="任务状态筛选">
          {[
            ['all', '全部'],
            ['attention', '待核实'],
            ['draft', '草稿'],
          ].map(([value, label]) => (
            <button
              key={value}
              aria-pressed={filter === value}
              className={filter === value ? 'active' : ''}
              onClick={() => setFilter(value!)}
            >
              {label}
            </button>
          ))}
        </div>
        <label className="search-field task-search">
          <Icon name="search" size={15} />
          <input aria-label="搜索任务 ID" placeholder="搜索任务 ID" value={search} onChange={(event) => setSearch(event.target.value)} />
        </label>
        <details className="test-tools">
          <summary>开发验证</summary>
          <label>
            <input
              type="checkbox"
              checked={stress}
              onChange={(event) => {
                setStress(event.target.checked);
                onSelect(null);
              }}
            />
            1000 条虚构列表压力样本
          </label>
          <p>仅演示列表，不写业务记录。</p>
        </details>
      </div>
      {stress && <div className="inline-notice">当前为 1000 条纯展示样本，不是生成任务，不能批准或核对回执。</div>}
      <div className="task-table card">
        <div className="task-table-head">
          <span>条目 / 原请求</span>
          <span>生成</span>
          <span>收片 / 检查</span>
          <span>范围</span>
        </div>
        <div className="task-list" ref={parent} aria-label="任务列表">
          {!visible.length ? (
            <Empty
              icon="tasks"
              title={rows.length ? '没有符合条件的任务' : '这个项目还没有制作批次'}
              action={
                rows.length ? (
                  <button
                    onClick={() => {
                      setSearch('');
                      setFilter('all');
                    }}
                  >
                    清除筛选
                  </button>
                ) : (
                  <button className="outline" onClick={onCreate} disabled={busy}>
                    <Icon name="plus" />
                    创建本地实验
                  </button>
                )
              }
            >
              {rows.length ? '换个筛选条件，原任务仍然保留。' : '先讨论剧情，再确认范围与费用。开发版只创建不收费的本地实验。'}
            </Empty>
          ) : (
            <div style={{ height: virtual.getTotalSize(), position: 'relative' }}>
              {virtual.getVirtualItems().map((item) => {
                const row = visible[item.index]!,
                  result = results.get(row.id);
                return (
                  <button
                    key={row.id}
                    data-row-id={row.id}
                    className={'task-row ' + (selected === row.id ? 'selected' : '')}
                    style={{ height: 78, transform: `translateY(${item.start}px)` }}
                    onClick={() => onSelect(row.id)}
                  >
                    <span className="task-name">
                      <span className="task-icon">
                        <Icon name="file" />
                      </span>
                      <span>
                        <strong>{stress ? '虚构列表样本 ' + (item.index + 1) : '工具替换 · 本地实验'}</strong>
                        <code>{shortId(row.id)}</code>
                      </span>
                    </span>
                    <Status state={row.state ?? 'DRAFT'} />
                    <span className="task-axis">
                      <ResultStorage result={result} />
                      <Status axis="review" state={result?.review ?? 'NOT_CHECKED'} />
                    </span>
                    <span className="muted">1 条 · 15 秒</span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
        <div className="table-footer">
          {visible.length} 条{stress ? '展示样本' : '记录'} · 未知请求只核对原回执，不重发。
        </div>
      </div>
      {stress && selection ? (
        <div className="card details">
          <strong>纯展示样本</strong>
          <code>{selection.id}</code>
          <Status state={selection.state} />
          <p>未进入业务账本，不提供批准或生成动作。</p>
        </div>
      ) : (
        detail && (
          <BatchCard
            detail={detail}
            ackLoss={ackLoss}
            setAckLoss={setAckLoss}
            onApprove={onApprove}
            onReconcile={onReconcile}
            onRenewQuote={onRenewQuote}
            onReceive={onReceive}
            onReview={onReview}
            busy={busy}
          />
        )
      )}
    </div>
  );
}
