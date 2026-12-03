import path from 'node:path';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { FANYING_PROJECT_ID, GUGA_PROJECT_ID, projectRoles, stories } from '../../../packages/contracts/src/project-library.js';

type Entry = {
  id: string;
  title: string;
  summary: string;
  file: string;
  kind: 'story' | 'image' | 'rules';
  preview?: string;
  usageNote?: string;
};

export type MaterialOverrideRow = {
  projectId: string;
  materialId: string;
  text: string;
  updatedAt: number;
};

const rules = [
  { id: 'baseline-rules', title: '基础制作与规则绑定', file: '基础制作与规则绑定.md', summary: '角色引用、制作分支与验收要求。' },
  { id: 'rule-workflow', title: 'AI制作工作流', file: '../rules/AI制作工作流.md', summary: '从需求确认到交付。' },
  { id: 'rule-production', title: '制作要求', file: '../rules/制作要求.md', summary: '角色、提示词、自查与交付要求。' },
  { id: 'rule-storage', title: '存放要求', file: '../rules/存放要求.md', summary: '视频目录、序号、版本、原片与废片。' },
  { id: 'rule-analysis', title: '数据分析要求', file: '../rules/数据分析要求.md', summary: '分析资料存放与处理。' },
];
const fanRules = new Set(['baseline-rules', 'rule-workflow', 'rule-production']);
const promptRule = { id: 'rule-video-prompt', title: '视频提示词编写规范', kind: 'rules' } as const;
const legacyUsage = '这里保留旧版规则原文。制作时以当前项目、所选剧情和工作台现有通道为准。旧工具命令和页面路径用于查阅。';

export function materialLibrary(sourceRoot: string) {
  const manifest = JSON.parse(readFileSync(path.join(sourceRoot, 'build/materials-manifest.json'), 'utf8')) as {
    files: { path: string; sha256: string; bytes: number }[];
  };
  const entries = new Map(manifest.files.map((entry) => [entry.path, entry]));
  const overrides = new Map<string, { text: string; updatedAt: number }>();

  const overrideKey = (projectId: string, id: string) => projectId + ':' + id;

  function catalog(projectId = GUGA_PROJECT_ID): Entry[] {
    const fan = projectId === FANYING_PROJECT_ID;
    const guga = projectId === GUGA_PROJECT_ID;
    const base = fan ? 'fanying/' : '';
    return [
      ...stories.map((story): Entry => ({ ...story, kind: 'story', file: base + 'stories/' + story.id + '.md' })),
      ...projectRoles(projectId).map((role): Entry => ({ ...role, kind: 'image', summary: '项目角色参考图。' })),
      ...rules.flatMap((rule): Entry[] => {
        if (rule.id !== 'rule-production') {
          return [{ ...rule, kind: 'rules', file: fan && fanRules.has(rule.id) ? base + path.posix.basename(rule.file) : rule.file }];
        }
        const production: Entry = guga
          ? { ...rule, kind: 'rules', file: 'guga/制作要求.md', summary: '咕嘎噜咪旧版制作要求原文。', usageNote: legacyUsage }
          : { ...rule, kind: 'rules', file: fan ? 'fanying/制作要求.md' : rule.file };
        if (guga)
          return [
            { ...promptRule, file: 'guga/视频提示词编写规范.md', summary: '咕嘎噜咪旧版提示词编写规范原文。', usageNote: legacyUsage },
            production,
          ];
        if (fan)
          return [
            { ...promptRule, file: 'fanying/视频提示词编写规范.md', summary: '凡应角色引用、连续动作写法与提示词自查。' },
            production,
          ];
        return [production];
      }),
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
      usageNote: item.usageNote,
      bytes: expected.bytes,
      sha256: expected.sha256,
      version: expected.sha256.slice(0, 12),
      channelBound: false as const,
      editable: item.kind !== 'image',
      customized: false,
      updatedAt: null as number | null,
    };
  }
  function find(id: unknown, projectId?: string) {
    const item = catalog(projectId).find((item) => item.id === id);
    if (!item) throw new Error('MATERIAL_NOT_FOUND');
    return item;
  }
  function readBuiltin(item: Entry) {
    const summary = metadata(item);
    const bytes = readFileSync(path.join(sourceRoot, 'resources/materials', item.file));
    if (summary.sha256 !== createHash('sha256').update(bytes).digest('hex')) throw new Error('MATERIAL_INTEGRITY_MISMATCH');
    return { summary, bytes };
  }
  function read(item: Entry, projectId = GUGA_PROJECT_ID) {
    const builtin = readBuiltin(item);
    if (item.kind === 'image') return builtin;
    const custom = overrides.get(overrideKey(projectId, item.id));
    if (!custom) return builtin;
    const bytes = Buffer.from(custom.text, 'utf8');
    const sha256 = createHash('sha256').update(bytes).digest('hex');
    return {
      summary: {
        ...builtin.summary,
        bytes: bytes.length,
        sha256,
        version: sha256.slice(0, 12),
        customized: true,
        updatedAt: custom.updatedAt,
      },
      bytes,
    };
  }
  return {
    hydrateOverrides(rows: MaterialOverrideRow[]) {
      overrides.clear();
      for (const row of rows) {
        overrides.set(overrideKey(row.projectId, row.materialId), { text: row.text, updatedAt: row.updatedAt });
      }
    },
    setOverride(projectId: string, id: string, text: string | null, updatedAt = Date.now()) {
      const item = find(id, projectId);
      if (item.kind === 'image') throw new Error('MATERIAL_NOT_EDITABLE');
      const key = overrideKey(projectId, item.id);
      if (text === null) overrides.delete(key);
      else overrides.set(key, { text, updatedAt });
    },
    getDefaultText(id: unknown, projectId = GUGA_PROJECT_ID) {
      const item = find(id, projectId);
      if (item.kind === 'image') throw new Error('MATERIAL_NOT_EDITABLE');
      return readBuiltin(item).bytes.toString('utf8');
    },
    list: (projectId = GUGA_PROJECT_ID) => catalog(projectId).map((item) => read(item, projectId).summary),
    get: (id: unknown, projectId = GUGA_PROJECT_ID) => {
      const { summary, bytes } = read(find(id, projectId), projectId);
      return { ...summary, text: summary.kind === 'image' ? null : bytes.toString('utf8') };
    },
    reference: (id: unknown, projectId: string) => {
      const item = find(id, projectId);
      if (item.kind !== 'image') throw new Error('MATERIAL_NOT_FOUND');
      const { summary, bytes } = readBuiltin(item);
      const mime = item.file.endsWith('.png') ? ('image/png' as const) : ('image/jpeg' as const);
      return { mime, bytes, sha256: summary.sha256 };
    },
  };
}
