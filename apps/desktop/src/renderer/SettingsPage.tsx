import React, { useEffect, useState } from 'react';
import { Icon } from './ui.js';
import { VideoChannels } from './VideoSettings.js';
import { PublishAccounts } from './PublishAccounts.js';
import { SoftwareUpdate } from './SoftwareUpdate.js';

type ProviderId = 'deepseek' | 'qwen' | 'kimi' | 'glm' | 'claude' | 'gpt' | 'gemini' | 'custom';
type ProviderConfig = { baseUrl: string; model: string; priceInputPerMillion?: number; priceOutputPerMillion?: number };
export type AiSettingsView = {
  settings: { activeProvider: ProviderId | null; providers: Partial<Record<ProviderId, ProviderConfig>> };
  presets: { id: ProviderId; label: string; baseUrl: string; defaultModel: string; keyHint: string; consoleName: string }[];
  keys: { provider: ProviderId; stored: boolean; masked: string | null }[];
};

const LOGO: Record<ProviderId, { text: string; color: string }> = {
  deepseek: { text: 'DS', color: '#4D6BFE' },
  qwen: { text: '千', color: '#615CED' },
  kimi: { text: 'K', color: '#16191E' },
  glm: { text: '智', color: '#3B5BDB' },
  claude: { text: 'C', color: '#C96442' },
  gpt: { text: 'G', color: '#10A37F' },
  gemini: { text: 'Ge', color: '#1A73E8' },
  custom: { text: '+', color: '#52525B' },
};

type SettingsSection = 'models' | 'appearance' | 'storage' | 'external' | 'about';
const SECTIONS: { id: SettingsSection; label: string; icon: Parameters<typeof Icon>[0]['name'] }[] = [
  { id: 'models', label: '模型与 Key', icon: 'link' },
  { id: 'appearance', label: '外观', icon: 'image' },
  { id: 'storage', label: '存放与资料', icon: 'folder' },
  { id: 'external', label: '外部 AI 接入', icon: 'chat' },
  { id: 'about', label: '关于', icon: 'info' },
];

const ERROR_TEXT: Record<string, string> = {
  AI_KEY_MISSING: '还没有保存 Key。',
  AI_KEY_INVALID: 'Key 无效或已过期。',
  AI_PERMISSION_DENIED: '这个 Key 没有权限。',
  AI_MODEL_OR_ENDPOINT_NOT_FOUND: '接口地址不对，或该厂商不提供模型列表。',
  AI_NETWORK_UNREACHABLE: '连不上这个地址，请检查网络或地址。',
  AI_RATE_LIMITED: '被厂商限流，请稍后再试。',
  AI_PROVIDER_UNAVAILABLE: '厂商服务暂时不可用。',
  AI_PROVIDER_NOT_CONFIGURED: '请先保存接口地址和模型。',
  SECURE_STORAGE_UNAVAILABLE: '本机加密存储不可用，无法保存 Key。',
  AI_KEY_FORMAT_INVALID: 'Key 里不能有空格或换行。',
};
const explain = (code: string) => ERROR_TEXT[code] ?? code;

