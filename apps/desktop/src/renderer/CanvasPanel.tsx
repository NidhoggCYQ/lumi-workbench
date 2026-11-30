import React, { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { CanvasQuoteForm, type CanvasQuoteDraft } from './CanvasQuoteForm.js';
export type CanvasHandle = { flush: () => Promise<void> };
export const CanvasPanel = forwardRef<
  CanvasHandle,
  {
    projectId: string;
    chatId: string | null;
    visible: boolean;
    onQuote: () => void;
  }
>(function CanvasPanel({ projectId, chatId, visible, onQuote }, ref) {
  const [channel] = useState(() => crypto.randomUUID()),
    [error, setError] = useState('');
  const [quoteDraft, setQuoteDraft] = useState<(CanvasQuoteDraft & { chatId: string }) | null>(null);
  const frame = useRef<HTMLIFrameElement>(null),
    chat = useRef(chatId),
    opened = useRef(false);
  chat.current = chatId;
  const controls = useRef(new Map<string, { resolve: () => void; reject: (e: Error) => void; timer: ReturnType<typeof setTimeout> }>());
  const flush = async () => {
    if (!opened.current) return;
    await new Promise<void>((resolve, reject) => {
      const id = crypto.randomUUID();
      const timer = setTimeout(() => {
        controls.current.delete(id);
        reject(new Error('CANVAS_FLUSH_TIMEOUT_DRAFT_PRESERVED'));
      }, 15000);
      controls.current.set(id, { resolve, reject, timer });
      frame.current?.contentWindow?.postMessage({ kind: 'lumi-canvas-control', channel, id, action: 'flush' }, '*');
    });
  };
  useImperativeHandle(ref, () => ({ flush }), [channel]);
  useEffect(() => {
    let active = true;
    const methods: Record<string, string> = {
      open: 'mediaOpen',
      inspect: 'mediaInspect',
      save: 'mediaSave',
      pause: 'mediaPause',
      resume: 'mediaResume',
      heartbeat: 'mediaHeartbeat',
      receipt: 'mediaReceipt',
    };
    const onMessage = async (event: MessageEvent) => {
      if (event.source !== frame.current?.contentWindow || event.data?.channel !== channel) return;
      const data = event.data;
      if (data.kind === 'lumi-canvas-control-result') {
        const pending = controls.current.get(data.id);
        if (!pending) return;
        clearTimeout(pending.timer);
        controls.current.delete(data.id);
        data.error ? pending.reject(new Error(data.error)) : pending.resolve();
        return;
      }
      if (data.kind !== 'lumi-canvas-request' || typeof data.id !== 'string') return;
      const target = event.source as Window;
      try {
        if (data.action === 'prepareQuote') {
          if (!chat.current) throw new Error('请先在当前项目打开或新建一个对话。');
          const draft = data.params as CanvasQuoteDraft;
          if (
            !draft ||
            typeof draft.prompt !== 'string' ||
            !draft.prompt.trim() ||
            draft.prompt.length > 12000 ||
            typeof draft.title !== 'string' ||
            typeof draft.canvasNodeId !== 'string'
          ) {
            throw new Error('请先在节点中写好完整的提示词。');
          }
          if (active) setQuoteDraft({ ...draft, chatId: chat.current });
          target.postMessage({ kind: 'lumi-canvas-response', channel, id: data.id, result: { ok: true } }, '*');
          return;
        }
        if (data.action === 'generationResults') {
          const result = await window.lumi.call('videoCanvasResults', { projectId });
          if (active) target.postMessage({ kind: 'lumi-canvas-response', channel, id: data.id, result }, '*');
          return;
        }
        const method = methods[data.action];
        if (!method) throw new Error('CANVAS_ACTION_DENIED');
        // Identity comes from this owning project panel, never from the embedded editor.
        const args: any = { projectId, viewId: channel };
        if (data.action === 'save') args.command = data.params?.command;
        if (data.action === 'receipt') args.operationId = data.params?.operationId;
        if (data.action === 'pause') {
          if (!chat.current) throw new Error('CANVAS_CHAT_REQUIRED');
          args.chatId = chat.current;
          args.revision = data.params?.revision;
        }
        const result = await window.lumi.call(method, args);
        if (data.action === 'open') opened.current = true;
        if (active) target.postMessage({ kind: 'lumi-canvas-response', channel, id: data.id, result }, '*');
      } catch (e) {
        const message = e instanceof Error ? e.message : 'CANVAS_OPERATION_FAILED';
        if (active) target.postMessage({ kind: 'lumi-canvas-response', channel, id: data.id, error: message }, '*');
      }
    };
    window.addEventListener('message', onMessage);
    return () => {
      active = false;
      window.removeEventListener('message', onMessage);
      for (const p of controls.current.values()) {
        clearTimeout(p.timer);
        p.reject(new Error('CANVAS_VIEW_CLOSED_DRAFT_PRESERVED'));
      }
      controls.current.clear();
      if (opened.current) void window.lumi.call('mediaClose', { projectId, viewId: channel }).catch(() => {});
    };
  }, [channel, projectId]);
  return (
    <section className="canvas-panel" id="canvas-panel" role="tabpanel" aria-labelledby="canvas-tab" hidden={!visible}>
      {error && (
        <p className="canvas-status-error" role="alert">
          {error}
        </p>
      )}
      <iframe
        ref={frame}
        title="BeatDesign 媒体画布"
        sandbox="allow-scripts allow-same-origin"
        src={'../canvas/index.html#' + channel}
        onError={() => setError('画布模块未能加载，项目记录仍然保留。')}
      />
      {quoteDraft && quoteDraft.chatId === chatId && (
        <CanvasQuoteForm
          key={quoteDraft.canvasNodeId}
          draft={quoteDraft}
          projectId={projectId}
          chatId={chatId}
          onClose={() => setQuoteDraft(null)}
          onQuote={() => {
            setQuoteDraft(null);
            onQuote();
          }}
        />
      )}
    </section>
  );
});
