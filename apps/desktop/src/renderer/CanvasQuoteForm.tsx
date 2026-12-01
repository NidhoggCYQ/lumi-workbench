import React, { useEffect, useRef, useState } from 'react';
import { projectRoles, stories } from '../../../../packages/contracts/src/project-library.js';
import { MAX_REFERENCE_BYTES } from '../../../../packages/contracts/src/video-settings.js';
type Model = {
  modelId: string;
  label: string;
  resolutions: string[];
  durationSeconds: [number, number];
  prices: Record<string, number | null>;
};
export type CanvasQuoteDraft = { canvasNodeId: string; title: string; prompt: string; ratio?: string; duration?: string | number };

function fileBase64(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '');
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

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
  const [uploads, setUploads] = useState<Record<string, string>>({});
  const [importing, setImporting] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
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

  const importImages = async (files: File[]) => {
    if (files.length === 0) return;
    if (roles.length + files.length > 8) {
      setError('每条制作最多选择 8 张参考图。');
      return;
    }
    setImporting(true);
    setError('');
    try {
      for (const file of files) {
        if (file.size === 0 || file.size > MAX_REFERENCE_BYTES) throw new Error('VIDEO_REFERENCE_SIZE');
        const image = (await window.lumi.call('videoImportReference', {
          projectId,
          chatId,
          name: file.name,
          base64: await fileBase64(file),
        })) as { id: string; name: string };
        setUploads((previous) => ({ ...previous, [image.id]: image.name }));
        setRoles((previous) => (previous.includes(image.id) ? previous : [...previous, image.id]));
      }
    } catch (cause) {
      setError(
        String(cause).includes('VIDEO_REFERENCE_SIZE')
          ? '每张参考图需小于或等于 8 MB。'
          : '图片未导入，请选择可读取的 PNG、JPG 或 WebP 图片。',
      );
    } finally {
      setImporting(false);
    }
  };

  const toggleRole = (id: string, checked: boolean) => {
    if (checked && roles.length >= 8) {
      setError('每条制作最多选择 8 张参考图。');
      return;
    }
    setRoles((previous) => (checked ? [...previous, id] : previous.filter((value) => value !== id)));
    setError('');
  };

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
          ? '该模型的参考图数量已达上限，请移除部分图片。'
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
          if (!busy && !importing && chosenResolution && title.trim()) void submit();
        }}
      >
        <label>
          成片名
          <input value={title} maxLength={40} onChange={(event) => setTitle(event.target.value)} required />
        </label>
        <label>
          剧情
          <select value={storyId} onChange={(event) => setStoryId(event.target.value)}>
            {stories.map(({ id, title }) => (
              <option value={id} key={id}>
                {title}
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
          <legend>本次参考图</legend>
          {projectRoles(projectId).map(({ id, title: name }) => (
            <label key={id}>
              <input
                type="checkbox"
                checked={roles.includes(id)}
                disabled={busy || importing}
                onChange={(event) => toggleRole(id, event.target.checked)}
              />
              {name}
              {roles.includes(id) && <span className="muted"> · 第 {roles.indexOf(id) + 1} 张</span>}
            </label>
          ))}
          {roles
            .filter((id) => uploads[id])
            .map((id) => (
              <div key={id} className="inline-field">
                <span className="custom-reference-file" title={uploads[id]}>
                  第 {roles.indexOf(id) + 1} 张 · {uploads[id]}
                </span>
                <button type="button" aria-label={'移除 ' + uploads[id]} disabled={busy || importing} onClick={() => toggleRole(id, false)}>
                  移除
                </button>
              </div>
            ))}
          <input
            ref={fileInput}
            type="file"
            accept=".png,.jpg,.jpeg,.webp"
            aria-label="选择外部参考图"
            hidden
            multiple
            onChange={(event) => {
              const files = Array.from(event.currentTarget.files ?? []);
              event.currentTarget.value = '';
              void importImages(files);
            }}
          />
          <button type="button" disabled={busy || importing} onClick={() => fileInput.current?.click()}>
            {importing ? '正在导入…' : '添加外部参考图'}
          </button>
        </fieldset>
        <p className="muted">按添加顺序附图。外部参考图支持 PNG、JPG、WebP，每张最多 8 MB。确认报价后才会提交生成。</p>
        {error && (
          <p className="inline-message error" role="alert">
            {error}
          </p>
        )}
        <div className="inline-field">
          <button className="primary" disabled={busy || importing || !chosenResolution || !title.trim()}>
            报价并返回对话
          </button>
          <button type="button" disabled={busy || importing} onClick={onClose}>
            取消
          </button>
        </div>
      </form>
    </div>
  );
}