function ProviderEditor({
  view,
  provider,
  onSaved,
}: {
  view: AiSettingsView;
  provider: ProviderId;
  onSaved: (next: AiSettingsView) => void;
}) {
  const preset = view.presets.find((item) => item.id === provider)!;
  const saved = view.settings.providers[provider];
  const key = view.keys.find((item) => item.provider === provider);
  const [baseUrl, setBaseUrl] = useState(saved?.baseUrl ?? (provider === 'custom' ? '' : preset.baseUrl));
  const [model, setModel] = useState(saved?.model ?? preset.defaultModel);
  const [priceIn, setPriceIn] = useState(saved?.priceInputPerMillion?.toString() ?? '');
  const [priceOut, setPriceOut] = useState(saved?.priceOutputPerMillion?.toString() ?? '');
  const [keyText, setKeyText] = useState('');
  const [models, setModels] = useState<string[]>([]);
  const [message, setMessage] = useState<{ tone: 'ok' | 'error' | 'info'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const active = view.settings.activeProvider === provider;

  const config = (): ProviderConfig => {
    const next: ProviderConfig = { baseUrl: baseUrl.trim(), model: model.trim() };
    if (priceIn.trim()) next.priceInputPerMillion = Number(priceIn);
    if (priceOut.trim()) next.priceOutputPerMillion = Number(priceOut);
    return next;
  };
  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setMessage(null);
    try {
      await action();
    } catch (error) {
      setMessage({
        tone: 'error',
        text: explain(
          error instanceof Error ? error.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : String(error),
        ),
      });
    } finally {
      setBusy(false);
    }
  };
  const saveConfig = (activate: boolean) =>
    run(async () => {
      const providers = { ...view.settings.providers, [provider]: config() };
      const activeProvider = activate ? provider : view.settings.activeProvider;
      const result = await window.lumi.call('saveAiSettings', { activeProvider, providers });
      const next = await window.lumi.call('aiSettings');
      onSaved(next);
      setMessage({
        tone: 'ok',
        text:
          (activate ? '已设为当前对话模型。' : '已保存。') +
          (result.keysCleared?.length ? '接口地址改了，原来的 Key 已删除，请重新填写。' : ''),
      });
    });
  const saveKey = (value: string) =>
    run(async () => {
      await window.lumi.call('setAiKey', { provider, key: value });
      setKeyText('');
      onSaved(await window.lumi.call('aiSettings'));
      setMessage({ tone: 'ok', text: value ? 'Key 已加密保存在本机。' : 'Key 已删除。' });
    });
  const test = () =>
    run(async () => {
      if (!saved || saved.baseUrl !== config().baseUrl || saved.model !== config().model) {
        await window.lumi.call('saveAiSettings', {
          activeProvider: view.settings.activeProvider,
          providers: { ...view.settings.providers, [provider]: config() },
        });
        onSaved(await window.lumi.call('aiSettings'));
      }
      const result = await window.lumi.call('aiTest', { provider });
      if (result.ok) {
        setModels(result.models);
        setMessage({
          tone: 'ok',
          text:
            '连接正常，读到 ' +
            result.models.length +
            ' 个模型' +
            (result.modelListed ? '，包含当前模型。' : '。当前模型名不在列表里，请从下拉中选择。'),
        });
      } else setMessage({ tone: 'error', text: '连接失败：' + explain(result.code) });
    });

  return (
    <div className="provider-editor">
      <div className="field-grid">
        <label>
          <span>API Key</span>
          <div className="inline-field">
            <input
              type="password"
              aria-label={preset.label + ' API Key'}
              autoComplete="off"
              placeholder={key?.stored ? '已保存 ' + key.masked + '，输入新 Key 可替换' : preset.keyHint || '粘贴 Key'}
              value={keyText}
              onChange={(event) => setKeyText(event.target.value)}
            />
            <button disabled={busy || !keyText.trim()} onClick={() => void saveKey(keyText.trim())}>
              保存 Key
            </button>
            {key?.stored && (
              <button className="ghost" disabled={busy} onClick={() => void saveKey('')}>
                删除
              </button>
            )}
          </div>
        </label>
        <label>
          <span>接口地址</span>
          <input
            aria-label={preset.label + ' 接口地址'}
            value={baseUrl}
            onChange={(event) => setBaseUrl(event.target.value)}
            placeholder="https://…/v1"
          />
        </label>
        <label>
          <span>模型</span>
          <input
            aria-label={preset.label + ' 模型'}
            list={'models-' + provider}
            value={model}
            onChange={(event) => setModel(event.target.value)}
          />
          <datalist id={'models-' + provider}>
            {models.map((id) => (
              <option key={id} value={id} />
            ))}
          </datalist>
        </label>
        <label className="price">
          <span>价格（元 / 百万 token，选填，用于计费估算）</span>
          <div className="inline-field">
            <input
              aria-label={preset.label + ' 输入价格'}
              inputMode="decimal"
              placeholder="输入"
              value={priceIn}
              onChange={(event) => setPriceIn(event.target.value)}
            />
            <input
              aria-label={preset.label + ' 输出价格'}
              inputMode="decimal"
              placeholder="输出"
              value={priceOut}
              onChange={(event) => setPriceOut(event.target.value)}
            />
          </div>
        </label>
      </div>
      {message && (
        <p className={'inline-message ' + message.tone} role="status">
          {message.text}
        </p>
      )}
      <div className="editor-actions">
        <button disabled={busy || !baseUrl.trim() || !model.trim()} onClick={() => void test()}>
          <Icon name="refresh" size={14} />
          测试连接
        </button>
        <button disabled={busy || !baseUrl.trim() || !model.trim()} onClick={() => void saveConfig(false)}>
          保存
        </button>
        <button className="primary" disabled={busy || active || !baseUrl.trim() || !model.trim()} onClick={() => void saveConfig(true)}>
          {active ? '正在使用' : '设为当前对话模型'}
        </button>
      </div>
      {preset.consoleName && <p className="help-text">Key 在「{preset.consoleName}」申请。测试连接只读取模型列表，不产生费用。</p>}
    </div>
  );
}

