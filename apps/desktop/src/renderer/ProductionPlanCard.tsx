import React from 'react';
import type { ProductionPlan } from '../../../../packages/contracts/src/production-plan.js';
import { Icon } from './ui.js';

export const sampleRequest = '试做一份工具替换方案：用小扫帚清理满院落叶，再换清扫车把落叶收干净。';

export function ProductionPlanCard({
  plan,
  busy,
  onConfirm,
  onViewBatch,
}: {
  plan: ProductionPlan;
  busy: boolean;
  onConfirm: () => void;
  onViewBatch: () => void;
}) {
  return (
    <article className="review-package card" aria-label="制作方案">
      <header className="card-header">
        <span className="title-with-icon">
          <Icon name="review" />
          <strong>{plan.title}</strong>
        </span>
        <span className="tag">{plan.batchId ? '已确认' : '待确认'}</span>
      </header>
      <div className="review-package-body">
        <p>{plan.branch}</p>
        <dl className="review-facts">
          <div>
            <dt>需求</dt>
            <dd>{plan.brief}</dd>
          </div>
          <div>
            <dt>输出</dt>
            <dd>
              1 条 · {plan.durationSeconds} 秒 · {plan.aspectRatio}
            </dd>
          </div>
        </dl>
        <details open>
          <summary>完整提示词</summary>
          <div className="review-prompt">{plan.prompt}</div>
        </details>
        <details className="evidence-details">
          <summary>自查、修正与复查</summary>
          <ol>
            {plan.checks.map((check, index) => (
              <li key={index}>
                <p>发现问题 · {check.finding}</p>
                <p>已修正 · {check.correction}</p>
                <p>复查 · {check.verification}</p>
              </li>
            ))}
          </ol>
        </details>
        <details className="evidence-details">
          <summary>引用资料与版本</summary>
          <ul>
            {plan.sources.map((source) => (
              <li key={source.id}>
                {source.title} <code>{source.version}</code>
              </li>
            ))}
          </ul>
        </details>
      </div>
      <footer className="card-footnote">
        {plan.batchId ? (
          <button className="outline" onClick={onViewBatch}>
            查看关联批次
          </button>
        ) : (
          <button className="primary" onClick={onConfirm} disabled={busy}>
            确认方案并查看模拟报价
          </button>
        )}
        <span>本地实验 · 真实费用 ¥0.00</span>
      </footer>
    </article>
  );
}
