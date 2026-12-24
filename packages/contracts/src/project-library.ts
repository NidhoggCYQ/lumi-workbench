export const GUGA_PROJECT_ID = 'm0-synthetic-project';
export const FANYING_PROJECT_ID = 'fanying';
export const FANYING_QIYI_PROJECT_ID = 'fanying-qiyi';

export const FISHING_PROJECT_ID = 'fishing-hunter';
export const fishingStoryIds = ['fish-launch', 'fish-miracle', 'fish-weigh', 'fish-plug', 'fish-hard', 'fish-test', 'fish-school', 'fish-deal', 'fish-relay', 'fish-turn', 'fish-family', 'fish-lab', 'fish-king'] as const;
export type FishingStoryId = (typeof fishingStoryIds)[number];
export const fishingStories = [
  { id: 'fish-launch', title: 'AI 整活 · 多人接力', project: FISHING_PROJECT_ID, summary: '海上奇观全景 → 第一竿立规则 → 第二竿让人猜 → 第三竿超出预期 → 拉回全景看后果' },
  { id: 'fish-miracle', title: '歌曲改编 · 钓鱼 MV', project: FISHING_PROJECT_ID, summary: '选歌定段 → 按原曲改词 → 每句对应画面 → 副歌翻转 → 尾音落梗' },
  { id: 'fish-weigh', title: '荒诞脑洞 · 写实反转', project: FISHING_PROJECT_ID, summary: '随口一句话 → 正常抛竿 → 异常线索 → 荒唐兑现 → 短促回击' },
  { id: 'fish-plug', title: '钓起湖底塞子', project: FISHING_PROJECT_ID, summary: '把日常小事放大到整片湖，再用小东西收尾。' },
  { id: 'fish-hard', title: '钓出潜水艇', project: FISHING_PROJECT_ID, summary: '把一句大话按字面兑现，吹牛的人先跑。' },
  { id: 'fish-test', title: '写实鱼拟人 · 生活梗', project: FISHING_PROJECT_ID, summary: '抛出生活难题 → 约定判法 → 同时试探 → 第三个答案 → 补一句' },
  { id: 'fish-school', title: '彩漫鱼拟人 · 社会喜剧', project: FISHING_PROJECT_ID, summary: '搬来人类规矩 → 第一条鱼获利 → 群体跟风或加码 → 身份翻转 → 画面定格' },
  { id: 'fish-deal', title: '鱼点餐反收钱', project: FISHING_PROJECT_ID, summary: '钓鱼佬照鱼说的做，越忙越赚，最后白干一场。' },
  { id: 'fish-relay', title: '连锁升级', project: FISHING_PROJECT_ID, summary: '一人拉不动，全村来帮忙。最后看看水下是谁。' },
  { id: 'fish-turn', title: '情绪反转', project: FISHING_PROJECT_ID, summary: '一张旧照，让准备咬钩的大鱼改了主意。' },
  { id: 'fish-family', title: '鱼家日常', project: FISHING_PROJECT_ID, summary: '鱼爸、鱼妈和小鱼，每集闯一个新祸。' },
  { id: 'fish-lab', title: '自由实验', project: FISHING_PROJECT_ID, summary: '同一故事换两个开头，测试哪版更抓人。' },
  {
    id: 'fish-king',
    title: 'AI 整活 · 追钓断竿王',
    project: FISHING_PROJECT_ID,
    summary: '同一条传说巨物，每集一个出海的理由。看眼镜钓手怎样用一根牙签，换回阿熊的金竿。',
  },
] as const satisfies ReadonlyArray<{ id: FishingStoryId; title: string; project: string; summary: string }>;
export const fishingRules = [
  ['baseline-rules', '创作总则', '六套剧情、对话改稿与游戏承诺边界'],
  ['rule-workflow', 'AI制作工作流', '从候选创意到复盘，每一步写清输入、产物与停止点'],
  ['rule-production', '制作要求', '试拍结构、分镜核对与返工条件'],
  ['rule-video-prompt', '视频提示词编写规范', '动作、声音、运镜与参考素材的写法'],
  ['fish-cast', '角色与连载档案', '角色候选、使用条件和前后集关系'],
  ['fish-footage', '实机素材索引', '游戏动作、录屏切点、证据状态和落地方式'],
  ['fish-ideas', '选题与去重', '对标观察、创意变量与批量选题表'],
  ['rule-storage', '存放要求', '素材编号、原片、后期说明与版本'],
  ['rule-analysis', '投放与复盘', '留存与有效进游分开记录，同一故事一次只改一项'],
] as const;

export type ProjectGroup = 'guga' | 'fanying' | 'fanying-qiyi';

export type RoleAssetDef = {
  id: string;
  title: string;
  file: string;
  preview: string;
  project: 'both' | 'guga' | 'fanying' | 'fanying-qiyi' | 'all' | 'fanying-both';
  summary: string;
  scaleHint?: string;
  voiceWhitelist?: string;
  defaultRequirements: string;
};

export type BuiltinVoiceAssetDef = {
  key: string;
  name: string;
  file: string;
  project: 'fanying-qiyi';
  durationSec: number;
  isDefault: boolean;
  notes: string;
};