function ModelsSection({ view, setView }: { view: AiSettingsView | null; setView: (next: AiSettingsView) => void }) {
  const [open, setOpen] = useState<ProviderId | null>(null);
  if (!view) return <p className="muted">正在读取…</p>;
  const active = view.settings.activeProvider;
  const useOffline = async () => {
    await window.lumi.call('saveAiSettings', { activeProvider: null, providers: view.settings.providers });
    setView(await window.lumi.call('aiSettings'));
  };
  return (
    <>
      <h2>模型与 Key</h2>
      <p className="lead">Key 只加密保存在本机，不会发给 AI，也不会出现在日志里。两类 Key 分开：AI 对话、视频生成。</p>

      <div className="sgroup">
        <h5>
          AI 对话<span>内置对话使用，任选一个</span>
        </h5>
        <div className="prov">
          {view.presets.map((preset) => {
            const key = view.keys.find((item) => item.provider === preset.id);
            const configured = Boolean(view.settings.providers[preset.id]);
            const isOpen = open === preset.id;
            return (
              <div key={preset.id} className={'pv-wrap ' + (isOpen ? 'open' : '')}>
                <button className="pv" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : preset.id)}>
                  <span className="plogo" style={{ background: LOGO[preset.id].color }}>
                    {LOGO[preset.id].text}
                  </span>
                  <span className="pv-text">
                    <span className="nm">{preset.label}</span>
                    <span className="ds">{view.settings.providers[preset.id]?.model ?? (preset.defaultModel || '自填地址和模型')}</span>
                  </span>
                  {key?.masked && <span className="key">{key.masked}</span>}
                  {active === preset.id ? (
                    <span className="status run">正在使用</span>
                  ) : key?.stored && configured ? (
                    <span className="status ok">已保存</span>
                  ) : (
                    <span className="status">未配置</span>
                  )}
                  <Icon name={isOpen ? 'down' : 'chevron'} size={14} />
                </button>
                {isOpen && <ProviderEditor view={view} provider={preset.id} onSaved={setView} />}
              </div>
            );
          })}
          <div className={'pv-wrap offline ' + (active === null ? 'chosen' : '')}>
            <div className="pv static">
              <span className="plogo" style={{ background: '#8A8A93' }}>
                演
              </span>
              <span className="pv-text">
                <span className="nm">离线演示模型</span>
                <span className="ds">不联网、不需要 Key，只会固定示例回复</span>
              </span>
              {active === null ? (
                <span className="status run">正在使用</span>
              ) : (
                <button onClick={() => void useOffline()}>改用演示模型</button>
              )}
            </div>
          </div>
        </div>
      </div>

      <VideoChannels />
    </>
  );
}

type ExternalAccess = { node: string; script: string; connectionFile: string | null; running: boolean };

