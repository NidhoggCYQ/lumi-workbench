# 噜咪受控媒体画布实验分支

上游 BeatAPI/BeatDesign 0.2.5，commit 796d89f0f451b436877836f91392152f43c3e270，Apache-2.0。保留完整源文件、LICENSE 与 NOTICE。

改动：

- registry.ts 只注册 lumi-workflow；原 BeatAPI/mock 默认 provider 不注册。
- 新 generation-providers.ts 拒绝所有直接生成/状态访问，错误码 LUMI_WORKFLOW_REQUIRED，等待唯一业务桥。模型映射拆为纯数据，保留原校验并用 createServerOnlyFn 隔离服务端依赖。
- 注册表/效果测试对应默认 provider 名称调整，未知参数拒绝断言保持；MCP 测试使用自己的临时 SQLite 并等待子进程退出，不借用开发者数据库。
- 锁文件原 overrides 同步至 pnpm-workspace.yaml，适配项目固定 pnpm 11.25.0；依赖解析仍以 frozen lockfile 为准。

已在完整源码上构建与执行回归。5 项 FFmpeg 测试缺依赖未运行；上传/下载代理/配置/MCP 各通路尚未完成噜咪边界接管。这里不是 OS 沙箱，不得放生产 Key/个人资料或当正式服务发布。

源码位于 vendor，安装/生成文件/数据库/产物在聊天缓存的 beatdesign-work。根脚本 prepare:canvas 同步有哈希的源码副本；不能把缓存副本当权威源码。

## 第三轮增量（2026-11-20）

- 新增 `src/core/lumi/document-gateway.ts`：真实媒体文档绑定、UI/Agent 单 writer 租约、epoch/revision 校验、载荷绑定操作回执、同事务保存快照/回执/事件。
- `projects.ts` 增加可选内部事务连接参数，复用原快照检查；`schema.sqlite.ts` 增加 4 张 Lumi 表。准备脚本每次同步后重新生成工作 schema，避免旧缓存结构混用。
- 独立本地探针验证显式交接、租约过期、重复操作、并发版本、保存中途异常/强杀及跨进程恢复。原有上游短期回执表未替换；新入口自己的持久回执不按 24 小时清除。
- 这是底层入口，**上游 UI/MCP 写路由尚未全部切换**，不代表全编辑器已受这些保护，不启动生产服务。没有新增云生成能力。

## 第四轮增量（2026-11-20）

- 新增 `src/lumi` 与独立 Vite 入口，复用真实 `BeatCanvasShell`。静态素材打入构建，Tailwind 显式扫描上游组件。
- 原生命周期在受控上下文中改走唯一保存桥；上游默认路径保留供未嵌入场景回归。生成/上传在副作用前拒绝，遗留 REST 不启动。
- 新增 `applyUi`、原生 `shape:` ID 兼容，稳定回执与 UI/Agent 交接。独立媒体进程所有权、网络拒绝及崩溃后 fencing 不替代 OS 沙箱。
- 仅草稿编辑 UI 已接通；完整素材、分析、时间线、成果和上游服务器路由仍未开放。证据见根工程 `docs/画布融合与交接验收.md`。

## 画布与视频任务（2026-11-30）

- 嵌入界面沿用 `zh` 语言包，从工作台应用加载画布主题令牌。
- 提示词节点通过现有消息桥打开报价表单。模型与参考图选择由工作台处理，报价写入当前对话并由用户在对话确认。
- 已存盘成片由账本提供，只读结果节点使用工作台媒体协议预览，不写入画布草稿快照。上游 provider 仍由受控边界隔离。