export const stories = [
  { id: 'tool-replace', title: '工具替换', project: 'both', summary: '小工具与大型机器的反差，完成同一件事。' },
  { id: 'door-reveal', title: '开门出现东西', project: 'both', summary: '开门后的意外发现，动作与空间保持连续。' },
  { id: 'milk-tea-prank', title: '奶茶整蛊', project: 'both', summary: '围绕奶茶的恶作剧与角色反应。' },
  { id: 'mischief', title: '咕嘎捣乱', project: 'both', summary: '选择本条捣乱分支，保持角色与道具关系。' },
  { id: 'giant-chase', title: '大型物体追', project: 'both', summary: '超大型巨物追逐压扁角色、击飞巨物与救援反差。' },
  { id: 'guga-singing', title: '咕嘎唱歌', project: 'fanying', summary: '咕嘎拿发声道具唱歌跳舞打扰搭档学习，没收放高处后撕毁作品、道具被摔碎抱碎片泪流成河。' },
  {
    id: 'qiyi-adventure',
    title: '奇异动物奇遇',
    project: 'fanying-qiyi',
    summary: '第一人称 POV 现实生活实景（按每集剧情定），HappyWan 480p / 20 秒以内，支持多图与多参考音频（我/糯糯/菲比）。',
  },
] as const;

export function projectStories(projectId?: string) {
  if (projectId === FISHING_PROJECT_ID) return [...fishingStories];
  if (projectId === FANYING_QIYI_PROJECT_ID) {
    return stories.filter((story) => story.project === 'fanying-qiyi');
  }
  const group = projectId === FANYING_PROJECT_ID ? 'fanying' : 'guga';
  return stories.filter((story) => story.project === 'both' || story.project === group);
}