function ExternalSection() {
  const [access, setAccess] = useState<ExternalAccess | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [feedback, setFeedback] = useState('');
  useEffect(() => {
    let cancelled = false;
    void window.lumi
      .call('externalAccess')
      .then((next: ExternalAccess) => {
        if (!cancelled) setAccess(next);
      })
      .catch(() => {
        if (!cancelled) setLoadError(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const connectionFile = access?.connectionFile;
  const commands =
    access?.running && connectionFile
      ? [
          { client: 'Codex', command: `codex mcp add lumi -- "${access.node}" "${access.script}" --connection "${connectionFile}"` },
          { client: 'Claude Code', command: `claude mcp add lumi -- "${access.node}" "${access.script}" --connection "${connectionFile}"` },
          {
            client: 'Gemini CLI',
            command: JSON.stringify({ lumi: { command: access.node, args: [access.script, '--connection', connectionFile] } }, null, 2),
          },
        ]
      : [];

  const copy = async (client: string, command: string) => {
    try {
      await navigator.clipboard.writeText(command);
      setFeedback(client + ' 接入配置已复制。');
    } catch {
      setFeedback('无法写入剪贴板。你可以选中配置并手动复制。');
    }
  };

  return (
    <>
      <h2>外部 AI 接入</h2>
      <p className="lead">工作台需保持打开。在外部 AI 的对话里回复确认费用，它会把你的原话交给工作台核对。</p>
      <p className="lead">只给信任的客户端接入。可在「模型与 Key」设置每日生成上限。</p>
      {commands.length ? (
        <div className="prov settings-card">
          {commands.map(({ client, command }) => (
            <div className="setting-row external-command" key={client}>
              <div>
                <strong>{client}</strong>
                {client === 'Codex' && <p>在本机 PowerShell 运行下面的命令，再重启 Codex 桌面端并打开本地对话。</p>}
                {client === 'Gemini CLI' && (
                  <p>
                    将下面的配置加到 <code>~/.gemini/settings.json</code> 的 <code>mcpServers</code> 中。
                  </p>
                )}
                <pre>{command}</pre>
              </div>
              <button aria-label={'复制 ' + client + ' 配置'} onClick={() => void copy(client, command)}>
                复制
              </button>
            </div>
          ))}
        </div>
      ) : (
        <p role="status">{loadError || access ? '接入配置暂不可用，请重启工作台后再试。' : '正在读取接入配置…'}</p>
      )}
      {feedback && <p role="status">{feedback}</p>}
    </>
  );
}

function BackgroundSettings() {
  const [enabled, setEnabled] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  useEffect(() => {
    let active = true;
    void window.lumi
      .call('backgroundSettings')
      .then((settings) => {
        if (active) setEnabled(settings.openAtLogin);
      })
      .catch(() => {
        if (active) setMessage('无法读取开机启动设置。');
      });
    return () => {
      active = false;
    };
  }, []);
  const save = async (openAtLogin: boolean) => {
    setBusy(true);
    setMessage('');
    try {
      const saved = await window.lumi.call('saveBackgroundSettings', { openAtLogin });
      setEnabled(saved.openAtLogin);
      setMessage(saved.openAtLogin === openAtLogin ? '开机启动设置已保存。' : 'Windows 未能保存开机启动设置。');
    } catch {
      setMessage('无法更改开机启动设置。');
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="sgroup">
      <h5>
        启动与退出<span>关闭主窗口会退出工作台，下次打开继续跟进未完成任务</span>
      </h5>
      <div className="prov settings-card">
        <label className="setting-row">
          <span>登录 Windows 时启动</span>
          <input
            type="checkbox"
            disabled={enabled === null || busy}
            checked={enabled === true}
            onChange={(event) => void save(event.target.checked)}
          />
        </label>
      </div>
      {message && <p role="status">{message}</p>}
    </div>
  );
}

export function SettingsPage(props: {
  theme: string;
  onTheme: (value: string) => void;
  glass: boolean;
  onGlass: (value: boolean) => void;
  highContrast: boolean;
  onHighContrast: (value: boolean) => void;
  fontScale: string;
  onFontScale: (value: string) => void;
  paths: { source: string; cache: string; profile: string } | null;
  aiView: AiSettingsView | null;
  onAiView: (next: AiSettingsView) => void;
  onBack: () => void;
}) {
  const [section, setSection] = useState<SettingsSection>('models');
  useEffect(() => {
    document.querySelector('.settings-body')?.scrollTo(0, 0);
  }, [section]);
  return (
    <div className="settings-layout">
      <nav className="settings-nav" aria-label="设置分类">
        <button className="text-button back-link" onClick={props.onBack}>
          ← 返回工作区
        </button>
        {SECTIONS.map((item) => (
          <button
            key={item.id}
            className={'nav ' + (section === item.id ? 'on' : '')}
            aria-current={section === item.id ? 'page' : undefined}
            onClick={() => setSection(item.id)}
          >
            <Icon name={item.icon} size={16} />
            {item.label}
          </button>
        ))}
      </nav>
      <div className="settings-body">
        {section === 'models' && <ModelsSection view={props.aiView} setView={props.onAiView} />}
        {section === 'appearance' && (
          <>
            <h2>外观</h2>
            <p className="lead">外观只是你的偏好，不会修改剧情、报价或批准。</p>
            <div className="prov settings-card">
              <div className="setting-row">
                <div>
                  <strong>显示模式</strong>
                  <p>跟随系统，或固定浅色 / 深色。</p>
                </div>
                <select aria-label="显示模式" value={props.theme} onChange={(event) => props.onTheme(event.target.value)}>
                  <option value="system">跟随系统</option>
                  <option value="light">浅色</option>
                  <option value="dark">深色</option>
                </select>
              </div>
              <div className="setting-row">
                <div>
                  <strong>减少透明度</strong>
                  <p>使用实色背景，优先保证内容清晰。</p>
                </div>
                <input
                  aria-label="减少透明度"
                  type="checkbox"
                  checked={!props.glass}
                  onChange={(event) => props.onGlass(!event.target.checked)}
                />
              </div>
              <div className="setting-row">
                <div>
                  <strong>增强边界对比</strong>
                  <p>加深控件边线和焦点提示。</p>
                </div>
                <input
                  aria-label="增强边界对比"
                  type="checkbox"
                  checked={props.highContrast}
                  onChange={(event) => props.onHighContrast(event.target.checked)}
                />
              </div>
              <div className="setting-row">
                <div>
                  <strong>文字大小</strong>
                  <p>所有页面共用。</p>
                </div>
                <select aria-label="文字大小" value={props.fontScale} onChange={(event) => props.onFontScale(event.target.value)}>
                  <option value="0.92">小</option>
                  <option value="1">标准</option>
                  <option value="1.1">大</option>
                  <option value="1.2">特大</option>
                </select>
              </div>
            </div>
          </>
        )}
        {section === 'storage' && (
          <>
            <h2>存放与资料</h2>
            <p className="lead">
              成片会按“制作日期-模型 / 剧情类别 / 原片、废片”自动建目录存放（规则见项目文档《工作流与目录规则》）。视频总目录在“模型与
              Key”页最下方修改。
            </p>
            <div className="prov settings-card">
              {[
                ['视频总目录（默认）', '桌面\\噜咪-视频'],
                ['数据分析目录（规划）', '桌面\\数据分析-噜咪'],
                ['当前会话与本地账本', props.paths?.profile],
                ['开发缓存', props.paths?.cache],
              ].map(([label, value]) => (
                <div className="setting-row path-setting" key={label}>
                  <strong>{label}</strong>
                  <code>{value ?? '读取中…'}</code>
                </div>
              ))}
            </div>
            <PublishAccounts />
          </>
        )}
        {section === 'external' && <ExternalSection />}
        {section === 'about' && (
          <>
            <h2>关于</h2>
            <SoftwareUpdate settings />
            <BackgroundSettings />
          </>
        )}
      </div>
    </div>
  );
}
