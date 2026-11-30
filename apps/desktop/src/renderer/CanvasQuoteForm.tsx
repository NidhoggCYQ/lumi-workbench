import React, { useEffect, useState } from 'react';

const STORIES = [
  ['tool-replace', '工具替换'],
  ['door-reveal', '开门出现东西'],
  ['milk-tea-prank', '奶茶整蛊'],
  ['mischief', '咕嘎捣乱'],
  ['giant-chase', '大型物体追逐'],
];
const ROLES = [
  ['guga', '咕嘎'],
  ['muscle-dog', '筋肉狗'],
] as const;
type Model = {
  modelId: string;
  label: string;
  resolutions: string[];
  durationSeconds: [number, number];
  prices: Record<string, number | null>;
};
export type CanvasQuoteDraft = { canvasNodeId: string; title: string; prompt: string; ratio?: string; duration?: string | number };

export function CanvasQuoteForm({
  draft,
  projectId,
  chatId,
  onClose,
  onQuote,
}: {
  draft: CanvasQuoteDraft;
  projectId: string;
  chatId: string;
  onClose: () => void;
  onQuote: () => void;
}) {
  const [models, setModels] = useState<Model[]>([]);
  const [modelId, setModelId] = useState('wan-3.0');
  const [resolution, setResolution] = useState('480p');
  const [storyId, setStoryId] = useState('tool-replace');
  const [ratio, setRatio] = useState(['9:16', '16:9', '1:1'].includes(draft.ratio ?? '') ? draft.ratio! : '9:16');
  const [seconds, setSeconds] = useState(String(Number.parseInt(String(draft.duration ?? ''), 10) || 5));
  const [roles, setRoles] = useState<string[]>([]);
  const [title, setTitle] = useState(draft.title.slice(0, 40) || '画布片段');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let active = true;
    void window.lumi
      .call('videoSettings')
      .then((value: { models: Model[] }) => {
        if (active) setModels(value.models);
      })
      .catch(() => {
        if (active) setError('无法读取视频模型。');
      });
    return () => {
      active = false;
    };
  }, []);
  const model = models.find((entry) => entry.modelId === modelId);
  const resolutions = model?.resolutions.filter((item) => model.prices?.[item] != null) ?? [];
  const chosenResolution = resolutions.includes(resolution) ? resolution : resolutions[0];

  const submit = async () => {
    setBusy(true);
    setError('');
    try {
      await window.lumi.call('videoCanvasQuote', {
        projectId,
        chatId,
        canvasNodeId: draft.canvasNodeId,
        modelId,
        resolution: chosenResolution,
        items: [{ title: title.trim(), storyId, prompt: draft.prompt, aspectRatio: ratio, durationSeconds: Number(seconds), roles }],
      });
      onQuote();
    } catch (cause) {
      const message = String(cause);
      setError(
        message.includes('VIDEO_TOO_MANY_REFERENCES')
          ? '此模型支持的参考图较少，请减少勾选的角色。'
          : '报价未完成，请检查提示词、模型、分辨率和时长。',
      );
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="canvas-quote-form" role="dialog" aria-label="画布视频报价">
      <h2>画布视频报价</h2>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (!busy && chosenResolution && title.trim()) void submit();
        }}
      >
        <label>
          成片名
          <input value={title} maxLength={40} onChange={(event) => setTitle(event.target.value)} required />
        </label>
        <label>
          剧情
          <select value={storyId} onChange={(event) => setStoryId(event.target.value)}>
            {STORIES.map(([id, label]) => (
              <option value={id} key={id}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label>
          视频模型
          <select value={modelId} onChange={(event) => setModelId(event.target.value)}>
            {models.map((item) => (
              <option key={item.modelId} value={item.modelId}>
                {item.label}
              </option>
            ))}
          </select>
        </label>
        <label>
          分辨率
          <select value={chosenResolution ?? ''} onChange={(event) => setResolution(event.target.value)}>
            {resolutions.map((item) => (
              <option key={item}>{item}</option>
            ))}
          </select>
        </label>
        <label>
          画幅
          <select value={ratio} onChange={(event) => setRatio(event.target.value)}>
            {['9:16', '16:9', '1:1'].map((item) => (
              <option key={item}>{item}</option>
            ))}
          </select>
        </label>
        <label>
          时长（秒）
          <input
            type="number"
            min={model?.durationSeconds[0] ?? 1}
            max={model?.durationSeconds[1] ?? 30}
            value={seconds}
            onChange={(event) => setSeconds(event.target.value)}
            required
          />
        </label>
        <fieldset>
          <legend>角色参考图</legend>
          {ROLES.map(([id, name]) => (
            <label key={id}>
              <input
                type="checkbox"
                checked={roles.includes(id)}
                onChange={(event) => setRoles(event.target.checked ? [...roles, id] : roles.filter((role) => role !== id))}
              />
              {name}
            </label>
          ))}
        </fieldset>
        <p className="muted">按勾选顺序附上参考图。返回对话确认报价后，才会提交生成。</p>
        {error && (
          <p className="inline-message error" role="alert">
            {error}
          </p>
        )}
        <div className="inline-field">
          <button className="primary" disabled={busy || !chosenResolution || !title.trim()}>
            报价并返回对话
          </button>
          <button type="button" disabled={busy} onClick={onClose}>
            取消
          </button>
        </div>
      </form>
    </div>
  );
}
