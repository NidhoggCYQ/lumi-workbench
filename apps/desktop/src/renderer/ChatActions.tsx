import React, { useEffect, useRef, useState } from 'react';
import { Icon, type ChatSummary } from './ui.js';

export type ChatTarget = Pick<ChatSummary, 'id' | 'projectId' | 'title'>;

export function ChatContextMenu({
  x,
  y,
  onClose,
  onDelete,
}: {
  x: number;
  y: number;
  onClose: () => void;
  onDelete: () => void;
}) {
  const action = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    action.current?.focus();
    return () => previous?.focus();
  }, []);
  return (
    <div
      className="chat-menu-layer"
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
      onContextMenu={(event) => event.preventDefault()}
      onKeyDown={(event) => {
        if (event.key === 'Escape' || event.key === 'Tab') {
          event.preventDefault();
          onClose();
        }
      }}
    >
      <div className="chat-context-menu" role="menu" aria-label="对话操作" style={{ left: x, top: y }}>
        <button ref={action} role="menuitem" onClick={onDelete}>
          <Icon name="trash" size={15} />
          删除对话
        </button>
      </div>
    </div>
  );
}

const DELETE_ERRORS: Record<string, string> = {
  CHAT_BUSY: '这条对话正在回复，等回复结束后再删除。',
  CHAT_HAS_PRODUCTION_RECORDS: '这条对话已关联制作方案、报价或批次，已保护相关记录。',
  CHAT_EXTERNAL_BOUND: '这条对话已关联外部 AI，已保护接入记录。',
  CHAT_NOT_IN_PROJECT: '在当前项目中找不到这条对话。',
};

export function ChatDeleteDialog({
  chat,
  onClose,
  onDelete,
}: {
  chat: ChatTarget;
  onClose: () => void;
  onDelete: () => Promise<void>;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    const node = dialog.current!;
    node.showModal();
    cancel.current?.focus();
    return () => node.close();
  }, []);

  const remove = async () => {
    setBusy(true);
    setError('');
    try {
      await onDelete();
      onClose();
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      setError(Object.entries(DELETE_ERRORS).find(([code]) => message.includes(code))?.[1] ?? '暂时无法删除，请稍后再试。');
      setBusy(false);
    }
  };

  return (
    <dialog
      ref={dialog}
      className="chat-delete-dialog card"
      aria-labelledby="chat-delete-title"
      onCancel={(event) => {
        event.preventDefault();
        if (!busy) onClose();
      }}
    >
      <h2 id="chat-delete-title">删除对话？</h2>
      <p>「{chat.title}」的消息和草稿将被移除。</p>
      {error && (
        <p className="field-error" role="alert">
          {error}
        </p>
      )}
      <footer>
        <button ref={cancel} onClick={onClose} disabled={busy}>
          取消
        </button>
        <button className="chat-delete-button" onClick={() => void remove()} disabled={busy}>
          {busy ? '正在删除…' : '确认删除'}
        </button>
      </footer>
    </dialog>
  );
}
