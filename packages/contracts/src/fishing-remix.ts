import { fishingExample, type ExampleShot } from './fishing-examples.js';
import type { EpisodeSubtitleLine, FishingBrief } from './episodes.js';

export const storyGroups = [
  { key: 'show', name: 'AI 整活剧情', description: '谁接招，出什么事，最后怎么收场？', ids: ['fish-launch', 'fish-miracle'] },
  {
    key: 'twist',
    name: '荒诞脑洞反转',
    description: '先让人信一句话，再用这一竿把它变成真的。',
    ids: ['fish-weigh', 'fish-plug', 'fish-hard'],
  },
  {
    key: 'fish',
    name: '鱼拟人搞笑',
    description: '挑一个生活梗，让鱼认真演，最后再翻一次。',
    ids: ['fish-test', 'fish-school', 'fish-deal'],
  },
] as const;
export type ReferenceId = (typeof storyGroups)[number]['ids'][number];
export type RemixId = ReferenceId | 'fish-king';
export function isRemix(id?: string | null): id is RemixId {
  return id === 'fish-king' || storyGroups.some((group) => group.ids.some((x) => x === id));
}
export function storyGroup(id: RemixId) {
  if (id === 'fish-king') return storyGroups[0];
  return storyGroups.find((g) => g.ids.some((x) => x === id))!;
}
export const looks = {
  real: ['写实实拍', '真实摄影质感，水下自然散射光，保留鱼鳞与鳍的真实结构。人物按真人比例表演，拟人靠眼神、停顿和声音。'],
  comic: ['夸张漫画', '明亮的二维彩漫，粗轮廓、速度线与夸张表情。动作峰值停一拍，保持分镜和角色配色，不画文字气泡。'],
  animation: ['3D 动画', '立体动画电影质感，圆润造型，鳍尾柔韧，清晰的水下体积光。先蓄力再回弹，表情夸张但不改变角色数量。'],
} as const;
export type Look = keyof typeof looks;
export function defaultLook(id: RemixId): Look {
  return id === 'fish-school' || id === 'fish-deal' ? 'comic' : 'real';
}
export type Scene = {
  seconds: number;
  title: string;
  action: string;
  sound: string;
  speaker: string;
  line: string;
  storyOnly: boolean;
};
export type StoryOption = {
  name: string;
  joke: string;
  look: Look | null;
  frame: '9:16' | '16:9' | null;
  title: string;
  intro: string;
  ending: string;
  style: string;
  transition: string;
  fields: { label: string; value: string }[];
  scenes: Scene[];
  invalid: boolean;
};

// The user's current material, including any project-specific overrides, is the source of truth.
export function storyOptions(text: string): StoryOption[] {
  if (!text.trim()) return [];
  return text.split(/^## 备选故事｜/m).map((part) => {
    const rows = part.split(/\r?\n/).map((s) =>
      s
        .trim()
        .replace(/^[-*]\s*/, '')
        .split('｜')
        .map((x) => x.trim()),
    );
    const data = (key: string) => rows.find(([k]) => k === key)?.[1] ?? '';
    const story = fishingExample(part, 'story');
    const common = fishingExample(part, 'gameplay').shots.length;
    const fields = rows.filter(([kind]) => kind === '可改').map(([, label, value]) => ({ label: label ?? '', value: value ?? '' }));
    const scenes = story.shots.map((s, i) => {
      const sound = rows.find(([k, n]) => k === '声音' && n === String(i + 1));
      const words = rows.find(([k, n]) => k === '对白' && n === String(i + 1));
      return {
        seconds: s.durationSeconds,
        title: s.title,
        action: s.prompt,
        sound: sound?.[2] ?? '',
        speaker: words?.[2] ?? '',
        line: words?.[3] ?? '',
        storyOnly: i >= common,
      };
    });
    const order = rows.filter(([k]) => k === '共用' || k === '剧情');
    const invalid =
      story.invalid ||
      !common ||
      !story.sample ||
      !story.shots.length ||
      order.some(([k], i) => (k === '剧情') !== i >= common) ||
      fields.length > 12 ||
      fields.some((f) => !f.label || !f.value || f.value.length > 40) ||
      new Set(fields.map((f) => f.value)).size !== fields.length ||
      rows.some(
        ([k, n, ...items]) =>
          (k === '对白' || k === '声音') &&
          (!Number.isInteger(Number(n)) || Number(n) < 1 || Number(n) > scenes.length || items.length !== (k === '对白' ? 2 : 1)),
      );
    const look = Object.hasOwn(looks, data('画风')) ? (data('画风') as Look) : null;
    const frame = data('画幅') === '16:9' ? '16:9' : data('画幅') === '9:16' ? '9:16' : null;
    return {
      look,
      frame,
      name: data('选题') || story.sample,
      joke: data('梗') || story.turn,
      title: story.sample,
      intro: story.hook,
      ending: story.turn,
      style: data('风格'),
      transition: data('实机衔接'),
      fields,
      scenes,
      invalid,
    };
  });
}

