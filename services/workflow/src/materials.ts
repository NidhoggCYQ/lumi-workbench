import path from 'node:path';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';

const materials = [
  { id: 'tool-replace', title: '工具替换', kind: 'story', file: 'stories/tool-replace.md', summary: '小工具与大型机器的反差，完成同一件事。' },
  { id: 'door-reveal', title: '开门出现东西', kind: 'story', file: 'stories/door-reveal.md', summary: '开门后的意外发现，动作与空间保持连续。' },
  { id: 'milk-tea-prank', title: '奶茶整蛊', kind: 'story', file: 'stories/milk-tea-prank.md', summary: '围绕奶茶的恶作剧与角色反应。' },
  { id: 'mischief', title: '咕嘎捣乱', kind: 'story', file: 'stories/mischief.md', summary: '选择本条捣乱分支，保持角色与道具关系。' },
  { id: 'giant-chase', title: '大型物体通道', kind: 'story', file: 'stories/giant-chase.md', summary: '大型物体与通道的空间反差。' },
  { id: 'guga', title: '咕嘎', kind: 'image', file: 'roles/咕嘎.jpg', summary: '正式角色参考图，尚未绑定制作通道。' },
  { id: 'muscle-dog', title: '筋肉狗', kind: 'image', file: 'roles/筋肉狗.png', summary: '正式角色参考图，尚未绑定制作通道。' },
  { id: 'baseline-rules', title: '基础制作与规则绑定', kind: 'rules', file: '基础制作与规则绑定.md', summary: '基础规则与待补充规范的范围说明。' },
] as const;

export function materialLibrary(sourceRoot: string) {
  const manifest = JSON.parse(readFileSync(path.join(sourceRoot, 'build/materials-manifest.json'), 'utf8')) as { files: { path: string; sha256: string }[] };
  function load(id: unknown) {
    const item = materials.find(item => item.id === id);
    if (!item) throw new Error('MATERIAL_NOT_FOUND');
    const relative = 'resources/materials/' + item.file;
    const expected = manifest.files.find(entry => entry.path === relative)?.sha256;
    const bytes = readFileSync(path.join(sourceRoot, relative));
    const sha256 = createHash('sha256').update(bytes).digest('hex');
    if (!expected || sha256 !== expected) throw new Error('MATERIAL_INTEGRITY_MISMATCH');
    return { id: item.id, title: item.title, kind: item.kind, summary: item.summary, bytes: bytes.length, sha256, version: sha256.slice(0, 12), channelBound: false, text: item.kind === 'image' ? null : bytes.toString('utf8') };
  }
  return {
    list: () => materials.map(item => { const { text: _, ...summary } = load(item.id); return summary; }),
    get: load,
  };
}
