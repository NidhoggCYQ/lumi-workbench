import { FishingCard, FishingContents } from './FishingShelf.js';
import { BriefReferences } from './FishingReader.js';
import { FishingCast, useFishingCast } from './FishingCast.js';
import React, { useEffect, useState } from 'react';
import { FISHING_PROJECT_ID, fishingStories, type FishingStoryId } from '../../../../packages/contracts/src/project-library.js';
import { fishingProfiles, isRemix, storyOptions } from '../../../../packages/contracts/src/fishing-remix.js';
import { fishingExample } from '../../../../packages/contracts/src/fishing-examples.js';
import { FishingRemix } from './FishingRemix.js';
import { dateTime, Icon, type Material, type Overview } from './ui.js';

type MaterialRevision = {
  id: number;
  note: string;
  bytes: number;
  version: string;
  createdAt: number;
  preview: string;
};

function Document({ text }: { text: string }) {
  // Render supplied text as React text nodes. Embedded HTML/commands never run.
  return (
    <div className="document-body" aria-label="资料全文">
      {text.split('\n').map((line, i) => {
        if (line.startsWith('### ')) return <h4 key={i}>{line.slice(4)}</h4>;
        if (line.startsWith('## ')) return <h3 key={i}>{line.slice(3)}</h3>;
        if (line.startsWith('# ')) return <h2 key={i}>{line.slice(2)}</h2>;
        if (line.startsWith('> ')) return <blockquote key={i}>{line.slice(2)}</blockquote>;
        return line.trim() ? <p key={i}>{line}</p> : null;
      })}
    </div>
  );
}

