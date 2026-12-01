import React, { useEffect, useState } from 'react';
import { VIDEO_CONCURRENCY } from '../../../../packages/contracts/src/video-settings.js';
import { Icon } from './ui.js';

type Channel = 'seedance' | 'wan';
type Resolution = '480p' | '720p' | '1080p';
type CatalogModel = {
  id: string;
  channel: Channel;
  label: string;
  upstreamModel: string;
  upstreamUnverified?: true;
  resolutions: Resolution[];
};
type View = {
  settings: {
    seedance?: { baseUrl?: string; upstream?: Record<string, string> };
    wan?: { workspaceId?: string; region?: 'cn-beijing'; baseUrl?: string; upstream?: Record<string, string> };
    prices?: Record<string, Partial<Record<Resolution, number | null>>>;
    concurrency?: { seedance?: number; wan?: number };
    videoRoot?: string;
    pollIntervalMs?: number;
    dailyLimitFen?: number;
  };
  catalog: CatalogModel[];
  models: { modelId: string; prices: Partial<Record<Resolution, number | null>> }[];
  priceCheckedAt: string;
  keys: { channel: Channel; stored: boolean; masked: string | null }[];
};

const CHANNELS: { id: Channel; name: string; logo: string; color: string; unit: string; console: string }[] = [
  {
    id: 'seedance',
    name: '火山方舟 · Seedance',
    logo: '火',
    color: '#2F6BFF',
    unit: '元/百万 token',
    console: '火山方舟控制台 → API Key 管理',
  },
  {
    id: 'wan',
    name: '阿里云百炼 · 万相 Wan',
    logo: '阿',
    color: '#FF6A00',
    unit: '元/秒',
    console: '阿里云百炼控制台（北京地域）→ API Key',
  },
];

const clean = (error: unknown) =>
  (error instanceof Error ? error.message : String(error)).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');