export type DraftChanges = {
  title?: string;
  joke?: string;
  look?: Look;
  frame?: '9:16' | '16:9';
  fields?: string[];
  scenes?: Record<number, Partial<Scene>>;
  transition?: string;
  style?: string;
};
export function applyChanges(base: StoryOption, changes: DraftChanges): StoryOption {
  const fields = base.fields.map((f, i) => ({ ...f, value: changes.fields?.[i]?.trim() || f.value }));
  const swaps = new Map(base.fields.filter((f) => f.value).map((f) => [f.value, fields[base.fields.indexOf(f)]!.value]));
  const escaped = Array.from(swaps.keys())
    .sort((a, b) => b.length - a.length)
    .map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  const pattern = escaped.length ? new RegExp(escaped.join('|'), 'g') : null;
  const swap = (s: string) => (pattern ? s.replace(pattern, (v) => swaps.get(v) ?? v) : s);
  const scenes = base.scenes.map((s, i) => {
    const curr = { ...s, ...changes.scenes?.[i] };
    return {
      ...curr,
      title: swap(curr.title),
      action: swap(curr.action),
      sound: swap(curr.sound),
      speaker: swap(curr.speaker),
      line: swap(curr.line),
    };
  });
  return {
    ...base,
    look: changes.look ?? base.look,
    frame: changes.frame ?? base.frame,
    fields,
    scenes,
    joke: swap(changes.joke ?? base.joke),
    title: changes.title ?? swap(base.title),
    intro: swap(base.intro),
    ending: swap(base.ending),
    style: swap(changes.style ?? base.style),
    transition: swap(changes.transition ?? base.transition),
  };
}

export function storyboard(story: StoryOption, ending: FishingBrief['ending'], look?: Look, frame: '9:16' | '16:9' = '9:16') {
  const art = look ? looks[look][1] : '';
  const lookText = art
    ? story.style.replace(/写实真人喜剧|写实运动喜剧|写实荒诞公路片|写实表情喜剧|写实喜剧|彩漫风格/g, '喜剧')
    : story.style;
  let start = 0;
  const lines: string[] = [];
  const shots: ExampleShot[] = [];
  const subtitles: EpisodeSubtitleLine[] = [];
  const timeline = story.scenes
    .filter((s) => !s.storyOnly || ending === 'story')
    .map((s, i) => {
      const no = i + 1;
      const end = start + s.seconds;
      const dialogue = s.line.trim() ? (s.speaker.trim() || '画外音') + '「' + s.line.trim() + '」' : '';
      if (dialogue)
        subtitles.push({
          id: 'line-' + no,
          startSec: start,
          endSec: end,
          text: s.line.trim(),
          speaker: s.speaker.trim() || '画外音',
          style: 'normal',
        });
      const prompt = [
        (frame === '9:16' ? '竖屏 9:16。' : '横屏 16:9。') + art + lookText.trim(),
        s.action.trim(),
        dialogue ? '对白仅限 ' + dialogue : '无对白。',
        s.sound.trim() ? '声音　' + s.sound.trim() : '',
        '画面不加字幕、水印、游戏界面或额外标识。',
      ]
        .filter(Boolean)
        .join('\n');
      shots.push({ id: 'scene-' + no, shotNo: no, title: s.title.trim(), prompt, durationSeconds: s.seconds, aspectRatio: frame });
      lines.push(
        [
          '【' + String(no).padStart(2, '0') + '  ' + s.title.trim() + '  ' + start + '–' + end + ' 秒】',
          s.action.trim(),
          dialogue,
          s.sound.trim() ? '声音　' + s.sound.trim() : '',
        ]
          .filter(Boolean)
          .join('\n'),
      );
      const row = { ...s, start, end };
      start = end;
      return row;
    });
  const scriptText = lines.join('\n\n');
  const invalid =
    story.invalid ||
    !story.title.trim() ||
    story.title.trim().length > 80 ||
    !timeline.length ||
    start > 600 ||
    scriptText.length > 24000 ||
    (ending === 'gameplay' && (!story.transition.trim() || story.transition.length > 500)) ||
    timeline.some((s) => !Number.isInteger(s.seconds) || s.seconds < 2 || s.seconds > 45 || s.speaker.length > 32 || s.line.length > 120) ||
    shots.some((s) => !s.title || !s.prompt || s.prompt.length > 12000 || s.title.length > 40) ||
    timeline.some((s) => !s.action.trim());
  return { timeline, duration: start, shots, subtitles, scriptText, invalid };
}

