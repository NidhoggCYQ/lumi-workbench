export const GUGA_PROJECT_ID = 'm0-synthetic-project';
export const FANYING_PROJECT_ID = 'fanying';

export const stories = [
  { id: 'tool-replace', title: '工具替换', project: 'both', summary: '小工具与大型机器的反差，完成同一件事。' },
  { id: 'door-reveal', title: '开门出现东西', project: 'both', summary: '开门后的意外发现，动作与空间保持连续。' },
  { id: 'milk-tea-prank', title: '奶茶整蛊', project: 'both', summary: '围绕奶茶的恶作剧与角色反应。' },
  { id: 'mischief', title: '咕嘎捣乱', project: 'both', summary: '选择本条捣乱分支，保持角色与道具关系。' },
  { id: 'giant-chase', title: '大型物体追', project: 'both', summary: '超大型巨物追逐压扁角色、击飞巨物与救援反差。' },
  { id: 'guga-singing', title: '咕嘎唱歌', project: 'fanying', summary: '咕嘎拿发声道具唱歌跳舞打扰搭档学习，没收放高处后撕毁作品、道具被摔碎抱碎片泪流成河。' },
] as const;

export function projectStories(projectId?: string) {
  const group = projectId === FANYING_PROJECT_ID ? 'fanying' : 'guga';
  return stories.filter((story) => story.project === 'both' || story.project === group);
}

export const roleAssets = [
  {
    id: 'guga',
    title: '咕嘎',
    file: 'roles/咕嘎.jpg',
    preview: 'guga.jpg',
    project: 'both',
    summary: '身高约 55cm · 12 岁小女孩声线 · 仅说“咕嘎 / 咕咕嘎嘎”',
    defaultRequirements: `# 咕嘎 · 角色要求

- **外观与比例**：身高约 55cm，形象严格按照参考图（黑企鹅帽与红围巾的 2D Q 版外观），保持原本小手，不长肉色人手，不转 3D 立体渲染。
- **性格与动作**：调皮爱炫耀、爱搞怪挑衅（撅屁股、翻白眼、吐舌头、做鬼脸等），闯祸后嘴硬不服输；支持摘帽露出光头以及发光暴走（身体发出强烈黄光或蓝光、头发竖起或光头发光、双脚离地飞起、眼冒红光）。
- **声线与台词白名单**：12 岁小女孩的声音，台词只有“咕嘎”“咕咕嘎嘎”（以及挑衅唱调“咕咕嘎~咕嘎~~咕嘎嘎”），通过不同语气表现得意、挑衅、惊慌喊与委屈哭腔，绝不说任何其他中文词句。`,
  },
  {
    id: 'muscle-dog',
    title: '筋肉狗',
    file: 'roles/筋肉狗.png',
    preview: 'muscle-dog.png',
    project: 'guga',
    summary: '咕嘎噜咪项目角色参考图 · 严格按参考图形象',
    defaultRequirements: `# 筋肉狗 · 角色要求

- **外观与形象**：严格按照参考图的外观与体型比例融入真实场景，不改换形象设定。
- **互动分工**：按咕嘎噜咪项目所选剧情分工执行，与咕嘎保持清晰站位与连续动作。`,
  },
  {
    id: 'kai',
    title: '铠',
    file: 'fanying/roles/kai.png',
    preview: 'kai.png',
    project: 'fanying',
    summary: '身高约 60cm · 活泼元气声线 · 仅说“ki ki”',
    defaultRequirements: `# 铠 · 角色要求

- **外观与比例**：身高约 60cm，严格按照参考图的 2D Q 版蓬松红发外观（头顶深棕小角、右侧带刺护肩、白黑短上衣与蓝星芒吊坠、深棕尾巴等）融入现实实景，带自然柔和接触阴影，不转 3D 立体渲染。
- **声线与台词白名单**：活泼元气的声线，台词只有“ki ki”（绝不说任何其他中文词句），通过不同语气与重音表现开心、惊讶、着急、呐喊和得意。`,
  },
  {
    id: 'kai-views',
    title: '铠 · 三视图',
    file: 'fanying/roles/kai-views.jpg',
    preview: 'kai-views.jpg',
    project: 'fanying',
    summary: '身高约 60cm · 铠多角度参考图 · 活泼元气声线 · 仅说“ki ki”',
    defaultRequirements: `# 铠 · 三视图要求

- **用途与比例**：身高约 60cm，用于需要转身、跑动或背面视角时保持铠的前、侧、背面服装、尾巴与红发细节完全一致。
- **声线与台词白名单**：活泼元气的声线，台词只有“ki ki”，绝不说任何其他中文词句。`,
  },
  {
    id: 'leina',
    title: '蕾娜',
    file: 'fanying/roles/leina.png',
    preview: 'leina.png',
    project: 'fanying',
    summary: '身高约 60cm · 11 岁小女孩声线 · 仅说“reina / reina，reina”',
    defaultRequirements: `# 蕾娜 · 角色要求

- **外观与比例**：身高约 60cm，形象严格按照参考图（蓝短发与红围巾的 2D Q 版外观）融入现实实景，不转 3D 立体渲染。
- **声线与台词白名单**：11 岁小女孩的声音，台词只有“reina”和“reina，reina”（绝不说任何其他中文词句），通过不同语气表达开心、惊讶、着急、哭喊和得意。`,
  },
  {
    id: 'leina-views',
    title: '蕾娜 · 多视图',
    file: 'fanying/roles/leina-views.png',
    preview: 'leina-views.png',
    project: 'fanying',
    summary: '蕾娜多角度参考图 · 侧面/背面保持一致 · 仅说“reina”',
    defaultRequirements: `# 蕾娜 · 多视图要求

- **用途**：用于转身、奔跑、滑雪或驾驶机械等多角度镜头时保持蕾娜发型、围巾与服装前后一致。
- **声线与台词白名单**：11 岁小女孩的声音，台词只有“reina”和“reina，reina”，绝不说任何其他中文词句。`,
  },
  {
    id: 'luohua',
    title: '逻华',
    file: 'fanying/roles/luohua.png',
    preview: 'luohua.png',
    project: 'fanying',
    summary: '身高约 60cm · 偏可爱声线 · 仅说“hua hua”',
    defaultRequirements: `# 逻华 · 角色要求

- **外观与比例**：身高约 60cm，严格按照参考图的 2D Q 版深紫长发外观（齐刘海、右耳蓝白菱形耳坠、蓝紫花肩饰、深蓝黑棕短裙与左臂银灰护甲等）融入现实实景，带自然柔和接触阴影，不转 3D 立体渲染。
- **声线与台词白名单**：偏可爱的声线，台词只有“hua hua”（绝不说任何其他中文词句），通过不同语气与重音表现开心、惊讶、着急、呐喊和得意。`,
  },
  {
    id: 'luohua-views',
    title: '逻华 · 多视图',
    file: 'fanying/roles/luohua-views.png',
    preview: 'luohua-views.png',
    project: 'fanying',
    summary: '身高约 60cm · 逻华多角度参考图 · 偏可爱声线 · 仅说“hua hua”',
    defaultRequirements: `# 逻华 · 多视图要求

- **用途与比例**：身高约 60cm，用于转身、跑动或背面镜头时保持逻华深紫长发与服饰细节前后完全一致。
- **声线与台词白名单**：偏可爱的声线，台词只有“hua hua”，绝不说任何其他中文词句。`,
  },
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
