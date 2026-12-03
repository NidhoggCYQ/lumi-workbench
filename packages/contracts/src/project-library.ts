export const GUGA_PROJECT_ID = 'm0-synthetic-project';
export const FANYING_PROJECT_ID = 'fanying';

export const stories = [
  { id: 'tool-replace', title: '工具替换', summary: '小工具与大型机器的反差，完成同一件事。' },
  { id: 'door-reveal', title: '开门出现东西', summary: '开门后的意外发现，动作与空间保持连续。' },
  { id: 'milk-tea-prank', title: '奶茶整蛊', summary: '围绕奶茶的恶作剧与角色反应。' },
  { id: 'mischief', title: '咕嘎捣乱', summary: '选择本条捣乱分支，保持角色与道具关系。' },
  { id: 'giant-chase', title: '大型物体追', summary: '超大型巨物追逐压扁角色、击飞巨物与救援反差。' },
] as const;

export const roleAssets = [
  { id: 'guga', title: '咕嘎', file: 'roles/咕嘎.jpg', preview: 'guga.jpg', project: 'both' },
  { id: 'muscle-dog', title: '筋肉狗', file: 'roles/筋肉狗.png', preview: 'muscle-dog.png', project: 'guga' },
  { id: 'kai', title: '铠', file: 'fanying/roles/kai.png', preview: 'kai.png', project: 'fanying' },
  { id: 'kai-views', title: '铠 · 三视图', file: 'fanying/roles/kai-views.jpg', preview: 'kai-views.jpg', project: 'fanying' },
  { id: 'leina', title: '蕾娜', file: 'fanying/roles/leina.png', preview: 'leina.png', project: 'fanying' },
  { id: 'leina-views', title: '蕾娜 · 多视图', file: 'fanying/roles/leina-views.png', preview: 'leina-views.png', project: 'fanying' },
  { id: 'luohua', title: '逻华', file: 'fanying/roles/luohua.png', preview: 'luohua.png', project: 'fanying' },
  { id: 'luohua-views', title: '逻华 · 多视图', file: 'fanying/roles/luohua-views.png', preview: 'luohua-views.png', project: 'fanying' },
] as const;

export function projectRoles(projectId?: string) {
  const group = projectId === FANYING_PROJECT_ID ? 'fanying' : 'guga';
  return roleAssets.filter((role) => role.project === 'both' || role.project === group);
}

export function planSources(projectId: string, storyId: string) {
  return [
    storyId,
    'baseline-rules',
    ...projectRoles(projectId)
      .filter((role) => !role.id.endsWith('-views'))
      .map((role) => role.id),
  ];
}
