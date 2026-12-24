import React, { useEffect, useMemo, useRef, useState } from 'react';
import { FISHING_PROJECT_ID } from '../../../../packages/contracts/src/project-library.js';
import {
  applyChanges,
  looks,
  storyGroup,
  defaultLook,
  type Look,
  storyboard,
  storyOptions,
  updateStoryOption,
  type DraftChanges,
  type RemixId,
  type Scene,
} from '../../../../packages/contracts/src/fishing-remix.js';
import type { EpisodeView, FishingBrief } from '../../../../packages/contracts/src/episodes.js';
import { references, ReferenceBreakdown } from './FishingPicks.js';
import type { NewFishingEpisode } from './FishingStudio.js';
import { Icon, type Material } from './ui.js';

type Shared = { id: RemixId; onClose: () => void; reference?: boolean };
type Props = Shared &
  (
    | { mode: 'draft'; episodes: EpisodeView[]; busy: boolean; error: string; onCreate: (value: NewFishingEpisode) => void }
    | { mode: 'config'; source: string; onSave: (text: string, note: string) => Promise<void> }
  );

function SceneFields({ scene, n, onChange }: { scene: Scene; n: number; onChange: (v: Partial<Scene>) => void }) {
  return (
    <div className="rx-scene-fields">
      <div className="rx-edit-pair">
        <label>
          镜头名
          <input aria-label={'镜头名 ' + n} value={scene.title} maxLength={40} onChange={(e) => onChange({ title: e.target.value })} />
        </label>
        <label>
          秒数
          <input
            aria-label={'秒数 ' + n}
            type="number"
            min={2}
            max={45}
            value={scene.seconds || ''}
            onChange={(e) => onChange({ seconds: Number(e.target.value) })}
          />
        </label>
      </div>
      <label>
        画面与动作
        <textarea
          aria-label={'画面与动作 ' + n}
          rows={3}
          maxLength={900}
          value={scene.action}
          onChange={(e) => onChange({ action: e.target.value })}
        />
      </label>
      <div className="rx-edit-pair rx-voice">
        <label>
          谁说
          <input
            aria-label={'说话人 ' + n}
            value={scene.speaker}
            placeholder="留空为画外音"
            maxLength={32}
            onChange={(e) => onChange({ speaker: e.target.value })}
          />
        </label>
        <label>
          台词
          <input
            aria-label={'台词 ' + n}
            placeholder="留空则无对白"
            value={scene.line}
            maxLength={120}
            onChange={(e) => onChange({ line: e.target.value })}
          />
        </label>
      </div>
      <label>
        音乐与音效
        <input aria-label={'音效 ' + n} value={scene.sound} maxLength={240} onChange={(e) => onChange({ sound: e.target.value })} />
      </label>
    </div>
  );
}
export function FishingRemix(props: Props) {
  const { id, onClose } = props;
  const dialog = useRef<HTMLDialogElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const [source, setSource] = useState(props.mode === 'config' ? props.source : '');
  const [failure, setFailure] = useState('');
  const [confirm, setConfirm] = useState(false);
  const [saving, setSaving] = useState(false);
  const [index, setIndex] = useState(0);
  const [edit, setEdit] = useState<number | null>(null);
  const [tab, setTab] = useState<'reference' | 'draft' | 'script'>(props.reference && id !== 'fish-king' ? 'reference' : 'draft');
  const [series, setSeries] = useState<'standalone' | 'serial'>(id === 'fish-king' ? 'serial' : 'standalone');
  const [ending, setEnding] = useState<FishingBrief['ending']>('story');
  const [versions, setVersions] = useState<Record<number, DraftChanges>>({});
  const variants = useMemo(() => storyOptions(source), [source]);
  const active = variants[index];
  const changes = versions[index] ?? {};
  const config = props.mode === 'config';
  const busy = saving || (props.mode === 'draft' && props.busy);
  const data = id === 'fish-king' ? { short: '追钓断竿王', type: '系列单元剧' } : references[id];
  const modified = Object.keys(versions).length > 0;
  const close = () => {
    if (busy) return;
    if (modified) setConfirm(true);
    else onClose();
  };
  useEffect(() => {
    const current = dialog.current!;
    current.showModal();
    return () => current.close();
  }, []);
  useEffect(() => {
    let live = true;
    if (!config)
      window.lumi
        .call('material', { id, projectId: FISHING_PROJECT_ID })
        .then((v: Material) => {
          if (!live) return;
          if (v.text?.trim()) setSource(v.text);
          else setFailure('这套模板没有内容，请在「剧情与资料」里检查。');
        })
        .catch(() => {
          if (live) setFailure('无法读取钓鱼模板，请在「剧情与资料」里检查。');
        });
    return () => {
      live = false;
    };
  }, [config, id]);
  useEffect(() => {
    content.current?.scrollTo(0, 0);
  }, [tab, index]);
  useEffect(() => {
    if (edit !== null) content.current?.querySelector('.rx-open-scene')?.scrollIntoView({ block: 'nearest' });
  }, [edit]);
  const change = (next: DraftChanges) => {
    setConfirm(false);
    setFailure('');
    setVersions((old) => ({ ...old, [index]: { ...old[index], ...next } }));
  };
  const reset = () => {
    setVersions((old) => {
      const next = { ...old };
      delete next[index];
      return next;
    });
    setEdit(null);
    setFailure('');
    setConfirm(false);
  };
  const story = active ? applyChanges(active, changes) : undefined;
  const look = story?.look ?? defaultLook(id);
  const frame = story?.frame ?? (['fish-king', 'fish-launch', 'fish-miracle', 'fish-test'].includes(id) ? '9:16' : '16:9');
  const plan = story ? storyboard(story, ending, look, frame) : undefined;
  const isDuplicate = props.mode === 'draft' && props.episodes.some((e) => e.title.trim() === story?.title.trim());
  const blocked = !story || !plan || plan.invalid || !!busy || !!(config && !modified);
  async function save() {
    if (blocked || !story || !plan) return;
    if (props.mode === 'config') {
      try {
        setSaving(true);
        let result = source;
        for (const [key, mod] of Object.entries(versions)) {
          const which = Number(key);
          const item = applyChanges(variants[which]!, mod);
          if (
            item.fields.some(
              (f) => !item.scenes.some((s) => s.action.includes(f.value) || s.line.includes(f.value) || s.sound.includes(f.value)),
            )
          )
            throw Error('「' + item.name + '」的替换项没有出现在镜头里，请核对后再存。');
          result = updateStoryOption(result, which, item);
        }
        await props.onSave(
          result,
          '修改《' +
            data.short +
            '》模板　' +
            Object.keys(versions)
              .map((k) => variants[Number(k)]?.name)
              .join('、'),
        );
      } catch (e) {
        setFailure(e instanceof Error ? e.message : String(e));
      } finally {
        setSaving(false);
      }
      return;
    }
    props.onCreate({
      title: story.title.trim(),
      storyId: id,
      seriesMode: series,
      ending,
      openingLine: (changes.scenes?.[0]?.action ? plan.timeline[0]?.action : story.intro || plan.timeline[0]?.action)?.slice(0, 240) ?? '',
      summary: (ending === 'gameplay'
        ? '实机衔接　' + story.transition
        : (changes.scenes?.[story.scenes.length - 1]?.action ?? story.ending)
      ).slice(0, 400),
      shots: plan.shots,
      subtitles: plan.subtitles,
      scriptText: plan.scriptText,
      transition: ending === 'gameplay' ? story.transition : '',
      next: '',
      tags: (storyGroup(id).name + '、' + data.type + '、' + story.name + '、' + looks[look][0]).slice(0, 100),
    });
  }
  return (
    <dialog
      ref={dialog}
      className={'rx-editor ' + id}
      aria-label={config ? '修改剧情模板' : '写新故事'}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
    >
      <header className="rx-editor-head">
        <h2>
          {config ? '修改模板' : '写新故事'}
          <span> / </span>《{data.short}》{data.type}
        </h2>
        <nav aria-label="查看内容">
          <button type="button" aria-pressed={tab === 'draft'} onClick={() => setTab('draft')}>
            {config ? '默认分镜' : '新故事分镜'}
          </button>
          <button type="button" aria-pressed={tab === 'script'} onClick={() => setTab('script')}>
            连起来读
          </button>
          {id !== 'fish-king' && (
            <button type="button" aria-pressed={tab === 'reference'} onClick={() => setTab('reference')}>
              原片拆解
            </button>
          )}
        </nav>
        <button className="icon-button" aria-label="关闭故事编辑器" onClick={close} disabled={busy}>
          <Icon name="close" />
        </button>
      </header>
      {tab === 'reference' && id !== 'fish-king' ? (
        <ReferenceBreakdown id={id} />
      ) : !story || !active || !plan ? (
        <p className="rx-wait">{failure || '正在读取本机剧情…'}</p>
      ) : (
        <div className="rx-split">
          <div className="rx-options">
            <fieldset>
              <legend>{storyGroup(id).key === 'fish' ? '这次玩什么梗' : '挑一个故事'}</legend>
              <div className="rx-variants">
                {variants.map((v, i) => (
                  <button
                    key={i}
                    type="button"
                    aria-pressed={index === i}
                    onClick={() => {
                      setIndex(i);
                      setEdit(null);
                      setConfirm(false);
                      setFailure('');
                    }}
                  >
                    {v.name}
                    {versions[i] && i !== index ? ' ·' : ''}
                  </button>
                ))}
              </div>
            </fieldset>
            <div className="rx-joke">
              <b>笑点</b>
              {story.joke}
            </div>
            <label>
              片名
              <input aria-label="片名" value={story.title} maxLength={80} onChange={(e) => change({ title: e.target.value })} />
            </label>
            {story.fields.length > 0 && (
              <fieldset className={'rx-variables' + (story.name === '自填新梗' ? ' rx-custom-joke' : '')}>
                <legend>
                  {story.name === '自填新梗' ? '写出你的梗' : '换掉这些细节'} <span>全片同步</span>
                </legend>
                {story.fields.map((field, i) => (
                  <label key={i}>
                    {field.label}
                    {story.name === '自填新梗' ? (
                      <textarea
                        rows={i === 3 ? 3 : i === 2 ? 2 : 1}
                        value={changes.fields?.[i] ?? field.value}
                        maxLength={40}
                        placeholder={active.fields[i]!.value}
                        onChange={(e) => {
                          const fields = active.fields.map((f, j) => changes.fields?.[j] ?? f.value);
                          fields[i] = e.target.value.replace(/[\r\n｜]/g, ' ');
                          change({ fields });
                        }}
                      />
                    ) : (
                      <input
                        value={changes.fields?.[i] ?? field.value}
                        maxLength={40}
                        placeholder={active.fields[i]!.value}
                        onChange={(e) => {
                          const fields = active.fields.map((f, j) => changes.fields?.[j] ?? f.value);
                          fields[i] = e.target.value;
                          change({ fields });
                        }}
                      />
                    )}
                  </label>
                ))}
              </fieldset>
            )}
            <fieldset>
              <legend>
                画风 <span>不改剧情</span>
              </legend>
              <div className="rx-variants">
                {(Object.keys(looks) as Look[]).map((v) => (
                  <button key={v} aria-pressed={look === v} onClick={() => change({ look: v })}>
                    {looks[v][0]}
                  </button>
                ))}
              </div>
            </fieldset>
            <div className="rx-select-row">
              <label>
                画幅
                <select aria-label="画幅" value={frame} onChange={(e) => change({ frame: e.target.value as typeof frame })}>
                  <option value="9:16">竖屏 9:16</option>
                  <option value="16:9">横屏 16:9</option>
                </select>
              </label>
              {!config && (
                <label>
                  形式
                  <select aria-label="故事形式" value={series} onChange={(e) => setSeries(e.target.value as typeof series)}>
                    <option value="standalone">独立短片</option>
                    <option value="serial">系列连载</option>
                  </select>
                </label>
              )}
            </div>
            <fieldset>
              <legend>怎么结尾</legend>
              <div className="rx-variants">
                <button
                  aria-pressed={ending === 'story'}
                  onClick={() => {
                    setEnding('story');
                    setEdit(null);
                  }}
                >
                  剧情收尾
                </button>
                <button
                  aria-pressed={ending === 'gameplay'}
                  onClick={() => {
                    setEnding('gameplay');
                    setEdit(null);
                  }}
                >
                  接游戏实机
                </button>
              </div>
            </fieldset>
            {ending === 'gameplay' && (
              <label>
                实机剪辑说明
                <textarea
                  aria-label="实机剪辑说明"
                  rows={4}
                  value={story.transition}
                  maxLength={500}
                  onChange={(e) => change({ transition: e.target.value })}
                />
              </label>
            )}
            <details className="rx-style">
              <summary>角色与场景要求</summary>
              <textarea
                aria-label="画风与角色"
                value={story.style}
                rows={4}
                maxLength={600}
                onChange={(e) => change({ style: e.target.value })}
              />
            </details>
            {versions[index] && (
              <button type="button" onClick={reset} className="rx-link">
                <Icon name="refresh" size={14} />
                还原这个故事
              </button>
            )}
          </div>
          <div className="rx-board">
            <div className="rx-board-title">
              <h3>{tab === 'draft' ? '分镜预览' : '完整剧本'}</h3>
              <div>
                {looks[look][0]}　{plan.shots.length} 镜　{plan.duration} 秒{ending === 'gameplay' ? ' + 实机' : ''}　
                {plan.subtitles.length ? plan.subtitles.length + ' 句台词' : '无对白'}　{frame}
              </div>
            </div>
            <div className="rx-timeline" ref={content}>
              {tab === 'script' ? (
                <div className="rx-read">
                  <h3>{story.title}</h3>
                  <p>
                    {looks[look][1]} {story.style.replace(/写实真人喜剧|写实运动喜剧|写实荒诞公路片|写实表情喜剧/g, '喜剧')}
                  </p>
                  {plan.timeline.map((s, i) => (
                    <div key={i}>
                      <p>{s.action}</p>
                      {s.line && (
                        <blockquote>
                          {s.speaker || '画外音'}　「{s.line}」
                        </blockquote>
                      )}
                      {s.sound && <small>{s.sound}</small>}
                    </div>
                  ))}
                </div>
              ) : (
                plan.timeline.map((s, i) => (
                  <article className={edit === i ? 'rx-open-scene' : ''} key={i}>
                    <div className="rx-time">
                      <b>{String(i + 1).padStart(2, '0')}</b>
                      <span>
                        {s.start}–{s.end} 秒
                      </span>
                    </div>
                    {edit !== i ? (
                      <button className="rx-action" aria-label={'修改第 ' + (i + 1) + ' 镜'} onClick={() => setEdit(i)}>
                        <strong>
                          {s.title}
                          <Icon name="edit" size={14} />
                        </strong>
                        <p>{s.action}</p>
                        {s.line && (
                          <blockquote>
                            {s.speaker || '画外音'}　「{s.line}」
                          </blockquote>
                        )}
                        {s.sound && <small>{s.sound}</small>}
                      </button>
                    ) : (
                      <div>
                        <SceneFields
                          n={i + 1}
                          scene={s}
                          onChange={(next) => change({ scenes: { ...changes.scenes, [i]: { ...changes.scenes?.[i], ...next } } })}
                        />
                        <div className="rx-actions">
                          <button
                            className="rx-link"
                            onClick={() => {
                              const next = { ...changes.scenes };
                              delete next[i];
                              change({ scenes: next });
                              setEdit(null);
                            }}
                          >
                            还原这镜
                          </button>
                          <button className="rx-btn" onClick={() => setEdit(null)}>
                            完成修改
                          </button>
                        </div>
                      </div>
                    )}
                  </article>
                ))
              )}
              {ending === 'gameplay' && (
                <div className="rx-handoff">
                  <strong>接实机 · 另剪</strong>
                  <p>{story.transition}</p>录屏不计入 AI 分镜和时长。
                </div>
              )}
            </div>
          </div>
        </div>
      )}
      {confirm ? (
        <footer className="rx-editor-foot">
          <span>改动还没有保存。</span>
          <button className="rx-btn" onClick={onClose}>
            放弃修改
          </button>
          <button className="rx-btn rx-gold" onClick={() => setConfirm(false)}>
            继续修改
          </button>
        </footer>
      ) : (
        <footer className="rx-editor-foot">
          {tab === 'reference' ? (
            <>
              <span>原片仅供对照。点击每一段查看对应的拍法。</span>
              <button className="rx-btn rx-gold" onClick={() => setTab('draft')}>
                {config ? '回到模板' : '用这套写新故事'}
                <Icon name="chevron" size={15} />
              </button>
            </>
          ) : (
            <>
              <span role="status">
                {failure ||
                  (props.mode === 'draft' && props.error) ||
                  (plan?.invalid
                    ? '请核对片名、画面和每镜时长（2–45 秒），以及实机说明。'
                    : isDuplicate
                      ? '已有同名分集。继续会另存一集，原稿保留。'
                      : config
                        ? '修改会应用到今后的草稿，已建分集保持原样。'
                        : '只保存当前故事和分镜，不报价、不生成视频。')}
              </span>
              <button type="button" className="rx-btn" onClick={close} disabled={busy}>
                取消
              </button>
              <button type="button" className="rx-btn rx-gold" onClick={() => void save()} disabled={blocked}>
                {busy ? '保存中…' : config ? '保存模板' : isDuplicate ? '另存为新分集' : '保存为分镜草稿'}
              </button>
            </>
          )}
        </footer>
      )}
    </dialog>
  );
}
