import React from 'react';
import { Icon, Status, ResultStorage, dateTime, money, shortId, type BatchDetail } from './ui.js';

export function BatchCard({
  detail,
  ackLoss,
  setAckLoss,
  onApprove,
  onReconcile,
  onRenewQuote,
  onReceive,
  onReview,
  busy,
  compact = false,
}: {
  detail: BatchDetail;
  ackLoss: boolean;
  setAckLoss: (value: boolean) => void;
  onApprove: () => void;
  onReconcile: () => void;
  onRenewQuote: () => void;
  onReceive: () => void;
  onReview: () => void;
  busy: boolean;
  compact?: boolean;
}) {
  const { review, quote, approval, attempt } = detail;
  const expires = quote?.expiresAt ?? 0;
  const quoteValid = quote?.exactness === 'exact' && expires > Date.now();
  const unknown = attempt?.state === 'UNKNOWN' || attempt?.state === 'SENDING';
  return (
    <article className={'review-package card ' + (compact ? 'compact' : '')} aria-label="原批次审阅包">
      <header className="card-header">
        <span className="title-with-icon">
          <Icon name="review" />
          <strong>原批次审阅包</strong>
          <code>{shortId(detail.batch.id)}</code>
        </span>
        <span className="tag">本地实验 · 不收费</span>
      </header>
      <div className="review-package-body">
        <div className="row-between">
          <h3>{detail.plan?.title ?? '工具替换 · 本地实验'}</h3>
          {quote && !quoteValid && !attempt ? (
            <span className="status warn">报价已到期</span>
          ) : (
            <Status state={attempt?.state ?? (quoteValid ? 'AWAITING_APPROVAL' : 'DRAFT')} />
          )}
        </div>
        <p className="review-prompt">{review.prompt}</p>
        <dl className="review-facts">
          <div>
            <dt>范围</dt>
            <dd>{review.quantity} 条 × 1 次</dd>
          </div>
          <div>
            <dt>画幅 / 时长</dt>
            <dd>
              {review.aspectRatio} · {review.durationSeconds} 秒
            </dd>
          </div>
          <div>
            <dt>参考图</dt>
            <dd>
              {review.resources.length} 份{detail.plan ? '本地模拟引用' : '已绑定'}
            </dd>
          </div>
          <div>
            <dt>制作通道</dt>
            <dd>本机模拟平台</dd>
          </div>
        </dl>
        {unknown && (
          <div className="unknown-notice">
            <Icon name="info" />
            <div>
              <strong>受理结果还没核实</strong>
              <p>可能已扣费（本实验实际不收费）。保留原请求核对回执，不自动重发。</p>
              <code>{attempt?.error ?? 'SUBMISSION_UNKNOWN'}</code>
            </div>
          </div>
        )}
        <div className="review-dimensions">
          <Status state={attempt?.state ?? 'DRAFT'} />
          <ResultStorage result={detail.result} />
          <Status axis="review" state={detail.result?.review ?? 'NOT_CHECKED'} />
          <Status axis="delivery" state={detail.result?.archivedAt ? 'DELIVERED' : 'NOT_DELIVERED'} />
        </div>
        {!compact && (
          <details className="evidence-details">
            <summary>快照、原报价与事件依据</summary>
            <dl className="metadata">
              <dt>审阅指纹</dt>
              <dd className="mono wrap">{detail.batch.reviewHash}</dd>
              <dt>报价来源</dt>
              <dd>{quote?.pricingVersion ?? '尚无报价回执'}</dd>
              <dt>报价 ID</dt>
              <dd className="mono wrap">{quote?.quoteId ?? '—'}</dd>
              <dt>云任务 ID</dt>
              <dd className="mono wrap">{attempt?.providerTaskId ?? '未取得'}</dd>
            </dl>
            <ol className="event-list">
              {detail.events.map((event) => (
                <li key={event.sequence}>
                  <span className="event-dot" />
                  <code>#{event.sequence}</code>
                  <span>
                    {(
                      {
                        'batch.created': '原批次已记录',
                        'quote.requested': '报价请求已保存',
                        'quote.received': '报价回执已保存',
                        'approval.recorded': '批准已记录',
                        'attempt.prepared': '提交意图已保存',
                        'attempt.sending': '请求进入发送阶段',
                        'attempt.unknown': '受理结果待核实',
                        'attempt.accepted': '原请求已受理',
                      } as Record<string, string>
                    )[event.type] ?? event.type}
                  </span>
                </li>
              ))}
            </ol>
          </details>
        )}
      </div>
      <footer className="quote-footer">
        <div>
          <span className="muted">模拟报价</span>
          <strong>{quote ? money(quote.amount) : '等待精确报价'}</strong>
          <small>真实费用 ¥0.00</small>
        </div>
        <div>
          <span className="muted">报价有效至</span>
          <span className="mono">{expires ? dateTime(expires) : '—'}</span>
          <small>{approval ? (approval.expiresAt > Date.now() ? '批准已记录' : '批准已到期') : '尚未批准'}</small>
        </div>
        <div className="quote-action">
          {!attempt ? (
            detail.plan && !quoteValid ? (
              <button className="outline" disabled={busy} onClick={onRenewQuote}>
                更新本批模拟报价
              </button>
            ) : (
              <>
                <label className="subtle-check">
                  <input type="checkbox" checked={ackLoss} onChange={(event) => setAckLoss(event.target.checked)} />
                  模拟回执丢失
                </label>
                <button className="primary" disabled={busy || !quoteValid} onClick={onApprove}>
                  <Icon name="review" />
                  查看并批准本地模拟
                </button>
              </>
            )
          ) : unknown ? (
            <button disabled={busy} className="outline" onClick={onReconcile}>
              <Icon name="search" />
              核对原回执
            </button>
          ) : detail.result?.metadata ? (
            <button className="outline" onClick={onReview}>
              查看测试片
            </button>
          ) : ['ACCEPTED', 'RUNNING', 'SUCCEEDED'].includes(attempt.state) && attempt.providerTaskId ? (
            <button className="outline" onClick={onReceive} disabled={busy}>
              收取模拟测试片
            </button>
          ) : (
            <span className="muted">沿原请求查看进度</span>
          )}
        </div>
      </footer>
      <div className="card-footnote">
        <Icon name="info" size={13} />
        {!quoteValid
          ? attempt
            ? '可继续查询原任务的受理状态。'
            : detail.plan
              ? '更新本批报价后再批准。'
              : '缺少有效精确报价。'
          : '批准由独立确认窗口记录。'}
      </div>
    </article>
  );
}
