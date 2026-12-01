import path from 'node:path';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { FANYING_PROJECT_ID, projectRoles, stories } from '../../../packages/contracts/src/project-library.js';

type Entry = { id: string; title: string; summary: string; file: string; kind: 'story' | 'image' | 'rules'; preview?: string };

const rules = [
  { id: 'baseline-rules', title: '基础制作与规则绑定', file: '基础制作与规则绑定.md', summary: '角色引用、制作分支与验收要求。' },
  { id: 'rule-workflow', title: 'AI制作工作流', file: '../rules/AI制作工作流.md', summary: '从需求确认到交付。' },
  { id: 'rule-production', title: '制作要求', file: '../rules/制作要求.md', summary: '角色、提示词、自查与交付要求。' },
  { id: 'rule-storage', title: '存放要求', file: '../rules/存放要求.md', summary: '视频目录、序号、版本、原片与废片。' },
  { id: 'rule-analysis', title: '数据分析要求', file: '../rules/数据分析要求.md', summary: '分析资料存放与处理。' },
];
const fanRules = new Set(['baseline-rules', 'rule-workflow', 'rule-production']);

export function materialLibrary(sourceRoot: string) {
  const manifest = JSON.parse(readFileSync(path.join(sourceRoot, 'build/materials-manifest.json'), 'utf8')) as {
    files: { path: string; sha256: string; bytes: number }[];
  };
  const entries = new Map(manifest.files.map((entry) => [entry.path, entry]));
  function catalog(projectId?: string): Entry[] {
    const fan = projectId === FANYING_PROJECT_ID;
    const base = fan ? 'fanying/' : '';
    return [
      ...stories.map((story): Entry => ({ ...story, kind: 'story', file: base + 'stories/' + story.id + '.md' })),
      ...projectRoles(projectId).map((role): Entry => ({ ...role, kind: 'image', summary: '项目角色参考图。' })),
      ...rules.map((rule): Entry => ({
        ...rule,
        kind: 'rules',
        file: fan && fanRules.has(rule.id) ? base + path.posix.basename(rule.file) : rule.file,
      })),
    ];
  }
  function metadata(item: Entry) {
    const relative = path.posix.normalize('resources/materials/' + item.file);
    const expected = entries.get(relative);
    if (!expected) throw new Error('MATERIAL_INTEGRITY_MISMATCH');
    return {
      id: item.id,
      title: item.title,
      kind: item.kind,
      summary: item.summary,
      preview: item.preview,
      bytes: expected.bytes,
      sha256: expected.sha256,
      version: expected.sha256.slice(0, 12),
      channelBound: false,
    };
  }
  function find(id: unknown, projectId?: string) {
    const item = catalog(projectId).find((item) => item.id === id);
    if (!item) throw new Error('MATERIAL_NOT_FOUND');
    return item;
  }
  function read(item: Entry) {
    const summary = metadata(item);
    const bytes = readFileSync(path.join(sourceRoot, 'resources/materials', item.file));
    if (summary.sha256 !== createHash('sha256').update(bytes).digest('hex')) throw new Error('MATERIAL_INTEGRITY_MISMATCH');
    return { summary, bytes };
  }
  return {
    list: (projectId?: string) => catalog(projectId).map((item) => read(item).summary),
    get: (id: unknown, projectId?: string) => {
      const { summary, bytes } = read(find(id, projectId));
      return { ...summary, text: summary.kind === 'image' ? null : bytes.toString('utf8') };
    },
    reference: (id: unknown, projectId: string) => {
      const item = find(id, projectId);
      if (item.kind !== 'image') throw new Error('MATERIAL_NOT_FOUND');
      const { summary, bytes } = read(item);
      const mime = item.file.endsWith('.png') ? ('image/png' as const) : ('image/jpeg' as const);
      return { mime, bytes, sha256: summary.sha256 };
    },
  };
}