export function LibraryPanel({
  materials,
  projectId,
  projects,
  onProject,
  initialMaterialId,
  onClearInitial,
  onChanged,
  onStartStory,
}: {
  materials: Material[];
  projectId: string;
  projects: Overview['projects'];
  onProject: (id: string) => void;
  initialMaterialId?: string | null;
  onClearInitial?: () => void;
  onChanged?: () => void;
  onStartStory?: (id: FishingStoryId) => void;
}) {
  const fishing = projectId === FISHING_PROJECT_ID;
  const [config, setConfig] = useState(false);
  const cast = useFishingCast(fishing);
  const [kind, setKind] = useState('all');
  const [selected, setSelected] = useState<string | null>(initialMaterialId ?? null);
  const [content, setContent] = useState<Material | null>(null);
  const [revisions, setRevisions] = useState<MaterialRevision[]>([]);
  const [editing, setEditing] = useState(false);
  const [editorMode, setEditorMode] = useState<'edit' | 'preview'>('edit');
  const [draft, setDraft] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    if (initialMaterialId) {
      setSelected(initialMaterialId);
      onClearInitial?.();
    }
  }, [initialMaterialId, onClearInitial]);

  useEffect(() => {
    let current = true;
    setContent(null);
    setRevisions([]);
    setEditing(false);
    setEditorMode('edit');
    setNotice('');
    setError('');
    if (selected) {
      void window.lumi
        .call('material', { id: selected, projectId })
        .then(async (value: Material) => {
          if (!current) return;
          setContent(value);
          setDraft(value.text ?? '');
          try {
            const history = (await window.lumi.call('materialRevisions', { id: selected, projectId })) as MaterialRevision[];
            if (current) setRevisions(history);
          } catch {
            // History lookup failure does not block viewing the document.
          }
        })
        .catch((e) => {
          if (current) setError(e.message);
        });
    }
    return () => {
      current = false;
    };
  }, [selected, projectId]);

  const saveEdit = async () => {
    if (!selected || !draft.trim() || busy) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const result = (await window.lumi.call('saveMaterial', {
        projectId,
        id: selected,
        text: draft,
        note: note.trim() || undefined,
      })) as { material: Material; revisions: MaterialRevision[] };
      setContent(result.material);
      setDraft(result.material.text ?? '');
      setRevisions(result.revisions);
      setEditing(false);
      setNote('');
      setNotice(fishing ? '资料已更新，后续使用这份配置时生效。' : '已保存修改。内置 AI、外部 MCP 与工作台界面均已实时生效。');
      onChanged?.();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const resetEdit = async (revisionId?: number) => {
    if (!selected || busy) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const result = (await window.lumi.call('resetMaterial', {
        projectId,
        id: selected,
        ...(revisionId !== undefined ? { revisionId } : {}),
      })) as { material: Material; revisions: MaterialRevision[] };
      setContent(result.material);
      setDraft(result.material.text ?? '');
      setRevisions(result.revisions);
      setEditing(false);
      setNotice(revisionId !== undefined ? `已回滚到历史版本 #${revisionId}。` : '已恢复为内置默认版本（原修改已自动备份到历史记录）。');
      onChanged?.();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const renderCard = (item: Material, index: number) => (
    <button
      type="button"
      key={item.id}
      className={'material-card card ' + item.kind}
      data-story-id={fishing && item.kind === 'story' ? item.id : undefined}
      onClick={() => setSelected(item.id)}
    >
      {item.kind === 'image' ? (
        <div className="material-cover">
          <img src={'materials/' + item.preview} alt={item.title + '参考图'} />
        </div>
      ) : (
        <div className="material-symbol">
          <Icon name={item.kind === 'story' ? 'file' : 'review'} size={23} />
          <span>{item.kind === 'story' ? String(index + 1).padStart(2, '0') : '规则'}</span>
        </div>
      )}
      <div className="material-content">
        <div className="row-between">
          <h3>{item.title}</h3>
          <Icon name="chevron" size={15} />
        </div>
        <p>{item.summary}</p>
        <footer>
          {fishing ? (
            <span className="fk-style">{item.kind === 'rules' ? '制作规则' : '往期配置'}</span>
          ) : <code>{item.version}</code>}
          <span>
            {item.customized
              ? item.kind === 'image'
                ? '已自定义 · 编辑要求'
                : '已自定义 · 编辑'
              : item.kind === 'image'
                ? '查看图与要求'
                : '查看 / 编辑'}
          </span>
        </footer>
      </div>
    </button>
  );

  const selectedStory = fishing ? fishingStories.find((s) => s.id === selected) : undefined;
  const isConfig = !!selectedStory && isRemix(selected);
  const saveConfig = async (text: string, change: string) => {
    if (!selected || !isRemix(selected)) return;
    const next = (await window.lumi.call('saveMaterial', { projectId, id: selected, text, note: change })) as {
      material: Material;
      revisions: MaterialRevision[];
    };
    setContent(next.material);
    setDraft(next.material.text ?? '');
    setRevisions(next.revisions);
    setNotice('模板已保存。下次用这套写故事时会带入新的内容，原分集保留。');
    setConfig(false);
    onChanged?.();
  };

  const floating = fishing && fishingProfiles.some((profile) => profile.id === selected);
  const reader = selected && (
      <div className="library-reader">
        {config && isRemix(selected) && content && (
          <FishingRemix mode="config" id={selected} source={content.text ?? ''} onClose={() => setConfig(false)} onSave={saveConfig} />
        )}
        {!floating && <button
          className="text-button back-link"
          onClick={() => {
            setConfig(false);
            setSelected(null);
          }}
        >
          ← 返回剧情与资料
        </button>}
        {error ? (
          <div role="alert" className="error-banner">
            操作未完成：{error}
          </div>
        ) : null}
        {!content ? (
          <div className="loading-panel" role="status">
            正在核对文件与版本…
          </div>
        ) : (
          <>
            <header className="page-heading">
              <div>
                <span className="eyebrow">
                  {content.kind === 'image' ? '角色参考图与角色要求' : content.kind === 'story' ? '剧情配置' : '基础规则'}
                </span>
                <h2>{content.title}</h2>
                <p>
                  {projects.find((project) => project.id === projectId)?.name}
                  {!fishing && ' · 内容指纹 ' + content.version}
                  {content.customized && content.updatedAt ? ' · 自定义于 ' + dateTime(content.updatedAt) : ''}
                </p>
              </div>
              <div className="library-reader-actions">
                {editing ? (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        setDraft(content.text ?? '');
                        setEditing(false);
                        setError('');
                      }}
                      disabled={busy}
                    >
                      取消
                    </button>
                    <button type="button" className="primary" onClick={() => void saveEdit()} disabled={busy || !draft.trim()}>
                      {busy ? '保存中…' : '保存修改'}
                    </button>
                  </>
                ) : (
                  <>
                    {content.customized && <span className="status ok">已自定义</span>}
                    {content.customized && (
                      <button type="button" onClick={() => void resetEdit()} disabled={busy}>
                        恢复默认
                      </button>
                    )}
                    <button
                      type="button"
                      className={isConfig ? 'rx-link' : 'primary'}
                      onClick={() => {
                        setDraft(content.text ?? '');
                        setEditorMode('edit');
                        setEditing(true);
                        setNotice('');
                      }}
                    >
                      <Icon name="edit" size={14} />
                      {content.kind === 'image' ? '编辑角色要求' : isConfig ? '编辑源文' : '编辑内容'}
                    </button>
                  </>
                )}
              </div>
            </header>
            {notice && <p className="feature-notice">{notice}</p>}
            {!selectedStory && content.usageNote && <p className="inline-notice">{content.usageNote}</p>}
            <div className="card document-card">
              {content.kind === 'image' ? (
                <div className="reference-detail-layout">
                  <div className="reference-preview reference-preview-compact">
                    <img src={'materials/' + content.preview} alt={content.title + '正式参考图'} />
                    <p>原图在报价与生成时按角色 ID 自动绑定，修改右侧角色要求会即时同步给内置 AI 与外部 MCP。</p>
                  </div>
                  <div className="reference-requirements-pane">
                    <div className="reference-requirements-head">
                      <h3>角色要求（自动注入 AI 提示词）</h3>
                      <span className="muted">身高、外观、声线、台词白名单与性格要求</span>
                    </div>
                    {editing ? (
                      <div className="material-editor">
                        <div className="material-editor-bar">
                          <div className="segments" aria-label="编辑模式">
                            <button type="button" className={editorMode === 'edit' ? 'active' : ''} onClick={() => setEditorMode('edit')}>
                              编辑原文
                            </button>
                            <button
                              type="button"
                              className={editorMode === 'preview' ? 'active' : ''}
                              onClick={() => setEditorMode('preview')}
                            >
                              预览排版
                            </button>
                          </div>
                          <input
                            className="material-note-input"
                            maxLength={120}
                            value={note}
                            onChange={(event) => setNote(event.target.value)}
                            placeholder="本次修改备注（可选，例如：更新台词与声线）"
                          />
                          <span className="material-counter">{draft.length.toLocaleString('zh-CN')} 字</span>
                        </div>
                        {editorMode === 'edit' ? (
                          <textarea
                            className="material-textarea material-textarea-compact"
                            aria-label="编辑角色要求"
                            value={draft}
                            onChange={(event) => setDraft(event.target.value)}
                            spellCheck={false}
                          />
                        ) : (
                          <Document text={draft} />
                        )}
                      </div>
                    ) : (
                      <Document text={content.text ?? ''} />
                    )}
                  </div>
                </div>
              ) : editing ? (
                <div className="material-editor">
                  <div className="material-editor-bar">
                    <div className="segments" aria-label="编辑模式">
                      <button type="button" className={editorMode === 'edit' ? 'active' : ''} onClick={() => setEditorMode('edit')}>
                        编辑原文
                      </button>
                      <button type="button" className={editorMode === 'preview' ? 'active' : ''} onClick={() => setEditorMode('preview')}>
                        预览排版
                      </button>
                    </div>
                    <input
                      className="material-note-input"
                      maxLength={120}
                      value={note}
                      onChange={(event) => setNote(event.target.value)}
                      placeholder="本次修改备注（可选，例如：锁定 2D 画风与一镜到底）"
                    />
                    <span className="material-counter">{draft.length.toLocaleString('zh-CN')} 字</span>
                  </div>
                  {editorMode === 'edit' ? (
                    <textarea
                      className="material-textarea"
                      aria-label="编辑资料正文"
                      value={draft}
                      onChange={(event) => setDraft(event.target.value)}
                      spellCheck={false}
                    />
                  ) : (
                    <Document text={draft} />
                  )}
                </div>
              ) : selectedStory ? (
                <FishingDocument id={selectedStory.id} source={content.text ?? ''} />
              ) : (
                <Document text={content.text ?? ''} />
              )}
            </div>
            {isConfig && <details className="evidence-details">
              <summary>{selected === 'fish-king' ? '示例分镜维护' : '旧版示例维护'}</summary>
              <button type="button" className="rx-btn" onClick={() => setConfig(true)}>{selected === 'fish-king' ? '修改示例分镜' : '修改旧版示例'}</button>
            </details>}
            {revisions.length > 0 && (
              <details className="evidence-details">
                <summary>修改历史与回滚（最近 {revisions.length} 版）</summary>
                <div className="material-revisions">
                  {revisions.map((rev) => (
                    <div key={rev.id} className="material-revision-row">
                      <div>
                        <strong>
                          #{rev.id} · {rev.note}
                        </strong>
                        <small>
                          {dateTime(rev.createdAt)} · 指纹 {rev.version} · {rev.bytes.toLocaleString('zh-CN')} 字节
                        </small>
                        <p>{rev.preview}</p>
                      </div>
                      <button type="button" disabled={busy} onClick={() => void resetEdit(rev.id)}>
                        回滚到此版
                      </button>
                    </div>
                  ))}
                </div>
              </details>
            )}
            <details className="evidence-details">
              <summary>文件完整性与采用范围</summary>
              <dl className="metadata">
                <dt>来源状态</dt>
                <dd>{content.customized ? '本机自定义覆盖版本（随时可一键恢复随包内置原版）' : '随包内置原版'}</dd>
                <dt>SHA-256</dt>
                <dd className="mono wrap">{content.sha256}</dd>
                <dt>文件大小</dt>
                <dd>{content.bytes.toLocaleString('zh-CN')} 字节</dd>
                <dt>通道绑定</dt>
                <dd>尚未绑定；查看或修改资料不会自动上传或建立制作任务。</dd>
              </dl>
            </details>
          </>
        )}
      </div>
    );

  if (selected && !floating) return reader;

  const allStories = materials.filter((item) => item.kind === 'story');
  const storyItems = fishing
    ? fishingProfiles.flatMap(({ id }) => allStories.filter((item) => item.id === id))
    : allStories;
  const archived = fishing ? allStories.filter((item) => !storyItems.includes(item)) : [];
  const imageItems = materials.filter((item) => item.kind === 'image');
  const ruleItems = materials.filter((item) => item.kind === 'rules');
  const imageCount = fishing ? cast.roles?.length ?? '…' : imageItems.length;

  return (
    <div className={fishing ? 'library-page fk-library' : 'library-page'}>
      <header className="page-heading">
        <div>
          <h2>剧情与资料</h2>
          <p>{fishing
            ? '查看故事结构、示例分镜与拍摄要求。角色资料与分集制作同步。'
            : '保留全文、版本与修改历史；点击任意剧情配置、角色参考图或基础规则即可查看并手动编辑。'}</p>
        </div>
        <span className="tag">
          {storyItems.length} 套剧情 · {imageCount} 份角色参考 · {ruleItems.length} 份规则
        </span>
      </header>
      <div className="library-toolbar">
        <div className="segments project-library-switch" aria-label="资料所属项目">
          {projects.map((project) => (
            <button
              key={project.id}
              className={project.id === projectId ? 'active' : ''}
              aria-pressed={project.id === projectId}
              onClick={() => onProject(project.id)}
            >
              <Icon name="folder" size={15} />
              {project.name}
            </button>
          ))}
        </div>
        <div className="segments library-kind-switch" aria-label="资料分类">
          {[
            ['all', '全部资料'],
            ['story', '剧情配置'],
            ['image', '角色参考'],
            ['rules', '基础规则'],
          ].map(([value, label]) => (
            <button key={value} className={kind === value ? 'active' : ''} aria-pressed={kind === value} onClick={() => setKind(value!)}>
              {label}
            </button>
          ))}
        </div>
      </div>
      {fishing || kind === 'all' ? (
        <div className="library-sections">
          {(kind === 'all' || kind === 'story') && storyItems.length > 0 && (
            <section className="library-section">
              <header className="library-section-head">
                <h3>剧情配置</h3>
                <span className="muted">{storyItems.length} 套</span>
              </header>
              <div className="material-grid">
                {storyItems.map((item, index) => {
                  const profile = fishing && fishingProfiles.find((p) => p.id === item.id);
                  return profile
                    ? <FishingCard key={item.id} item={item} profile={profile} index={index} open={() => setSelected(item.id)} />
                    : renderCard(item, index);
                })}
              </div>
              {archived.length > 0 && (
                <details className="fr-archive">
                  <summary>往期分支与旧版配置</summary>
                  <div className="material-grid">{archived.map(renderCard)}</div>
                </details>
              )}
            </section>
          )}
          {(kind === 'all' || kind === 'image') && (fishing || imageItems.length > 0) && (
            <section className="library-section">
              <header className="library-section-head">
                <h3>角色参考与要求</h3>
                <span className="muted">{imageCount} 份 · 点开可编辑角色声线、台词与外观要求</span>
              </header>
              {fishing ? <FishingCast {...cast} /> : (
                <div className="material-grid">{imageItems.map((item, index) => renderCard(item, index))}</div>
              )}
            </section>
          )}
          {(kind === 'all' || kind === 'rules') && ruleItems.length > 0 && (
            <section className="library-section">
              <header className="library-section-head">
                <h3>基础规则</h3>
                <span className="muted">{ruleItems.length} 份</span>
              </header>
              <div className="material-grid">{ruleItems.map((item, index) => renderCard(item, index))}</div>
            </section>
          )}
        </div>
      ) : (
        <div className="material-grid">{materials.filter((item) => item.kind === kind).map((item, index) => renderCard(item, index))}</div>
      )}
      {floating && (
        <StoryOverlay locked={busy || config} editing={editing} close={() => setSelected(null)}>
          {reader}
        </StoryOverlay>
      )}
    </div>
  );
}

