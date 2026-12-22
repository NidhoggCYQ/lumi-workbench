import type { EpisodeShot, FishingBrief } from './episodes.js';

export type ExampleShot = Pick<EpisodeShot, 'id' | 'shotNo' | 'title' | 'prompt' | 'durationSeconds' | 'aspectRatio'>;

// Read the current, project-scoped Markdown override. Only these two explicit row kinds may create AI shots.
export function fishingExample(source: string, ending: FishingBrief['ending']) {
  const lines = (source.split(/^## 备选故事｜/m)[0] ?? '').split(/\r?\n/).map((line) =>
    line
      .trim()
      .replace(/^[-*]\s*/, '')
      .split('｜')
      .map((part) => part.trim()),
  );
  const field = (name: string, max: number) => (lines.find((row) => row[0] === name)?.[1] ?? '').slice(0, max);
  const shots: ExampleShot[] = [];
  let invalid = false;
  for (const [kind, sec, title, prompt, ...other] of lines) {
    if (kind !== '共用' && !(kind === '剧情' && ending === 'story')) continue;
    const durationSeconds = Number(sec);
    if (
      other.length ||
      !title ||
      title.length > 40 ||
      !prompt ||
      prompt.length > 12000 ||
      !Number.isInteger(durationSeconds) ||
      durationSeconds < 2 ||
      durationSeconds > 45 ||
      shots.length >= 20
    ) {
      invalid = true;
      break;
    }
    shots.push({ id: 'sample-' + (shots.length + 1), shotNo: shots.length + 1, title, prompt, durationSeconds, aspectRatio: '9:16' });
  }
  const transition = ending === 'gameplay' ? field('实机衔接', 500) : '';
  const script = shots.map((s) => '【' + s.shotNo + ' · ' + s.title + ' · ' + s.durationSeconds + ' 秒】\n' + s.prompt).join('\n\n');
  if (script.length > 24000) invalid = true;
  return {
    sample: field('示例名', 80),
    hook: field('开场', 240),
    turn: field('揭晓', 400),
    next: field('后续线索', 500),
    transition,
    invalid,
    script: invalid ? '' : script,
    shots: invalid ? [] : shots,
  };
}