export function VideoChannels() {
  const [view, setView] = useState<View | null>(null);
  const [open, setOpen] = useState<Channel | null>(null);
  const [keyText, setKeyText] = useState('');
  const [workspaceId, setWorkspaceId] = useState('');
  const [prices, setPrices] = useState<Record<string, Partial<Record<Resolution, string>>>>({});
  const [upstream, setUpstream] = useState<Record<string, string>>({});
  const [concurrency, setConcurrency] = useState('');
  const [videoRoot, setVideoRoot] = useState('');
  const [dailyLimit, setDailyLimit] = useState('');
  const [message, setMessage] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const load = async () => {
    const next = (await window.lumi.call('videoSettings')) as View;
    setView(next);
    setWorkspaceId(next.settings.wan?.workspaceId ?? '');
    setVideoRoot(next.settings.videoRoot ?? '');
    setDailyLimit(next.settings.dailyLimitFen === undefined ? '' : (next.settings.dailyLimitFen / 100).toFixed(2));
    const p: Record<string, Partial<Record<Resolution, string>>> = {};
    const pricesByModel = new Map(next.models.map((model) => [model.modelId, model.prices]));
    for (const model of next.catalog) {
      p[model.id] = {};
      for (const res of model.resolutions) {
        const value = pricesByModel.get(model.id)?.[res];
        p[model.id]![res] = value === null || value === undefined ? '' : String(value);
      }
    }
    setPrices(p);
    setUpstream({ ...(next.settings.seedance?.upstream ?? {}), ...(next.settings.wan?.upstream ?? {}) });
  };
  useEffect(() => {
    void load().catch((e) => setMessage({ tone: 'error', text: clean(e) }));
  }, []);

  const run = async (action: () => Promise<string>) => {
    setBusy(true);
    setMessage(null);
    try {
      setMessage({ tone: 'ok', text: await action() });
    } catch (e) {
      setMessage({ tone: 'error', text: clean(e) });
    } finally {
      setBusy(false);
    }
  };
  const saveChannel = (channel: Channel) =>
    run(async () => {
      if (!view) return '';
      const concurrencyText = concurrency.trim();
      const concurrencyValue = concurrencyText ? Number(concurrencyText) : undefined;
      if (
        concurrencyValue !== undefined &&
        (!/^\d+$/.test(concurrencyText) ||
          concurrencyValue < VIDEO_CONCURRENCY.min ||
          concurrencyValue > VIDEO_CONCURRENCY.max)
      ) {
        throw new Error(`同时生成上限须填写 ${VIDEO_CONCURRENCY.min} 到 ${VIDEO_CONCURRENCY.max} 之间的整数。`);
      }
      const s = view.settings;
      const pricesOut: Record<string, Partial<Record<Resolution, number | null>>> = { ...(s.prices ?? {}) };
      const upstreamOut: Record<string, string> = {};
      for (const model of view.catalog.filter((m) => m.channel === channel)) {
        pricesOut[model.id] = {};
        for (const res of model.resolutions) {
          const text = prices[model.id]?.[res]?.trim() ?? '';
          if (text && !(Number(text) >= 0)) throw new Error(model.label + ' ' + res + ' 的价格不是数字');
          pricesOut[model.id]![res] = text ? Number(text) : null;
        }
        const id = upstream[model.id]?.trim();
        if (id && id !== model.upstreamModel) upstreamOut[model.id] = id;
      }
      const next = {
        ...s,
        prices: pricesOut,
        ...(channel === 'seedance'
          ? { seedance: { ...(s.seedance ?? {}), upstream: upstreamOut } }
          : { wan: { ...(s.wan ?? {}), ...(workspaceId.trim() ? { workspaceId: workspaceId.trim() } : {}), upstream: upstreamOut } }),
        ...(concurrencyValue === undefined ? {} : { concurrency: { ...(s.concurrency ?? {}), [channel]: concurrencyValue } }),
      };
      await window.lumi.call('saveVideoSettings', next);
      await load();
      return '已保存。';
    });
  const saveKey = (channel: Channel, key: string) =>
    run(async () => {
      const keys = (await window.lumi.call('setVideoKey', { channel, key })) as View['keys'];
      setView((current) => (current ? { ...current, keys } : current));
      setKeyText('');
      return key ? 'Key 已加密保存在本机。' : 'Key 已删除。';
    });
  const saveRoot = () =>
    run(async () => {
      if (!view) return '';
      const { videoRoot: _old, ...rest } = view.settings;
      await window.lumi.call('saveVideoSettings', videoRoot.trim() ? { ...rest, videoRoot: videoRoot.trim() } : rest);
      await load();
      return videoRoot.trim() ? '视频总目录已改为 ' + videoRoot.trim() : '已恢复默认：桌面\\噜咪-视频';
    });

  const saveDailyLimit = () =>
    run(async () => {
      if (!view) return '';
      const text = dailyLimit.trim();
      const fen = Math.round(Number(text) * 100);
      if (text && (!/^(?:\d+(?:\.\d*)?|\.\d+)$/.test(text) || fen > 100_000_000)) {
        throw new Error('请输入 0 至 1,000,000 元之间的数字。');
      }
      await window.lumi.call('saveVideoSettings', { ...view.settings, dailyLimitFen: text ? fen : undefined });
      await load();
      return text ? '每日生成上限已保存。' : '已取消每日生成上限。';
    });

  if (!view) return <p className="muted">正在读取…</p>;
  return (
    <div className="sgroup">
      <h5>
        视频生成<span>按厂商填一个 Key，即可任选该厂商的模型版本 · 价目表核对于 {view.priceCheckedAt}</span>
      </h5>
      <div className="prov">
        {CHANNELS.map((channel) => {
          const key = view.keys.find((k) => k.channel === channel.id);
          const ready = key?.stored && (channel.id === 'seedance' || view.settings.wan?.workspaceId || view.settings.wan?.baseUrl);
          const isOpen = open === channel.id;
          const models = view.catalog.filter((m) => m.channel === channel.id);
          return (
            <div key={channel.id} className={'pv-wrap ' + (isOpen ? 'open' : '')}>
              <button
                className="pv"
                aria-expanded={isOpen}
                onClick={() => {
                  setOpen(isOpen ? null : channel.id);
                  setMessage(null);
                  setKeyText('');
                  setConcurrency('');
                }}
              >
                <span className="plogo" style={{ background: channel.color }}>
                  {channel.logo}
                </span>
                <span className="pv-text">
                  <span className="nm">{channel.name}</span>
                  <span className="ds">{models.map((m) => m.label).join(' · ')}</span>
                </span>
                {key?.masked && <span className="key">{key.masked}</span>}
                {ready ? (
                  <span className="status ok">可以生成</span>
                ) : key?.stored ? (
                  <span className="status warn">缺业务空间 ID</span>
                ) : (
                  <span className="status">未配置</span>
                )}
                <Icon name={isOpen ? 'down' : 'chevron'} size={14} />
              </button>
              {isOpen && (
                <div className="provider-editor">
                  <div className="field-grid">
                    <label>
                      <span>API Key</span>
                      <div className="inline-field">
                        <input
                          type="password"
                          autoComplete="off"
                          aria-label={channel.name + ' API Key'}
                          value={keyText}
                          onChange={(e) => setKeyText(e.target.value)}
                          placeholder={key?.stored ? '已保存 ' + key.masked + '，输入新 Key 可替换' : '粘贴 Key'}
                        />
                        <button disabled={busy || !keyText.trim()} onClick={() => void saveKey(channel.id, keyText.trim())}>
                          保存 Key
                        </button>
                        {key?.stored && (
                          <button className="ghost" disabled={busy} onClick={() => void saveKey(channel.id, '')}>
                            删除
                          </button>
                        )}
                      </div>
                    </label>
                    {channel.id === 'wan' && (
                      <label>
                        <span>业务空间 ID（Workspace ID，北京地域）</span>
                        <input
                          aria-label="百炼业务空间 ID"
                          value={workspaceId}
                          onChange={(e) => setWorkspaceId(e.target.value)}
                          placeholder="在百炼控制台「业务空间」里复制"
                        />
                      </label>
                    )}
                    <label>
                      <span>
                        同时生成上限（{VIDEO_CONCURRENCY.min}–{VIDEO_CONCURRENCY.max}，默认 {VIDEO_CONCURRENCY.default}）
                      </span>
                      <input
                        aria-label={channel.name + ' 并发上限'}
                        inputMode="numeric"
                        value={concurrency}
                        onChange={(e) => setConcurrency(e.target.value)}
                        placeholder={String(view.settings.concurrency?.[channel.id] ?? VIDEO_CONCURRENCY.default)}
                      />
                    </label>
                  </div>
                  <table className="price-table">
                    <thead>
                      <tr>
                        <th>模型</th>
                        {(['480p', '720p', '1080p'] as const).map((r) => (
                          <th key={r}>
                            {r.toUpperCase()}（{channel.unit}）
                          </th>
                        ))}
                        <th>平台模型 ID</th>
                      </tr>
                    </thead>
                    <tbody>
                      {models.map((model) => (
                        <tr key={model.id}>
                          <td>{model.label}</td>
                          {(['480p', '720p', '1080p'] as const).map((res) => (
                            <td key={res}>
                              {model.resolutions.includes(res) ? (
                                <input
                                  aria-label={model.label + ' ' + res + ' 单价'}
                                  inputMode="decimal"
                                  value={prices[model.id]?.[res] ?? ''}
                                  placeholder="未公布，需填写"
                                  onChange={(e) =>
                                    setPrices((prev) => ({ ...prev, [model.id]: { ...prev[model.id], [res]: e.target.value } }))
                                  }
                                />
                              ) : (
                                <span className="muted">—</span>
                              )}
                            </td>
                          ))}
                          <td>
                            <input
                              aria-label={model.label + ' 平台模型 ID'}
                              value={upstream[model.id] ?? model.upstreamModel}
                              onChange={(e) => setUpstream((prev) => ({ ...prev, [model.id]: e.target.value }))}
                            />
                            {model.upstreamUnverified && <small className="warn-text">官方页未确认，请核对</small>}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {message && (
                    <p className={'inline-message ' + message.tone} role="status">
                      {message.text}
                    </p>
                  )}
                  <div className="editor-actions">
                    <button className="primary" disabled={busy} onClick={() => void saveChannel(channel.id)}>
                      保存设置
                    </button>
                  </div>
                  <p className="help-text">
                    Key 在「{channel.console}」申请。
                    {channel.id === 'seedance'
                      ? '价格留空的分辨率不能报价。Seedance 按官方公式估算 token，实际以平台返回用量为准。'
                      : 'Wan 3.0 使用百炼北京地域公开原价。720P 和 1080P 留空时沿用默认价。'}
                  </p>
                </div>
              )}
            </div>
          );
        })}
      </div>
      <h5 style={{ marginTop: 20 }}>
        视频总目录<span>成片按“制作日期-模型 / 剧情类别 / 原片、废片”自动建目录</span>
      </h5>
      <div className="prov">
        <div className="provider-editor" style={{ padding: 16 }}>
          <div className="inline-field">
            <input
              aria-label="视频总目录"
              value={videoRoot}
              onChange={(e) => setVideoRoot(e.target.value)}
              placeholder="留空 = 桌面\噜咪-视频"
            />
            <button disabled={busy} onClick={() => void saveRoot()}>
              保存
            </button>
          </div>
        </div>
      </div>
      <h5 style={{ marginTop: 20 }}>
        每日生成上限<span>合计内置对话和外部 AI 当天确认的金额</span>
      </h5>
      <div className="prov">
        <div className="provider-editor" style={{ padding: 16 }}>
          <div className="inline-field">
            <input
              aria-label="每日生成上限（元，留空不限）"
              inputMode="decimal"
              value={dailyLimit}
              onChange={(event) => setDailyLimit(event.target.value)}
              placeholder="元，留空不限"
            />
            <button disabled={busy} onClick={() => void saveDailyLimit()}>
              保存上限
            </button>
          </div>
          {!open && message && (
            <p className={'inline-message ' + message.tone} role="status">
              {message.text}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
