import React, { useEffect, useMemo, useState } from 'react';
import {
  DEFAULT_STRATEGY_SETTINGS,
  type PublishAllocationPlan,
  type StrategyReport,
  type StrategySettings,
  type StrategySortMode,
} from '../../../../packages/contracts/src/analytics.js';

type StrategyResponse = StrategyReport & { strategyFile: string | null };

const SORT_LABELS: Record<StrategySortMode, string> = {
  score: '播放综合（破万率 + 中位数）',
  median: '播放中位数优先',
  hitRate: '达标率（破万率）优先',
  avg: '平均播放量优先',
  total: '累计总播放量优先',
};

const SOURCE_LABELS: Record<string, string> = {
  manual: '人工修正',
  sheet: '原表字段',
  ledger: '账本匹配',
  keyword: '关键词识别',
  unclassified: '未分类',
};

const pct = (value: number | null) => (value === null ? '—' : (value * 100).toFixed(1) + '%');
const num = (value: number | null) => (value === null ? '—' : Math.round(value).toLocaleString('zh-CN'));

export function AnalysisStrategy({ projectId }: { projectId: string }) {
  const [report, setReport] = useState<StrategyResponse | null>(null);
  const [settings, setSettings] = useState<StrategySettings>(DEFAULT_STRATEGY_SETTINGS);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [matrixCategory, setMatrixCategory] = useState('');
  const [recordFilterCat, setRecordFilterCat] = useState('');
  const [recordFilterAcc, setRecordFilterAcc] = useState('');
  const [recordSearch, setRecordSearch] = useState('');
  const [planCounts, setPlanCounts] = useState<Record<string, string>>({});
  const [plan, setPlan] = useState<PublishAllocationPlan | null>(null);

  const load = async () => {
    setBusy(true);
    try {
      const next = (await window.lumi.call('analysisStrategy', { projectId })) as StrategyResponse;
      setReport(next);
      setSettings(next.settings);
      setDirty(false);
      setPlanCounts((prev) => {
        if (Object.keys(prev).length) return prev;
        const seed: Record<string, string> = {};
        for (const cat of next.knownCategories) seed[cat] = '';
        return seed;
      });
    } catch {
      setMessage('暂时无法加载报表整理与账号分发策略。');
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    setPlan(null);
    setPlanCounts({});
    void load();
  }, [projectId]);

  const allAccounts = useMemo(() => {
    if (!report) return [];
    const merged = [...report.activeAccounts, ...report.pausedAccounts];
    const seen = new Set<string>();
    return merged.filter((a) => {
      const k = a.name.toLowerCase();
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
  }, [report]);

  const pausedSet = useMemo(() => new Set(settings.pausedAccounts.map((a) => a.toLowerCase())), [settings.pausedAccounts]);

  const togglePaused = (accountName: string) => {
    const key = accountName.toLowerCase();
    const nextPaused = pausedSet.has(key)
      ? settings.pausedAccounts.filter((item) => item.toLowerCase() !== key)
      : [...settings.pausedAccounts, accountName];
    setSettings({ ...settings, pausedAccounts: nextPaused });
    setDirty(true);
  };

  const saveSettings = async () => {
    setBusy(true);
    setMessage('');
    try {
      const next = (await window.lumi.call('analysisSaveStrategy', { projectId, settings })) as StrategyResponse;
      setReport(next);
      setSettings(next.settings);
      setDirty(false);
      setPlan(null);
      setMessage('分流策略已保存，并已同步更新 publish-strategy.json。');
    } catch {
      setMessage('保存策略失败，请检查数值范围。');
    } finally {
      setBusy(false);
    }
  };

  const changeCategory = async (videoId: string, category: string) => {
    setMessage('');
    try {
      const next = (await window.lumi.call('analysisSetCategory', {
        projectId,
        updates: [{ videoId, category: category === '未分类' ? '' : category }],
      })) as StrategyResponse;
      setReport(next);
      setMessage('已更新视频种类并重新计算推荐账号。');
    } catch {
      setMessage('更新视频种类失败。');
    }
  };

  const exportOrganized = async () => {
    setBusy(true);
    setMessage('');
    try {
      const result = (await window.lumi.call('analysisExportOrganized', { projectId })) as { path: string };
      setMessage('整理报表已导出至：' + result.path);
    } catch {
      setMessage('导出整理报表失败，请确认数据分析目录可用。');
    } finally {
      setBusy(false);
    }
  };

  const copySummary = async () => {
    if (!report) return;
    const lines = [
      `【账号分发策略摘要】（主力 ${Math.round(report.settings.primaryRatio * 100)}% / 探索 ${Math.round((1 - report.settings.primaryRatio) * 100)}%，达标线 ${report.settings.highViewThreshold.toLocaleString('zh-CN')}）`,
      ...report.categories
        .filter((c) => c.category !== '未分类')
        .map((c) => {
          const shareText = c.suggestedContentShare > 0 ? `${Math.round(c.suggestedContentShare * 100)}% ` : '';
          const pri = c.primaryAccounts.map((a) => a.suffix).join('、') || '探索中';
          return `- ${shareText}${c.category}（优先：${pri}）｜${c.rationale}`;
        }),
    ];
    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      setMessage('已复制编导风格分配摘要到剪贴板。');
    } catch {
      setMessage('复制失败，请手动选中复制。');
    }
  };

  const runPlan = async (preset?: Record<string, number>) => {
    const counts: Record<string, number> = {};
    if (preset) {
      const nextStrings: Record<string, string> = { ...planCounts };
      for (const [k, v] of Object.entries(preset)) {
        counts[k] = v;
        nextStrings[k] = String(v);
      }
      setPlanCounts(nextStrings);
    } else {
      for (const [cat, raw] of Object.entries(planCounts)) {
        const n = Number.parseInt(raw.trim(), 10);
        if (Number.isFinite(n) && n > 0) counts[cat] = n;
      }
    }
    if (!Object.keys(counts).length) {
      setMessage('请先填写至少一个剧情种类的待发条数。');
      return;
    }
    setBusy(true);
    setMessage('');
    try {
      const res = (await window.lumi.call('analysisPlan', { projectId, counts })) as { plan: PublishAllocationPlan };
      setPlan(res.plan);
    } catch {
      setMessage('试算分配方案失败。');
    } finally {
      setBusy(false);
    }
  };

  const copyPlanText = async () => {
    if (!plan) return;
    const lines = [
      `【本批发布分配方案】共 ${plan.totalVideos} 条（主力高流量 ${plan.primaryVideos} 条 / 留量探索 ${plan.exploreVideos} 条）`,
      ...plan.byCategory.map(
        (c) =>
          `- ${c.category}（共 ${c.total} 条，主力 ${c.primaryCount} / 探索 ${c.exploreCount}）：` +
          c.distribution.map((d) => `${d.account}×${d.count}${d.bucket === 'explore' ? '[探索]' : ''}`).join('，'),
      ),
      '--- 各账号总计 ---',
      ...plan.byAccount.map(
        (a) =>
          `${a.account}：共 ${a.total} 条（${Object.entries(a.categories)
            .map(([k, v]) => `${k}×${v}`)
            .join('、')}）`,
      ),
    ];
    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      setMessage('已复制分配方案到剪贴板。');
    } catch {
      setMessage('复制失败。');
    }
  };

  const visibleMatrix = useMemo(() => {
    if (!report) return [];
    return report.matrix.filter((row) => !matrixCategory || row.category === matrixCategory);
  }, [report, matrixCategory]);

  const visibleRecords = useMemo(() => {
    if (!report) return [];
    const needle = recordSearch.trim().toLowerCase();
    return report.records.filter(
      (r) =>
        (!recordFilterCat || r.category === recordFilterCat) &&
        (!recordFilterAcc || r.account === recordFilterAcc) &&
        (!needle || r.title.toLowerCase().includes(needle) || r.account.toLowerCase().includes(needle)),
    );
  }, [report, recordFilterCat, recordFilterAcc, recordSearch]);

  if (!report) return <p className="muted">正在整理历史报表并计算账号分发策略…</p>;

  const thresholdLabel =
    report.settings.highViewThreshold === 10_000 ? '破万' : `≥${report.settings.highViewThreshold.toLocaleString('zh-CN')}`;

  return (
    <div className="strategy-stack">
      <section className="card feature-card" aria-label="报表整理总览">
        <header className="row-between">
          <div>
            <h3>跨表清洗汇总与账号分发策略</h3>
            <p className="muted">
              已合并去重 {report.importCount} 份作品报表 · 共 {report.summary.totalVideos} 条视频（已归类 {report.summary.classifiedVideos} 条，未分类{' '}
              {report.summary.unclassifiedVideos} 条） · 整体{thresholdLabel} {report.summary.hitCount}/{report.summary.totalVideos}（
              {pct(report.summary.hitRate)}） · 播放中位数 {num(report.summary.medianViews)}
            </p>
          </div>
          <div className="feature-actions">
            <button onClick={() => void load()} disabled={busy}>
              刷新整理
            </button>
            <button onClick={() => void copySummary()} disabled={!report.categories.length}>
              复制分配摘要
            </button>
            <button className="primary" onClick={() => void exportOrganized()} disabled={busy || !report.records.length}>
              导出整理报表 (.xlsx)
            </button>
          </div>
        </header>
        {report.strategyFile && (
          <p className="muted wrap">
            脚本直读策略文件（每次导入/修改自动同步）：<code>{report.strategyFile}</code> · 外部 AI 亦可直接调用 MCP 工具{' '}
            <code>lumi_publish_strategy</code>
          </p>
        )}
        {message && (
          <p className="feature-notice" role="status">
            {message}
          </p>
        )}
      </section>

      <section className="card feature-card" aria-label="分流规则配置">
        <header className="row-between">
          <div>
            <h3>分流规则设置（主力高流量 + 留量探索）</h3>
            <p className="muted">高流量剧情大部分发往对应强号，同时按比例留量分给其他活跃号测流量；已暂停账号自动跳过。</p>
          </div>
          <button className="primary" disabled={busy || !dirty} onClick={() => void saveSettings()}>
            保存分流策略
          </button>
        </header>
        <div className="feature-toolbar">
          <label>
            主力号分配比例（{Math.round(settings.primaryRatio * 100)}% 主力 / {Math.round((1 - settings.primaryRatio) * 100)}% 探索）
            <input
              type="range"
              min={30}
              max={95}
              step={5}
              value={Math.round(settings.primaryRatio * 100)}
              onChange={(event) => {
                setSettings({ ...settings, primaryRatio: Number(event.target.value) / 100 });
                setDirty(true);
              }}
            />
          </label>
          <label>
            每类最多主力号数
            <input
              type="number"
              min={1}
              max={6}
              value={settings.maxPrimaryAccounts}
              onChange={(event) => {
                setSettings({ ...settings, maxPrimaryAccounts: Math.max(1, Math.min(6, Number(event.target.value) || 1)) });
                setDirty(true);
              }}
            />
          </label>
          <label>
            高流量达标线（播放量）
            <input
              type="number"
              min={1000}
              max={1000000}
              step={1000}
              value={settings.highViewThreshold}
              onChange={(event) => {
                setSettings({ ...settings, highViewThreshold: Math.max(1000, Number(event.target.value) || 10000) });
                setDirty(true);
              }}
            />
          </label>
          <label>
            主力排序口径
            <select
              value={settings.sortBy}
              onChange={(event) => {
                setSettings({ ...settings, sortBy: event.target.value as StrategySortMode });
                setDirty(true);
              }}
            >
              {(Object.entries(SORT_LABELS) as [StrategySortMode, string][]).map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </select>
          </label>
        </div>
        <div className="strategy-accounts-bar">
          <span className="muted">参与分发账号（点击切换启用/暂停）：</span>
          <div className="strategy-chips">
            {allAccounts.map((acc) => {
              const isPaused = pausedSet.has(acc.name.toLowerCase());
              return (
                <button
                  key={acc.name}
                  type="button"
                  className={'strategy-chip ' + (isPaused ? 'paused' : 'active')}
                  onClick={() => togglePaused(acc.name)}
                >
                  {acc.name}
                  <small>{isPaused ? '暂停' : '活跃'}</small>
                </button>
              );
            })}
          </div>
        </div>
      </section>

      <section className="card feature-card" aria-label="各剧情优先账号与分配依据">
        <header>
          <h3>各剧情推荐发布账号与分配依据</h3>
          <p className="muted">按同一剧情在各账号下的实际播放表现自动归集，可直接对照用于日常排产与脚本发片。</p>
        </header>
        {!report.categories.length ? (
          <p className="feature-empty">尚未导入任何作品数据报表。请先在「指标分析」导入抖音或蚁小二导出的 .xlsx / .csv 作品数据表。</p>
        ) : (
          <div className="feature-table-scroll">
            <table className="feature-table">
              <thead>
                <tr>
                  <th>剧情种类</th>
                  <th>参考素材占比</th>
                  <th>{thresholdLabel}率</th>
                  <th>播放中位数</th>
                  <th>总完播</th>
                  <th>主力高流量账号（{Math.round(report.settings.primaryRatio * 100)}%）</th>
                  <th>留量探索账号（{Math.round((1 - report.settings.primaryRatio) * 100)}%）</th>
                  <th>分配依据</th>
                </tr>
              </thead>
              <tbody>
                {report.categories.map((cat) => (
                  <tr key={cat.category}>
                    <th>
                      {cat.category}
                      <small>{cat.count} 条 · 覆盖 {cat.accountCount} 号</small>
                    </th>
                    <td>{cat.suggestedContentShare > 0 ? Math.round(cat.suggestedContentShare * 100) + '%' : '—'}</td>
                    <td>
                      {cat.hitCount}/{cat.count}
                      <small>{pct(cat.hitRate)}</small>
                    </td>
                    <td>
                      {num(cat.medianViews)}
                      <small>均 {num(cat.avgViews)}</small>
                    </td>
                    <td>{pct(cat.avgCompletion)}</td>
                    <td>
                      <div className="strategy-tags">
                        {cat.primaryAccounts.length ? (
                          cat.primaryAccounts.map((acc) => (
                            <span key={acc.account} className="strategy-tag primary" title={`中位播 ${num(acc.medianViews)}，均播 ${num(acc.avgViews)}`}>
                              {acc.suffix} ({acc.hitCount}/{acc.count})
                            </span>
                          ))
                        ) : (
                          <span className="muted">待积累样本</span>
                        )}
                      </div>
                    </td>
                    <td>
                      <div className="strategy-tags">
                        {cat.exploreAccounts.slice(0, 4).map((acc) => (
                          <span key={acc.account} className="strategy-tag explore" title={acc.reason}>
                            {acc.suffix}
                          </span>
                        ))}
                        {cat.exploreAccounts.length > 4 && <span className="muted">+{cat.exploreAccounts.length - 4}</span>}
                      </div>
                    </td>
                    <td className="strategy-rationale">{cat.rationale}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="card feature-card" aria-label="发布配额试算器">
        <header className="row-between">
          <div>
            <h3>本批发布配额试算（含留量探索）</h3>
            <p className="muted">填入本次准备发布各剧情的条数，按当前主力/探索比例一键算出每个账号建议分几条。</p>
          </div>
          <div className="feature-actions">
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                const preset: Record<string, number> = {};
                const cats = report.categories.filter((c) => c.category !== '未分类').slice(0, 4);
                if (cats.length) {
                  for (const c of cats) preset[c.category] = Math.max(2, Math.round((c.suggestedContentShare || 0.25) * 20));
                } else {
                  preset['工具替换'] = 10;
                  preset['大型物体追'] = 10;
                }
                void runPlan(preset);
              }}
            >
              按 20 条推荐占比试算
            </button>
            <button className="primary" type="button" disabled={busy} onClick={() => void runPlan()}>
              生成分配方案
            </button>
          </div>
        </header>
        <div className="strategy-plan-inputs">
          {report.knownCategories.map((cat) => (
            <label key={cat}>
              {cat}
              <input
                type="number"
                min={0}
                max={200}
                placeholder="0"
                value={planCounts[cat] ?? ''}
                onChange={(event) => setPlanCounts({ ...planCounts, [cat]: event.target.value })}
              />
            </label>
          ))}
        </div>
        {plan && (
          <div className="strategy-plan-result">
            <div className="row-between">
              <p>
                <strong>
                  分配结果：共 {plan.totalVideos} 条（主力高流量 {plan.primaryVideos} 条 · 留量探索 {plan.exploreVideos} 条）
                </strong>
              </p>
              <button type="button" onClick={() => void copyPlanText()}>
                复制分配清单
              </button>
            </div>
            <div className="feature-table-scroll">
              <table className="feature-table">
                <thead>
                  <tr>
                    <th>剧情种类</th>
                    <th>总条数</th>
                    <th>主力 / 探索</th>
                    <th>建议分发到各账号</th>
                  </tr>
                </thead>
                <tbody>
                  {plan.byCategory.map((row) => (
                    <tr key={row.category}>
                      <th>{row.category}</th>
                      <td>{row.total}</td>
                      <td>
                        {row.primaryCount} / {row.exploreCount}
                      </td>
                      <td>
                        <div className="strategy-tags">
                          {row.distribution.map((d) => (
                            <span key={d.account + d.bucket} className={'strategy-tag ' + d.bucket}>
                              {d.account} × {d.count}
                              {d.bucket === 'explore' ? '（探索）' : ''}
                            </span>
                          ))}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </section>

      {report.matrix.length > 0 && (
        <section className="card feature-card" aria-label="剧情与账号流量矩阵">
          <header className="row-between">
            <div>
              <h3>剧情种类 × 发布账号 流量明细矩阵</h3>
              <p className="muted">对比每种剧情在不同账号上的实际条数、{thresholdLabel}率、播放中位数与完播率。</p>
            </div>
            <label>
              按剧情筛选
              <select value={matrixCategory} onChange={(event) => setMatrixCategory(event.target.value)}>
                <option value="">全部剧情</option>
                {report.categories.map((c) => (
                  <option key={c.category} value={c.category}>
                    {c.category}
                  </option>
                ))}
              </select>
            </label>
          </header>
          <div className="feature-table-scroll">
            <table className="feature-table analytics-table">
              <thead>
                <tr>
                  <th>剧情种类</th>
                  <th>发布账号</th>
                  <th>定位</th>
                  <th>视频数</th>
                  <th>{thresholdLabel}比</th>
                  <th>播放中位数</th>
                  <th>平均播放</th>
                  <th>最高播放</th>
                  <th>平均完播</th>
                </tr>
              </thead>
              <tbody>
                {visibleMatrix.map((row) => (
                  <tr key={row.category + '|' + row.account}>
                    <th>{row.category}</th>
                    <td>{row.account}</td>
                    <td>
                      <span className={'strategy-tag ' + row.role}>
                        {row.role === 'primary' ? '主力高流量' : row.role === 'paused' ? '已暂停' : '探索备选'}
                      </span>
                    </td>
                    <td>{row.count}</td>
                    <td>
                      {row.hitCount}/{row.count} ({pct(row.hitRate)})
                    </td>
                    <td>{num(row.medianViews)}</td>
                    <td>{num(row.avgViews)}</td>
                    <td>{num(row.peakViews)}</td>
                    <td>{pct(row.avgCompletion)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {report.records.length > 0 && (
        <section className="card feature-card" aria-label="清洗去重作品明细">
          <header>
            <h3>整理去重明细与手动校正归类（{visibleRecords.length} / {report.records.length} 条）</h3>
            <p className="muted">系统已自动按「原表列 → 工作台账本 → 关键词」归类；若某条归类不准，直接改下拉框即可即时重算策略。</p>
          </header>
          <div className="feature-toolbar">
            <label>
              剧情种类
              <select value={recordFilterCat} onChange={(event) => setRecordFilterCat(event.target.value)}>
                <option value="">全部种类</option>
                <option value="未分类">仅看未分类</option>
                {report.knownCategories.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </label>
            <label>
              发布账号
              <select value={recordFilterAcc} onChange={(event) => setRecordFilterAcc(event.target.value)}>
                <option value="">全部账号</option>
                {allAccounts.map((a) => (
                  <option key={a.name} value={a.name}>
                    {a.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              搜索标题
              <input value={recordSearch} maxLength={120} placeholder="输入标题或账号关键词" onChange={(event) => setRecordSearch(event.target.value)} />
            </label>
          </div>
          <div className="feature-table-scroll">
            <table className="feature-table">
              <thead>
                <tr>
                  <th>发布日期</th>
                  <th>账号</th>
                  <th>视频标题</th>
                  <th>最新播放</th>
                  <th>总完播</th>
                  <th>归类来源</th>
                  <th>剧情种类（可修正）</th>
                </tr>
              </thead>
              <tbody>
                {visibleRecords.slice(0, 200).map((row) => (
                  <tr key={row.videoId}>
                    <td>{row.postedDate ?? '—'}</td>
                    <td>{row.account}</td>
                    <th>
                      {row.title}
                      <small>{row.sourceName}</small>
                    </th>
                    <td>
                      {num(row.views)}
                      {row.peakViews !== null && row.peakViews !== row.views && <small>峰 {num(row.peakViews)}</small>}
                    </td>
                    <td>{pct(row.completion)}</td>
                    <td>
                      <span className="muted">{SOURCE_LABELS[row.categorySource] ?? row.categorySource}</span>
                    </td>
                    <td>
                      <select
                        aria-label={'修正剧情种类 ' + row.title}
                        value={row.category}
                        onChange={(event) => void changeCategory(row.videoId, event.target.value)}
                      >
                        <option value="未分类">未分类</option>
                        {report.knownCategories.map((cat) => (
                          <option key={cat} value={cat}>
                            {cat}
                          </option>
                        ))}
                      </select>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {visibleRecords.length > 200 && <p className="muted">页面仅展示前 200 条，完整明细请点击上方「导出整理报表 (.xlsx)」。</p>}
        </section>
      )}
    </div>
  );
}