function StoryOverlay({ children, locked, editing, close }: {
  children: React.ReactNode; locked: boolean; editing: boolean; close: () => void;
}) {
  const ref = React.useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  const dismiss = () => {
    if (!locked && !editing) close();
  };
  return (
    <dialog ref={ref} className="fk-overlay" aria-label="剧情配置详情"
      onCancel={(event) => { event.preventDefault(); dismiss(); }}
      onClick={(event) => {
        if (event.target !== ref.current) return;
        const r = event.currentTarget.getBoundingClientRect();
        if (event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom) dismiss();
      }}>
      <div className="fk-bar">
        <span><Icon name="file" size={17} />剧情配置</span>
        {editing && <small>请先保存或取消编辑</small>}
        <button type="button" className="icon-button back-link" aria-label="关闭剧情卡片"
          disabled={locked || editing} onClick={dismiss}><Icon name="close" size={19} /></button>
      </div>
      <div className="fk-scroll">{children}</div>
    </dialog>
  );
}

function FishingDocument({ id, source }: { id: FishingStoryId; source: string }) {
  const parts = source.split('## 可带入分集的示例');
  const sample = fishingExample(source, 'story');
  const variants = isRemix(id) ? storyOptions(source) : [];
  const profile = fishingProfiles.find((p) => p.id === id);
  const body = (
    <>
      <Document text={(parts[0] ?? '').replace(/^# [^\n]+\n/, '')} />
      <BriefReferences id={id} />
      {variants.length > 0 ? (
        <>
          <h3>{id === 'fish-miracle' ? '历史画面参考 · 未配改编唱词' : '示例分镜'}</h3>
          {variants.map((v, i) => (
            <details key={i}>
              <summary>
                {v.title}　·　{v.scenes.length} 镜　{v.scenes.reduce((sum, shot) => sum + shot.seconds, 0)} 秒
              </summary>
              <p>
                {v.intro} {v.ending}
              </p>
              {v.scenes.map((s, j) => (
                <p key={j} className="fk-cut">
                  <span><b>{String(j + 1).padStart(2, '0')}</b><small>{s.seconds} 秒</small></span>
                  <span>
                    <strong>{s.title}</strong>{s.action}
                    {s.line && <span className="fk-speech">{s.speaker}「{s.line}」</span>}
                    {s.sound && <span className="fk-sound">声音　{s.sound}</span>}
                  </span>
                </p>
              ))}
              {v.transition && <p>实机衔接　{v.transition}</p>}
            </details>
          ))}
        </>
      ) : (
        !!sample.shots.length && (
          <>
            <h3>示例 · {sample.sample}</h3>
            {sample.shots.map((s) => (
              <p key={s.id}>
                <strong>
                  {s.title}　{s.durationSeconds} 秒
                </strong>
                　{s.prompt}
              </p>
            ))}
          </>
        )
      )}
      {parts.length > 1 && (
        <details>
          <summary>查看完整配置原文</summary>
          <pre>{source}</pre>
        </details>
      )}
    </>
  );
  return profile
    ? <FishingContents profile={profile}>{body}</FishingContents>
    : <div className="rx-document">{body}</div>;
}
