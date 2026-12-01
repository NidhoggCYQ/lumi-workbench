import React, { useEffect, useState } from 'react';
import { Icon, type Material, type Overview } from './ui.js';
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
}: {
  materials: Material[];
  projectId: string;
  projects: Overview['projects'];
  onProject: (id: string) => void;
}) {
  const [kind, setKind] = useState('all');
  const [selected, setSelected] = useState<string | null>(null);
  const [content, setContent] = useState<Material | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let current = true;
    setContent(null);
    setError('');
    if (selected)
      void window.lumi
        .call('material', { id: selected, projectId })
        .then((value) => {
          if (current) setContent(value);
        })
        .catch((e) => {
          if (current) setError(e.message);
        });
    return () => {
      current = false;
    };
  }, [selected, projectId]);
  if (selected)
    return (
      <div className="library-reader">
        <button className="text-button back-link" onClick={() => setSelected(null)}>
          ← 返回剧情与资料
        </button>
        {error ? (
          <div role="alert" className="error-banner">
            读取失败：{error}。未显示未经核对的版本。
          </div>
        ) : !content ? (
          <div className="loading-panel" role="status">
            正在核对文件与版本…
          </div>
        ) : (
          <>
            <header className="page-heading">
              <div>
                <span className="eyebrow">
                  {content.kind === 'image' ? '角色参考图' : content.kind === 'story' ? '剧情配置' : '基础规则'}
                </span>
                <h2>{content.title}</h2>
                <p>
                  {projects.find((project) => project.id === projectId)?.name} · 内容指纹 {content.version}
                </p>
              </div>
              <span className="tag">只读查看</span>
            </header>
            {content.usageNote && <p className="inline-notice">{content.usageNote}</p>}
            <div className="card document-card">
              {content.kind === 'image' ? (
                <div className="reference-preview">
                  <img src={'materials/' + content.preview} alt={content.title + '正式参考图'} />
                  <p>正式制作前仍需核对所选通道与这份文件的真实绑定。</p>
                </div>
              ) : (
                <Document text={content.text ?? ''} />
              )}
            </div>
            <details className="evidence-details">
              <summary>文件完整性与采用范围</summary>
              <dl className="metadata">
                <dt>SHA-256</dt>
                <dd className="mono wrap">{content.sha256}</dd>
                <dt>文件大小</dt>
                <dd>{content.bytes.toLocaleString('zh-CN')} 字节</dd>
                <dt>通道绑定</dt>
                <dd>尚未绑定；查看资料不会自动上传或建立制作任务。</dd>
              </dl>
            </details>
          </>
        )}
      </div>
    );
  return (
    <div className="library-page">
      <header className="page-heading">
        <div>
          <h2>剧情与资料</h2>
          <p>保留全文、版本和来源。看过资料，不等于已经批准制作。</p>
        </div>
        <span className="tag">
          {materials.filter((item) => item.kind === 'story').length} 套剧情 · {materials.filter((item) => item.kind === 'image').length}{' '}
          份角色参考图
        </span>
      </header>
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
      <div className="segments" aria-label="资料分类">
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
      <div className="material-grid">
        {materials
          .filter((item) => kind === 'all' || item.kind === kind)
          .map((item, index) => (
            <button key={item.id} className={'material-card card ' + item.kind} onClick={() => setSelected(item.id)}>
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
                  <code>{item.version}</code>
                  <span>查看{item.kind === 'image' ? '参考图' : '全文'}</span>
                </footer>
              </div>
            </button>
          ))}
      </div>
    </div>
  );
}
