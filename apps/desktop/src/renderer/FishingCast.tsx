import React, { useEffect, useRef, useState } from 'react';
import type { EpisodeAssetView } from '../../../../packages/contracts/src/episodes.js';
import { FISHING_PROJECT_ID } from '../../../../packages/contracts/src/project-library.js';
import { Icon } from './ui.js';

// Fishing references are the actual episode assets, not a second collection of bundled pictures.
export function useFishingCast(enabled: boolean) {
  const [roles, setRoles] = useState<EpisodeAssetView[] | null>(null);
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    setError('');
    void window.lumi
      .call('episodeAssetsList', { projectId: FISHING_PROJECT_ID })
      .then((items: EpisodeAssetView[]) => {
        if (live) setRoles([...items].sort((a, b) => a.displayName.localeCompare(b.displayName, 'zh-CN', { numeric: true })));
      })
      .catch(() => {
        if (live) setError('读取角色参考失败，剧情和规则仍可查看。');
      });
    return () => { live = false; };
  }, [enabled, revision]);
  return { roles, error, refresh: () => setRevision((n) => n + 1) };
}

function RoleDetail({ role, close }: { role: EpisodeAssetView; close: (saved: boolean) => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [draft, setDraft] = useState(role);
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    return () => el.close();
  }, []);
  const save = async () => {
    if (busy || !draft.displayName.trim()) return;
    setBusy(true);
    setError('');
    try {
      const { assetId, displayName, category, scaleHint, voiceWhitelist, notes } = draft;
      await window.lumi.call('episodeAssetSave', {
        projectId: FISHING_PROJECT_ID, assetId, displayName, category, scaleHint, voiceWhitelist, notes,
      });
      close(true);
    } catch {
      setError('未能保存角色要求，当前修改已保留。');
      setBusy(false);
    }
  };
  return (
    <dialog ref={dialog} className="fk-detail" aria-label="角色参考与要求" onCancel={(event) => {
      event.preventDefault();
      if (!busy && !editing) close(false);
      else if (!busy) { setDraft(role); setEditing(false); setError(''); }
    }}>
      <header className="row-between">
        <h2>{role.displayName}</h2>
        <button type="button" className="icon-button" aria-label="关闭角色参考" disabled={busy} onClick={() => close(false)}>
          <Icon name="close" />
        </button>
      </header>
      {role.previewUrl && <img alt={role.displayName} src={role.previewUrl} />}
      {editing ? (
        <div className="fk-role-fields">
          {([['displayName', '角色名称', 60], ['category', '分类', 32], ['scaleHint', '外观和比例', 40],
            ['voiceWhitelist', '声线与台词要求', 120], ['notes', '角色备注', 1000]] as const).map(([key, title, length]) => (
            <label key={key}>{title}
              <textarea aria-label={title} rows={key === 'notes' ? 3 : 1} maxLength={length} value={draft[key]} disabled={busy}
                onChange={(event) => setDraft({ ...draft, [key]: event.target.value })} />
            </label>
          ))}
          {error && <p role="alert">{error}</p>}
          <div className="rx-actions">
            <button type="button" disabled={busy} onClick={() => { setDraft(role); setEditing(false); setError(''); }}>取消</button>
            <button type="button" className="primary" disabled={busy || !draft.displayName.trim()} onClick={() => void save()}>保存角色要求</button>
          </div>
        </div>
      ) : (
        <>
          {role.category && <p>{role.category}</p>}
          {role.scaleHint && <p>外观和比例　{role.scaleHint}</p>}
          {role.voiceWhitelist && <p>声线与台词　{role.voiceWhitelist}</p>}
          {role.notes && <p>{role.notes}</p>}
          <button type="button" onClick={() => setEditing(true)}>编辑角色要求</button>
        </>
      )}
    </dialog>
  );
}

export function FishingCast({ roles, error, refresh }: ReturnType<typeof useFishingCast>) {
  const [viewing, setViewing] = useState<EpisodeAssetView | null>(null);
  if (error) return <p role="alert">{error} <button onClick={refresh}>重新读取</button></p>;
  if (!roles) return <p className="muted">正在读取角色参考…</p>;
  if (!roles.length) return <p className="muted">还没有角色参考。可在「分集制作」中导入角色图。</p>;
  return (
    <>
      <div className="material-grid">
        {roles.map((role) => (
          <button type="button" key={role.assetId} className="material-card card image" onClick={() => setViewing(role)}>
            <div className="material-cover">
              {role.previewUrl ? <img loading="lazy" decoding="async" src={role.previewUrl} alt={role.displayName + '参考图'} /> : '暂无图片'}
            </div>
            <div className="material-content">
              <div className="row-between"><h3>{role.displayName}</h3><Icon name="chevron" size={15} /></div>
              <p>{role.category || '角色参考'}</p>
            </div>
          </button>
        ))}
      </div>
      {viewing && <RoleDetail role={viewing} close={(saved) => { setViewing(null); if (saved) refresh(); }} />}
    </>
  );
}