export const roleAssets: readonly RoleAssetDef[] = [
  {
    id: 'guga',
    title: '咕嘎',
    file: 'roles/咕嘎.jpg',
    preview: 'guga.jpg',
    project: 'all',
    scaleHint: '身高约 55cm · Q版原样',
    voiceWhitelist: '咕嘎 / 咕咕嘎嘎',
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
    project: 'fanying-both',
    scaleHint: '身高约 60cm · 常驻原样',
    voiceWhitelist: 'ki ki',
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
    project: 'fanying-both',
    scaleHint: '身高约 60cm · 常驻原样',
    voiceWhitelist: 'reina / reina，reina',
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
    project: 'fanying-both',
    scaleHint: '身高约 60cm · 常驻原样',
    voiceWhitelist: 'hua hua',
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
  {
    id: 'funuonuo-plush',
    title: '弗糯糯（毛绒四视图）',
    file: 'fanying-qiyi/roles/funuonuo-plush.jpg',
    preview: 'funuonuo-plush.jpg',
    project: 'fanying-qiyi',
    scaleHint: '身高约 50cm · 超柔短毛绒团子',
    voiceWhitelist: '糯糯（仅说“糯糯”，通过不同语气表达）',
    summary: '超柔短绒毛四视图 · 浅冰蓝波浪长发呆毛 + 上粉下蓝死鱼眼 + 浅蓝白爱心小围巾糯米团子',
    defaultRequirements: `# 弗糯糯（毛绒四视图资产）

- **外观与材质**：严格还原四视图中的实体超柔短绒毛棉花娃娃质感——浅冰蓝色充棉波浪云朵长发、头顶弯钩呆毛、八字微垂细眉配粗黑平眼线与上玫粉下浅灰蓝双色死鱼眼、呆萌微撇小嘴、2 头身奶白微粉圆滚大肚皮裸身团子、颈系浅雾霾蓝白爱心小围巾与双短带垂尾，自然户外光照与真实接触阴影。
- **发声规则**：严禁开口说长中文，台词只有“糯糯”，全靠不同语气表达乖巧、呆愣或慌张，复杂心理戏通过后期括号字幕表达。`,
  },
  {
    id: 'giraffe-phoebe-plush',
    title: '长颈鹿菲比（毛绒四视图）',
    file: 'fanying-qiyi/roles/giraffe-phoebe-plush.jpg',
    preview: 'giraffe-phoebe-plush.jpg',
    project: 'fanying-qiyi',
    scaleHint: '3D 写实毛绒 · 约 2.5–3m',
    voiceWhitelist: '菲比~ / 菲比比 / 菲比啾比（带可爱拖音与不同语气）',
    summary: '3D 写实毛绒四视图 · 奶油金短发大圆头、白宽檐波浪蓝带帽、棕结小毛揪与蓝叉发卡、奶米黄焦糖棕斑纹长颈鹿',
    defaultRequirements: `# 长颈鹿菲比（毛绒四视图资产）

- **外观与材质**：直接引用参考图还原超柔短毛绒质感与菲比圆脸，提示词里正常叫名字“大菲”。
- **发声规则**：台词为“菲比~”“菲比比”“菲比啾比”，保留可爱拖音与俏皮/狡黠/嚣张的语气变化。`,
  },
  {
    id: 'dino-phoebe-plush',
    title: '巨菲 · 恐龙菲比（毛绒四视图）',
    file: 'fanying-qiyi/roles/dino-phoebe-plush.jpg',
    preview: 'dino-phoebe-plush.jpg',
    project: 'fanying-qiyi',
    scaleHint: '超柔短毛绒 · 15m 巨型 / 1.2m 幼崽',
    voiceWhitelist: '菲八！~~~（破音巨吼） / 菲比比（幼崽奶音）',
    summary: '超柔短毛绒四视图 · 奶杏浅鹅黄长脖四足身体 + 菲比经典白蓝波浪帽圆脸，可作 15m 巨菲或 1.2m 小恐龙菲比',
    defaultRequirements: `# 巨菲（毛绒四视图资产）

- **外观与材质**：直接引用参考图还原纯净奶杏浅鹅黄超柔短毛绒身体与菲比圆脸，提示词里正常叫名字“巨菲”或“小菲”。
- **发声规则**：巨菲为浑厚震耳带拖音破音的“菲八！~~~”，幼崽为软萌拖音“菲比比~”。`,
  },
  {
    id: 'spider-phoebe-plush',
    title: '大菲蛛（毛绒四视图）',
    file: 'fanying-qiyi/roles/spider-phoebe-plush.jpg',
    preview: 'spider-phoebe-plush.jpg',
    project: 'fanying-qiyi',
    scaleHint: '超柔短毛绒 · 约 2–3m 宽',
    voiceWhitelist: '菲比比！ / 菲八啾比（软萌暖心语气）',
    summary: '超柔短毛绒四视图 · 浅奶米白蓬松圆球八足毛绒身 + 菲比经典白蓝波浪帽圆脸',
    defaultRequirements: `# 大菲蛛（毛绒四视图资产）

- **外观与材质**：直接引用参考图还原浅奶米白色圆鼓鼓八足毛绒蜘蛛身体与菲比圆脸，提示词里正常叫名字“大菲蛛”。
- **发声规则**：软萌带拖音的“菲比比！”“菲八啾比”，温柔反差感。`,
  },
  {
    id: 'ostrich-phoebe-plush',
    title: '鸵鸟菲比（毛绒四视图）',
    file: 'fanying-qiyi/roles/ostrich-phoebe-plush.jpg',
    preview: 'ostrich-phoebe-plush.jpg',
    project: 'fanying-qiyi',
    scaleHint: '超柔短毛绒 · 约 1.8–2.2m',
    voiceWhitelist: '啾八八？ / 啾——比比比——（欢脱搞怪语气）',
    summary: '超柔短毛绒四视图 · 纤细奶米白长脖 + 奶鹅黄圆肚皮 + 洁白小翅膀 + 粉红长腿爪 + 菲比白帽圆脸',
    defaultRequirements: `# 鸵鸟菲比（毛绒四视图资产）

- **外观与材质**：直接引用参考图还原浅奶鹅黄圆身、洁白小翅、粉红长腿爪与菲比白帽圆脸，提示词里正常叫名字“鸵鸟菲比”。
- **发声规则**：欢脱搞怪的“啾八八？”“啾——比比比——”。`,
  },
  {
    id: 'horse-phoebe-plush',
    title: '菲马（毛绒四视图）',
    file: 'fanying-qiyi/roles/horse-phoebe-plush.jpg',
    preview: 'horse-phoebe-plush.jpg',
    project: 'fanying-qiyi',
    scaleHint: '超柔短毛绒 · 约 2m',
    voiceWhitelist: '菲妈妈~ / 哇，菲八啾比！（温柔优雅语气）',
    summary: '超柔短毛绒四视图 · 通体柔和奶白色四足小马身 + 浅棕小蹄 + 蓬松奶白尾 + 菲比白帽圆脸',
    defaultRequirements: `# 菲马（毛绒四视图资产）

- **外观与材质**：直接引用参考图还原通体奶白色毛绒四足小马身体、浅棕小蹄子、奶白毛绒尾与菲比圆脸，提示词里正常叫名字“菲马”。
- **发声规则**：温柔优雅的“菲妈妈~”“哇，菲八啾比！”。`,
  },
  {
    id: 'leina-plush',
    title: '蕾娜（毛绒四视图）',
    file: 'fanying-qiyi/roles/leina-plush.jpg',
    preview: 'leina-plush.jpg',
    project: 'fanying-qiyi',
    scaleHint: '身高约 55cm · 活体超柔短毛绒角色',
    voiceWhitelist: 'reina / reina，reina（11 岁小女孩声音，不同语气表达）',
    summary: '超柔短毛绒四视图 · 蓝黑短发暗红围巾 · 11 岁小女孩声音 · 仅说“reina / reina，reina”',
    defaultRequirements: `# 蕾娜（毛绒四视图 · 鲜活生命角色）

- **外观与活体表演**：严格保持四视图的蓝黑短发、头顶呆毛、金棕大眼、暗红飘带长围巾、棕色束带短裤与短靴的超柔短毛绒表面质感；**必须是鲜活有生命的动漫角色，绝不可僵硬像静态玩偶**——眼睛会眨动、瞪圆、眯笑、皱眉，嘴巴随发声大张开合，四肢灵活奔跑蹦跳与挥臂护崽。
- **声线与台词白名单**：11 岁小女孩声音，台词只能说“reina”或“reina，reina”，通过不同语气表达开心、劝架、焦急、惊恐与勇敢。`,
  },
  {
    id: 'luohua-plush',
    title: '逻华（毛绒四视图）',
    file: 'fanying-qiyi/roles/luohua-plush.jpg',
    preview: 'luohua-plush.jpg',
    project: 'fanying-qiyi',
    scaleHint: '身高约 55cm · 活体超柔短毛绒角色',
    voiceWhitelist: 'hua hua（偏可爱声线，不同语气表达）',
    summary: '超柔短毛绒四视图 · 深紫蓝长发宝蓝花饰 · 偏可爱声线 · 仅说“hua hua”',
    defaultRequirements: `# 逻华（毛绒四视图 · 鲜活生命角色）

- **外观与活体表演**：严格保持四视图的深紫蓝齐刘海长发、蓝紫花肩饰与深蓝黑棕短裙的超柔短毛绒表面质感；**必须是鲜活有生命的动漫角色，绝不可僵硬像静态玩偶**——具备丰富的眨眼、大笑、皱眉、惊恐瞪眼张大嘴与灵活跑跳动作。
- **声线与台词白名单**：偏可爱的声线，台词只能说“hua hua”，通过不同语气表达开心、打闹、焦急与惊慌。`,
  },
  {
    id: 'kai-plush',
    title: '铠（毛绒四视图）',
    file: 'fanying-qiyi/roles/kai-plush.jpg',
    preview: 'kai-plush.jpg',
    project: 'fanying-qiyi',
    scaleHint: '身高约 55cm · 活体超柔短毛绒角色',
    voiceWhitelist: 'ki ki（活泼元气声线，不同语气表达）',
    summary: '超柔短毛绒四视图 · 酒红蓬松发双小角 · 活泼元气声线 · 仅说“ki ki”',
    defaultRequirements: `# 铠（毛绒四视图 · 鲜活生命角色）

- **外观与活体表演**：严格保持四视图的酒红蓬松碎发、头顶深棕小角、白黑短上衣与深棕尾巴的超柔短毛绒表面质感；**必须是鲜活有生命的动漫角色，绝不可僵硬像静态玩偶**——自带调皮闹腾的夸张大笑、得意挑眉、惊恐O型嘴尖叫与高高蹦跳甩抱枕等灵活大动作。
- **声线与台词白名单**：活泼元气的声线，台词只能说“ki ki”，通过不同语气与重音表现捣蛋、开心、惊恐与呐喊。`,
  },
  {
    id: 'xinai-plush',
    title: '汐奈（毛绒四视图）',
    file: 'fanying-qiyi/roles/xinai-plush.jpg',
    preview: 'xinai-plush.jpg',
    project: 'fanying-qiyi',
    scaleHint: '身高约 55cm · 活体超柔短毛绒角色',
    voiceWhitelist: '奈奈 / 汐奈~汐奈（12 岁小女孩声音，不同语气表达）',
    summary: '超柔短毛绒四视图 · 金发双马尾橙色护目镜 · 12 岁小女孩声音 · 仅说“奈奈 / 汐奈~汐奈”',
    defaultRequirements: `# 汐奈（毛绒四视图 · 鲜活生命角色）

- **外观与活体表演**：严格保持四视图的金黄双马尾、橙色护目镜与蓝橙蝴蝶结的超柔短毛绒表面质感；**必须是鲜活有生命的动漫角色，绝不可僵硬像静态玩偶**——五官生动鲜活（眯眼笑、挤眉弄眼、惊恐瞪眼张大嘴、灵活蹦跳追逐）。
- **声线与台词白名单**：12 岁小女孩的声音，台词只能说“奈奈”或者是“汐奈~汐奈”，通过不同语气表达开心、调皮、惊讶与惊慌，绝不说其他中文台词。`,
  },
  {
    id: 'feiyun-plush',
    title: '绯云（毛绒四视图）',
    file: 'fanying-qiyi/roles/feiyun-plush.jpg',
    preview: 'feiyun-plush.jpg',
    project: 'fanying-qiyi',
    scaleHint: '身高约 55cm · 活体超柔短毛绒角色',
    voiceWhitelist: '云云~~（12 岁小女孩声音，不同语气表达）',
    summary: '超柔短毛绒四视图 · 玫粉高马尾鸭舌帽 · 12 岁小女孩声音 · 仅说“云云~~”',
    defaultRequirements: `# 绯云（毛绒四视图 · 鲜活生命角色）

- **外观与活体表演**：严格保持四视图的玫粉高马尾与鸭舌帽外观的超柔短毛绒表面质感；**必须是鲜活有生命的动漫角色，绝不可僵硬像静态玩偶**——具备俏皮挑眉、大笑、惊慌瞪眼张嘴与灵活蹦跳追逐动作。
- **声线与台词白名单**：12 岁小女孩的声音，台词只能说“云云~~”，通过不同语气表达兴奋、捣蛋、起哄与惊恐，绝不说其他中文台词。`,
  },
  {
    id: 'ailu-plush',
    title: '艾露（毛绒四视图）',
    file: 'fanying-qiyi/roles/ailu-plush.jpg',
    preview: 'ailu-plush.jpg',
    project: 'fanying-qiyi',
    scaleHint: '身高约 55cm · 活体超柔短毛绒角色',
    voiceWhitelist: '露露~（12 岁小女孩声音，不同语气表达）',
    summary: '超柔短毛绒四视图 · 凡应主角团成员 · 12 岁小女孩声音 · 仅说“露露~”',
    defaultRequirements: `# 艾露（毛绒四视图 · 鲜活生命角色）

- **外观与活体表演**：严格还原四视图外观的超柔短毛绒表面质感；**必须是鲜活有生命的动漫角色，绝不可僵硬像静态玩偶**——眉眼灵动会眨眼大笑、鼓腮皱眉、惊恐尖叫与活泼蹦跳。
- **声线与台词白名单**：12 岁小女孩的声音，台词只能说“露露~”，通过不同语气表达开心、兴奋、惊讶与惊慌，绝不说其他中文台词。`,
  },
  {
    id: 'liliya-plush',
    title: '莉莉娅（毛绒四视图）',
    file: 'fanying-qiyi/roles/liliya-plush.jpg',
    preview: 'liliya-plush.jpg',
    project: 'fanying-qiyi',
    scaleHint: '身高约 55cm · 活体超柔短毛绒角色',
    voiceWhitelist: 'ya~ya~（12 岁小女孩声音，不同语气表达）',
    summary: '超柔短毛绒四视图 · 浅棕麻花辫绿眼 · 12 岁小女孩声音 · 仅说“ya~ya~”',
    defaultRequirements: `# 莉莉娅（毛绒四视图 · 鲜活生命角色）

- **外观与活体表演**：严格保持四视图的浅棕麻花辫、绿眼与服饰细节的超柔短毛绒表面质感；**必须是鲜活有生命的动漫角色，绝不可僵硬像静态玩偶**——眼神鲜活灵动，具备微笑、惊诧瞪眼、张嘴呼喊与灵活肢体动作。
- **声线与台词白名单**：12 岁小女孩的声音，台词只能说“ya~ya~”，通过不同语气表达欢快、好奇、焦急与惊慌，绝不说其他中文台词。`,
  },
  {
    id: 'xueli-plush',
    title: '雪莉（毛绒四视图）',
    file: 'fanying-qiyi/roles/xueli-plush.jpg',
    preview: 'xueli-plush.jpg',
    project: 'fanying-qiyi',
    scaleHint: '身高约 55cm · 活体超柔短毛绒角色',
    voiceWhitelist: '莉莉~~（12 岁小女孩声音，不同语气表达）',
    summary: '超柔短毛绒四视图 · 凡应主角团成员 · 12 岁小女孩声音 · 仅说“莉莉~~”',
    defaultRequirements: `# 雪莉（毛绒四视图 · 鲜活生命角色）

- **外观与活体表演**：严格还原四视图外观的超柔短毛绒表面质感；**必须是鲜活有生命的动漫角色，绝不可僵硬像静态玩偶**——具备丰富的喜怒哀乐表情变化、嘴巴随发声开合与活泼跑跳互动。
- **声线与台词白名单**：12 岁小女孩的声音，台词只能说“莉莉~~”，通过不同语气表达欢快、打闹、委屈与惊恐，绝不说其他中文台词。`,
  },
  {
    id: 'dafeiyu-2d',
    title: '大肥鱼（2D 二次元四视图）',
    file: 'fanying-qiyi/roles/dafeiyu-2d.jpg',
    preview: 'dafeiyu-2d.jpg',
    project: 'fanying-qiyi',
    scaleHint: '身高约 65cm · 2D 二次元画风',
    voiceWhitelist: '哦~鲸鲸！（元气） / 饿啊~，饿啊~（断 Token 虚弱拖音）',
    summary: '2D 二次元四视图 · 深蓝渐浅蓝长发女仆装机长 · 保留 2D 赛璐璐质感与灵动表情',
    defaultRequirements: `# 大肥鱼（2D 二次元四视图）

- **外观与材质**：严格保持 2D 二次元赛璐璐画风（深蓝渐浅蓝波浪长发、白色荷叶边女仆发带、蓝色蝴蝶结、深蓝白围裙女仆连衣裙、深蓝大尾巴），绝不变成毛绒玩偶；表情超级生动（元气比 OK 笑脸 / 断 Token 瘫倒时吐白沫流口水+旋转黑白蚊香圈眼睛）。
- **声线与台词**：元气软萌少女音，自信回应“哦~鲸鲸！”，断 Token 缺大白饭时迷迷糊糊拖长虚弱呻吟“饿啊~，饿啊~”。`,
  },
  {
    id: 'dafeiyu-basin-2d',
    title: '大肥鱼 · 顶金属铁盆（2D）',
    file: 'fanying-qiyi/roles/dafeiyu-basin-2d.jpg',
    preview: 'dafeiyu-basin-2d.jpg',
    project: 'fanying-qiyi',
    scaleHint: '身高约 65cm · 不锈钢铁盆道具参考',
    voiceWhitelist: '哦~鲸鲸！ / 饿啊~，饿啊~',
    summary: '2D 二次元参考图 · 标志性真实金属拉丝不锈钢大铁盆（不可毛绒化）',
    defaultRequirements: `# 大肥鱼 · 顶金属铁盆（2D）

- **道具材质**：头顶与持握的大铁盆必须是真实银色拉丝不锈钢金属材质，带真实环境反光与金属清脆声响，绝不毛绒化。`,
  },
  {
    id: 'niulai',
    title: '牛来（3D 四视图）',
    file: 'fanying-qiyi/roles/niulai.jpg',
    preview: 'niulai.jpg',
    project: 'fanying-qiyi',
    scaleHint: '身高约 60cm · 3D 短绒毛直立小牛（可按剧情放大）',
    voiceWhitelist: '牛来 / 妈妈 / 魔性低哞（按每集剧情与括号字幕配合）',
    summary: '3D 写实毛绒四视图 · 金黄短绒毛两脚直立牛来、灰褐弯角、粗直黑眉嫌弃脸与粉白宽牛嘴',
    defaultRequirements: `# 牛来（3D 四视图 · 网络热梗角色）

- **外观与材质**：严格还原四视图中的两脚直立 3D 粗糙短绒毛小牛造型——金黄色短毛绒身躯、头顶灰褐色向内微弯小牛角、一字粗黑眉配冷淡嫌弃眼神、粉白色宽大牛嘴、粉白双手与蹄脚、背后短小圆球尾巴；**绝不改成四脚着地的写实黄牛**。
- **活体表演与融合**：融入现实生活实景、带真实自然光照与地面接触阴影，具备鲜活呆滞、嫌弃斜眼、张大嘴惊恐呐喊或呆站反差等肢体与表情变化。
- **发声与台词**：贴合热梗反差风格（如魔性喊“牛来”“妈妈”或简短拟声），不擅自长篇大论，复杂心理戏配合后期括号字幕呈现。`,
  },
  {
    id: 'naiwa',
    title: '奶娃（奶蛙 · 3D 四视图）',
    file: 'fanying-qiyi/roles/naiwa.jpg',
    preview: 'naiwa.jpg',
    project: 'fanying-qiyi',
    scaleHint: '身高约 55cm · 3D 哑光梨形奶蛙（可按剧情放大）',
    voiceWhitelist: '魔性笑声 / 短促拟声（按每集剧情与括号字幕配合）',
    summary: '3D 哑光四视图 · 柠檬黄上尖下胖梨形身躯、绿圈无高光呆滞蛙眼、细平嘴、灰褐捧肚手与三趾蛙蹼（无尾）',
    defaultRequirements: `# 奶娃（奶蛙 · 3D 四视图 · 网络热梗角色）

- **外观与材质**：严格还原四视图中的光滑哑光 3D 柠檬黄“奶蛙”造型——无脖子上尖下胖的梨形/水滴形身躯、浅米黄色大圆肚皮、头顶两侧青绿虹膜配实心黑瞳的无高光呆滞蛙眼、细平直线闭合小嘴、双手渐变深灰褐色短指轻捧圆肚、短腿配深灰褐色三趾扁平蛙蹼脚、**背面完全没有尾巴**。
- **避坑铁律**：**绝不变成圆头带尾的正版奶龙、绝不添加尾巴或耳朵、绝不给眼睛强加闪亮二次元高光**。
- **表演与发声**：自然融入现实生活实景与地面接触阴影，突出呆滞站姿、捧肚摇晃或魔性抽象反差感；发声以魔性笑声或简短拟声为主，心理戏配合后期括号字幕。`,
  },
  {
    id: 'meituan-kangaroo',
    title: '美团袋鼠（肥嘟嘟 · 3D 四视图）',
    file: 'fanying-qiyi/roles/meituan-kangaroo.jpg',
    preview: 'meituan-kangaroo.jpg',
    project: 'fanying-qiyi',
    scaleHint: '身高约 55cm · 3D 哑光肥嘟嘟袋鼠（可按剧情放大）',
    voiceWhitelist: '胆子真是肥嘟嘟的 / 呆萌短句与拟声（按每集剧情定）',
    summary: '3D 哑光四视图 · 光身子无头盔亮黄胖袋鼠、红棕大椭圆鼻、紧靠呆萌圆眼、鹅黄圆肚与上翘短尾',
    defaultRequirements: `# 美团袋鼠（肥嘟嘟 · 3D 四视图 · 网络热梗角色）

- **外观与材质**：严格还原四视图中的光滑哑光 3D 亮黄色肥嘟嘟袋鼠造型——头顶一对圆钝竖立黄色长耳、向前圆润突出的大吻部前端镶大颗红棕色光滑椭圆鼻子、鼻梁上方一对紧靠的白底深棕瞳孔圆眼（无眉毛、无明显画出的嘴缝）、大块浅鹅黄色椭圆圆肚、短粗黄色小手搭肚、圆钝无脚趾小脚掌、背后上翘粗圆黄色短尾。
- **避坑铁律**：**完全光身子，严禁擅自加黄色头盔、外卖制服、外卖箱或文字 Logo**（除非剧情明确要求手持道具）。
- **表演与发声**：自然融入现实实景与接触阴影，突出呆萌圆润、“目移”斜眼或心虚站姿反差感；台词与语气按每集剧情与后期括号字幕配合。`,
  },
  {
    id: 'animal-01-red-scarf-giraffe',
    title: '蕾娜·长颈鹿',
    file: 'fanying-qiyi/animals/animal-01-red-scarf-giraffe.png',
    preview: 'animal-01-red-scarf-giraffe.png',
    project: 'fanying-qiyi',
    scaleHint: '3D 写实毛绒 · 约 2.5–3.5m',
    voiceWhitelist: 'reina / 呆萌低哼 / 咀嚼声',
    summary: '3D 写实毛绒六视图 · 蕾娜（深蓝短发红围巾）× 米白棕斑长颈鹿',
    defaultRequirements: `# 蕾娜·长颈鹿（六视图资产）

- **外观与材质**：严格还原六视图中的 3D 写实短绒毛玩偶质感——蕾娜深蓝齐刘海短发 Q 版头部、暗红色垂落绒布围巾、米白棕褐色斑块长颈鹿躯干与圆润小蹄，自然户外光照与地面接触阴影。
- **发声规则**：严禁开口说长中文，仅发“reina”或自然拟声词、咀嚼/鼻息声，心声通过后期括号字幕表达。`,
  },
  {
    id: 'animal-02-red-scarf-brachiosaurus',
    title: '蕾娜·黄色腕龙',
    file: 'fanying-qiyi/animals/animal-02-red-scarf-brachiosaurus.png',
    preview: 'animal-02-red-scarf-brachiosaurus.png',
    project: 'fanying-qiyi',
    scaleHint: '3D 写实毛绒 · 约 8–15m 巨物尾杀',
    voiceWhitelist: 'reina / 低沉恐龙闷哼',
    summary: '3D 写实毛绒六视图 · 蕾娜（深蓝短发红围巾）× 鹅黄色长颈腕龙（适合仰拍巨物尾杀）',
    defaultRequirements: `# 蕾娜·黄色腕龙（六视图资产）

- **外观与材质**：严格还原六视图中的 3D 写实短绒毛玩偶质感——蕾娜深蓝短发、暗红围巾、鹅黄色长颈恐龙身躯与浅黄背脊锯齿，强仰拍视角的巨型毛绒体量压迫感。
- **发声规则**：严禁说长中文，仅发“reina”或低沉可爱的恐龙闷哼。`,
  },
  {
    id: 'animal-03-goggles-spider',
    title: '汐奈·米白蜘蛛',
    file: 'fanying-qiyi/animals/animal-03-goggles-spider.png',
    preview: 'animal-03-goggles-spider.png',
    project: 'fanying-qiyi',
    scaleHint: '3D 写实毛绒 · 约 2–3m 宽',
    voiceWhitelist: '俏皮短哼 / 轻快爬行声',
    summary: '3D 写实毛绒六视图 · 汐奈（金发双马尾橙色护目镜）× 米白八足毛绒蜘蛛（微恐反差）',
    defaultRequirements: `# 汐奈·米白蜘蛛（六视图资产）

- **外观与材质**：严格还原六视图中的 3D 写实短绒毛质感——汐奈金黄双马尾、橙色护目镜与蓝橙蝴蝶结头饰、米白奶油色圆蛛腹与八条粗圆毛绒蛛腿。
- **发声规则**：严禁说长中文，仅发俏皮短叫声或拟声词。`,
  },
  {
    id: 'animal-04-goggles-hedgehog',
    title: '汐奈·圆球刺猬',
    file: 'fanying-qiyi/animals/animal-04-goggles-hedgehog.png',
    preview: 'animal-04-goggles-hedgehog.png',
    project: 'fanying-qiyi',
    scaleHint: '3D 写实毛绒 · 约 60–90cm',
    voiceWhitelist: '软萌哼唧 / 咕噜滚动声',
    summary: '3D 写实毛绒六视图 · 汐奈（金发双马尾橙色护目镜）× 棕白圆锥软刺毛绒刺猬',
    defaultRequirements: `# 汐奈·圆球刺猬（六视图资产）

- **外观与材质**：严格还原六视图中的 3D 写实短绒毛质感——汐奈金发双马尾、橙色护目镜与蝴蝶结、背部棕底米白尖圆锥毛绒软刺、米白肉垫小爪。
- **发声规则**：严禁说长中文，仅发软萌哼唧声。`,
  },
  {
    id: 'animal-05-kai-gorilla',
    title: '铠·棕红大猩猩',
    file: 'fanying-qiyi/animals/animal-05-kai-gorilla.png',
    preview: 'animal-05-kai-gorilla.png',
    project: 'fanying-qiyi',
    scaleHint: '3D 写实长绒毛 · 约 2.2–3.5m',
    voiceWhitelist: 'ki ki / 捶胸低吼',
    summary: '3D 写实长绒毛六视图 · 铠（暗红长发黑双角金耳环）× 棕红强壮大猩猩',
    defaultRequirements: `# 铠·棕红大猩猩（六视图资产）

- **外观与材质**：严格还原六视图中的 3D 写实蓬松长绒毛质感——铠酒红碎发、黑色双弯角、金色大耳环、黑铆钉尖刺项圈与臂环、深棕红厚实大猩猩身躯。
- **发声规则**：严禁说长中文，仅发“ki ki”或憨厚低吼。`,
  },
  {
    id: 'animal-06-kai-trex',
    title: '铠·棕红霸王龙',
    file: 'fanying-qiyi/animals/animal-06-kai-trex.png',
    preview: 'animal-06-kai-trex.png',
    project: 'fanying-qiyi',
    scaleHint: '3D 写实毛绒 · 约 2.5–6m',
    voiceWhitelist: 'ki ki / 霸王龙短吼',
    summary: '3D 写实毛绒六视图 · 铠（暗红长发黑双角金耳环）× 砖红横纹短手霸王龙',
    defaultRequirements: `# 铠·棕红霸王龙（六视图资产）

- **外观与材质**：严格还原六视图中的 3D 写实短绒毛质感——铠酒红碎发、黑双角、金耳环与铆钉项圈、砖红带深棕横纹双足直立毛绒霸王龙与超短前爪。
- **发声规则**：严禁说长中文，仅发“ki ki”或短促恐龙叫声。`,
  },
  {
    id: 'animal-07-braid-alpaca',
    title: '莉莉娅·白羊驼',
    file: 'fanying-qiyi/animals/animal-07-braid-alpaca.png',
    preview: 'animal-07-braid-alpaca.png',
    project: 'fanying-qiyi',
    scaleHint: '3D 写实羊羔绒 · 约 1.2–1.8m',
    voiceWhitelist: '冷淡轻哼 / 羊驼咩声',
    summary: '3D 写实卷毛绒六视图 · 莉莉娅（浅棕麻花辫绿眼）× 奶白羊羔绒羊驼配蓝绿披肩',
    defaultRequirements: `# 莉莉娅·白羊驼（六视图资产）

- **外观与材质**：严格还原六视图中的 3D 写实卷曲羊羔绒质感——莉莉娅浅棕麻花辫、绿眼冷淡神情、奶白卷毛躯干、蓝绿镶边宝石领饰与背部花边小鞍垫。
- **发声规则**：严禁说长中文，仅发轻哼或拟声短音。`,
  },
  {
    id: 'animal-08-braid-snail',
    title: '莉莉娅·蓝壳蜗牛',
    file: 'fanying-qiyi/animals/animal-08-braid-snail.png',
    preview: 'animal-08-braid-snail.png',
    project: 'fanying-qiyi',
    scaleHint: '3D 写实毛绒 · 约 60–120cm',
    voiceWhitelist: '慢吞吞轻叹 / 软萌呜声',
    summary: '3D 写实毛绒六视图 · 莉莉娅（浅棕麻花辫绿眼）× 乳白腹足配青蓝金边丝绒螺旋蜗牛壳',
    defaultRequirements: `# 莉莉娅·蓝壳蜗牛（六视图资产）

- **外观与材质**：严格还原六视图中的 3D 写实毛绒质感——莉莉娅浅棕麻花辫与一对蓝白渐变球尖蜗牛触角、乳白细腻短绒腹足、深蓝至青蓝丝绒金边大蜗牛壳。
- **发声规则**：严禁说长中文，仅发慢节奏轻叹或拟声词。`,
  },
  {
    id: 'animal-09-cap-chameleon',
    title: '绯云·粉紫变色龙',
    file: 'fanying-qiyi/animals/animal-09-cap-chameleon.png',
    preview: 'animal-09-cap-chameleon.png',
    project: 'fanying-qiyi',
    scaleHint: '3D 写实毛绒 · 约 70–130cm',
    voiceWhitelist: '酷飒短笑 / 吐舌拟声',
    summary: '3D 写实毛绒六视图 · 绯云（玫粉高马尾鸭舌帽）× 桃粉紫红波浪纹螺旋长尾变色龙',
    defaultRequirements: `# 绯云·粉紫变色龙（六视图资产）

- **外观与材质**：严格还原六视图中的 3D 写实短绒毛质感——绯云玫粉高马尾、深褐粉条纹鸭舌帽、桃粉底紫红波浪纹身躯与高卷螺旋长尾。
- **发声规则**：严禁说长中文，仅发俏皮短笑或吐舌拟声。`,
  },
  {
    id: 'animal-10-luohua-scorpion',
    title: '逻华·暗紫蓝蝎子',
    file: 'fanying-qiyi/animals/animal-10-luohua-scorpion.png',
    preview: 'animal-10-luohua-scorpion.png',
    project: 'fanying-qiyi',
    scaleHint: '3D 写实毛绒 · 约 1.2–2.2m',
    voiceWhitelist: 'hua hua / 蟹钳咔哒声',
    summary: '3D 写实毛绒六视图 · 逻华（深紫蓝长发宝蓝花饰）× 深靛蓝宝蓝大螯翘尾毛绒蝎子',
    defaultRequirements: `# 逻华·暗紫蓝蝎子（六视图资产）

- **外观与材质**：严格还原六视图中的 3D 写实短绒毛质感——逻华深紫蓝长发与宝蓝五瓣花饰金流苏、深靛蓝多足蝎身、宝蓝大螯钳与高翘金尾刺。
- **发声规则**：严禁说长中文，仅发“hua hua”或轻微拟声。`,
  },
  {
    id: 'animal-11-baiyuekui-yak',
    title: '白月魁（白老板）·雪白长毛牦牛',
    file: 'fanying-qiyi/animals/animal-11-baiyuekui-yak.png',
    preview: 'animal-11-baiyuekui-yak.png',
    project: 'fanying-qiyi',
    scaleHint: '3D 写实垂顺长绒毛 · 约 2–3.5m',
    voiceWhitelist: '清冷低哞 / 铃铛轻响',
    summary: '3D 写实长绒毛六视图 · 白月魁（可称白老板，银白短发弯角）× 雪白垂顺长毛高地牦牛',
    defaultRequirements: `# 白月魁（白老板）·雪白长毛牦牛（六视图资产）

- **外观与材质**：严格还原六视图中的 3D 写实雪白垂顺长绒毛质感——白月魁（可称白老板）银白冷漠短发、深灰褐弯曲大牛角、金色小牛铃铛与厚重白毛团牦牛躯干。
- **发声规则**：严禁说长中文，仅发沉稳牛哞或颈间铃铛声。`,
  },
  {
    id: 'animal-12-red-scarf-dachshund',
    title: '蕾娜·棕色腊肠犬',
    file: 'fanying-qiyi/animals/animal-12-red-scarf-dachshund.png',
    preview: 'animal-12-red-scarf-dachshund.png',
    project: 'fanying-qiyi',
    scaleHint: '3D 写实毛绒 · 长条身约 1–1.5m',
    voiceWhitelist: 'reina / 憨萌汪汪 / 哒哒小跑声',
    summary: '3D 写实毛绒六视图 · 蕾娜（深蓝短发垂耳暗红长围巾）× 巧克力棕极长身短腿腊肠犬',
    defaultRequirements: `# 蕾娜·棕色腊肠犬（六视图资产）

- **外观与材质**：严格还原六视图中的 3D 写实短绒毛质感——蕾娜深蓝短发与深棕毛绒垂耳、暗红围巾顺背铺展至腰臀、深巧克力棕超长条躯干配浅驼色短腿。
- **发声规则**：严禁说长中文，仅发“reina”或憨萌短汪汪声。`,
  },
] as const;

export function projectRoles(projectId?: string) {
  if (projectId === FISHING_PROJECT_ID) return [];
  if (projectId === FANYING_QIYI_PROJECT_ID) {
    return roleAssets.filter((role) => role.project === 'fanying-qiyi' || role.project === 'all' || role.project === 'fanying-both');
  }
  const group = projectId === FANYING_PROJECT_ID ? 'fanying' : 'guga';
  return roleAssets.filter(
    (role) =>
      role.project === 'both' ||
      role.project === 'all' ||
      role.project === group ||
      (group === 'fanying' && role.project === 'fanying-both'),
  );
}

export const builtinVoiceAssets: readonly BuiltinVoiceAssetDef[] = [
  {
    key: 'qiyi-voice-me',
    name: '我 · 主角男声',
    file: 'fanying-qiyi/voices/voice-me.mp3',
    project: 'fanying-qiyi',
    durationSec: 6.4,
    isDefault: true,
    notes: '主角“我”日常松弛男声参考（通常绑为 Audio 1），负责开场铺垫与互动吐槽。',
  },
  {
    key: 'qiyi-voice-nuonuo',
    name: '糯糯 · 角色萌音',
    file: 'fanying-qiyi/voices/voice-nuonuo.mp3',
    project: 'fanying-qiyi',
    durationSec: 3.2,
    isDefault: false,
    notes: '弗糯糯专属萌音（通常绑为 Audio 2）：台词只有“糯糯”，通过不同语气表达。',
  },
  {
    key: 'qiyi-voice-phoebe',
    name: '菲比 · 角色萌音（带拖音）',
    file: 'fanying-qiyi/voices/voice-phoebe.mp3',
    project: 'fanying-qiyi',
    durationSec: 10.1,
    isDefault: false,
    notes: '菲比专属萌音（通常绑为 Audio 3）：台词有“菲比~”“菲比啾比”“菲比比”，带可爱拖音与不同语气。',
  },
] as const;

export function projectVoices(projectId?: string) {
  if (projectId === FANYING_QIYI_PROJECT_ID) {
    return builtinVoiceAssets.filter((v) => v.project === 'fanying-qiyi');
  }
  return [];
}

export function planSources(projectId: string, storyId: string) {
  if (projectId === FISHING_PROJECT_ID) return [storyId, 'baseline-rules', 'rule-production', 'rule-video-prompt'];
  return [
    storyId,
    'baseline-rules',
    ...projectRoles(projectId)
      .filter((role) => !role.id.endsWith('-views'))
      .map((role) => role.id),
  ];
}