// Replace only the selected example. Keep the guide, other variants and free-form notes.
export function updateStoryOption(source: string, index: number, story: StoryOption) {
  const parts = source.split(/(?=^## 备选故事｜)/m);
  const part = parts[index];
  if (!part || storyboard(story, 'story').invalid || storyboard(story, 'gameplay').invalid) throw Error('请补齐分镜、片名和实机衔接说明。');
  const clean = (s: string) => s.trim().replace(/[｜\r\n]/g, ' ');
  const fixed: Record<string, string> = {
    示例名: story.title,
    开场: story.intro,
    揭晓: story.ending,
    风格: story.style,
    实机衔接: story.transition,
    选题: story.name,
    梗: story.joke,
  };
  let shot = 0,
    field = 0;
  const updated = part
    .split(/\r?\n/)
    .flatMap((line) => {
      const [key] = line
        .trim()
        .replace(/^[-*]\s*/, '')
        .split('｜');
      if (!key || !line.includes('｜')) return [line];
      if (key === '画幅' || key === '画风') return [];
      if (key === '选题')
        return [line, ...(story.look ? ['- 画风｜' + story.look] : []), ...(story.frame ? ['- 画幅｜' + story.frame] : [])];
      if (Object.hasOwn(fixed, key)) return ['- ' + key + '｜' + clean(fixed[key]!)];
      if (key === '可改') {
        const f = story.fields[field++];
        return f ? ['- 可改｜' + clean(f.label) + '｜' + clean(f.value)] : [line];
      }
      if (key === '声音' || key === '对白') return [];
      if (key !== '共用' && key !== '剧情') return [line];
      const s = story.scenes[shot++];
      if (!s) throw Error('镜头编号不一致，请核对模板。');
      return [
        '- ' + key + '｜' + s.seconds + '｜' + clean(s.title) + '｜' + clean(s.action),
        '- 声音｜' + shot + '｜' + clean(s.sound),
        ...(s.line.trim() ? ['- 对白｜' + shot + '｜' + clean(s.speaker || '画外音') + '｜' + clean(s.line)] : []),
      ];
    })
    .join('\n');
  parts[index] = updated;
  const next = parts.join('');
  const check = storyOptions(next)[index];
  if (!check || check.invalid || check.scenes.length !== story.scenes.length) throw Error('改动会破坏分镜格式。请检查替换项是否重复。');
  return next;
}

/** Only reference-based profiles have source clips. Preserve old clip ids on saved episodes. */
export const fishingProfiles = [
  { id: 'fish-king', references: [], style: '写实奇幻系列', examples: '鱼获换竿、悬赏加码、身份反转' },
  { id: 'fish-launch', references: ['fish-launch'], style: '写实奇幻游戏广告', examples: '《疯狂水世界》海上奇观 · 钓鱼改编《启动》' },
  { id: 'fish-miracle', references: ['fish-miracle'], style: '以歌带画', examples: '《烂奇迹》' },
  { id: 'fish-weigh', references: ['fish-weigh', 'fish-plug', 'fish-hard'], style: '写实奇观', examples: '反钓人、湖底塞子、潜水艇' },
  { id: 'fish-test', references: ['fish-test'], style: '水下写实', examples: '两条鱼测偏爱' },
  { id: 'fish-school', references: ['fish-school', 'fish-deal'], style: '二维彩漫', examples: '全校请假、反收摊位费' },
] as const;
