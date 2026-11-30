# 噜咪工作台 · Codex 开发任务书

> 版本 1 · 2026-11-30 · 编写：Claude Code
> 适用：Codex 接手开发；每完成一项由 Claude Code 审查、修正、优化。
> 起点提交：`a0e942c`（`verify.mjs` 72/72，四个界面探针全部通过）。

## 0. 怎么用这份任务书

1. 先读本文件第 1–6 章（项目、现状、架构、规则、环境），再按第 7 章的任务顺序开发。
2. 每个任务都写明了：目标、要改的文件、实现步骤、验收标准、必须新增的测试。照做即可，不需要再问需求。
3. 遇到本文件没写到、而且会影响费用、用户数据或安全的情况，**停下来写进开发日志的“待确认”**，不要自己猜。
4. 每完成一个任务：跑验证 → 在 `docs/开发日志.md` 最上方写一条记录 → 单独提交 git（提交标题以 `[Codex]` 开头）。不要把多个任务混进一个提交。
5. 必读文件：`AGENTS.md`（协作规则，必须遵守）、`docs/项目总览.md`（产品决策）、`docs/工作流与目录规则.md`（制作流程与目录规则）、`docs/旧工具实际使用复盘.md`（用户真实用法与旧工具教训）、`docs/开发日志.md` 最新 5 条。

---

## 1. 项目是什么

Windows 桌面软件，给公司内部做系列短视频的创作者用。角色：咕嘎、筋肉狗。五套剧情：工具替换、开门出现东西、奶茶整蛊、咕嘎捣乱、大型物体追逐。

一次制作：用户和 AI 对话说需求 → AI 读剧情全文和制作要求，写剧情预览 → 用户确认 → AI 写每条完整提示词并自查、修正、复查 → 按官方价目表报价（逐条 + 合计）→ **用户在对话里回复确认** → 提交到 Seedance（火山方舟）或 Wan 3.0（阿里云百炼）→ 跟进原任务 → 成片自动下载、校验、按目录规则存盘 → 检查、标题封面、人工审核、整理同步。

两种用法：内置 AI 对话（主入口）；在 Codex / Claude Code / Gemini 的对话里通过 MCP 操作（任务 T1）。

最终要发布到 GitHub，公司同事下载安装、填两类 Key（AI 对话 Key、视频生成 Key）即可使用；发布新版时用户收到更新提示（任务 T8）。

## 2. 已确认的产品决策（不要改）

| 事项 | 决定 |
|---|---|
| 视频模型 | 只接 Seedance（2.0 / 2.0 Fast / 2.0 Mini / 2.5 / 2.5 Flash）和 Wan（3.0 / 3.0 Prime）。不接 Magi |
| 报价 | 剧情确认、提示词写好后立即报价；按官方价目表在本地计算，写明价目表日期；生成后按平台实际用量对账 |
| 批准 | **用户在对话里回复确认，不弹窗**。内置对话读取用户本轮消息原话；外部 AI 必须传用户原话。核对确认词、否定词、金额、有效期 |
| 对话模型 | DeepSeek（默认）、通义千问、Kimi、GLM、Claude、GPT、Gemini、自定义 OpenAI 兼容接口 |
| 外部 AI | Codex、Claude Code、Gemini 等所有 MCP 客户端 |
| 计费页 | 分两块：AI 对话费用、视频生成费用 |
| 旧数据 | 不迁移；但保留剧情配置与制作工作流（含视频/数据文件夹规则） |
| 分发 | 发给同事：代码私有仓库，安装包放公开 Releases 仓库 |
| 隐私 | 不把用户 GitHub 账号名、仓库地址写进代码、文档、日志、提交信息 |

## 3. 当前进度（真实状态）

| 模块 | 状态 |
|---|---|
| 新界面（对话 / 画布 / 任务 / 作品；剧情与资料、计费、设置） | 完成 |
| 真实对话模型（OpenAI 兼容，Key 加密保存，用量计费） | 完成，未连真实厂商实测 |
| 视频模型目录、价目表报价、Seedance/Wan 适配器 | 完成，未真实试单 |
| 对话报价 → 回复确认 → 提交 → 跟进 → 下载存盘 | 完成（假平台验证） |
| 报价卡、快捷回复、真实任务列表、视频 Key/单价设置、计费 | 完成 |
| 规则库（制作要求、存放要求、AI制作工作流、数据分析要求） | 完成 |
| MCP 外部接入 | **服务端与管道完成；stdio 脚本、设置页、界面、测试未做（T1）** |
| 结果不明任务的人工处理 | 未做（T2） |
| 自动质检、标题封面、审核台 | 未做（T3–T5） |
| 后台常驻、安装包、自动更新 | 未做（T7–T8） |
| 画布改造 | 未做（T6） |

## 4. 技术栈与架构

### 4.1 版本（全部锁定，不要升级）

| 组件 | 版本 | 说明 |
|---|---|---|
| Node | 24.22.0 | 开发缓存里的私有 Node：`E:\Lumi-DevCache\runtimes\node-24.22.0\node.exe` |
| Electron | 45.4.1 | `E:\Lumi-DevCache\runtimes\electron-45.4.1\electron.exe` |
| pnpm | 11.25.0 | 依赖按三个锁文件安装 |
| TypeScript | 7.0.2 | 严格模式；`node_modules/typescript/bin/tsc --noEmit` |
| React | 19.3.1 | 渲染进程，esbuild 打包 |
| better-sqlite3 | 13.2.0 | 只在 DB worker 里同步使用 |
| zod | 4.6.7 | 所有输入校验 |
| Vitest | 5.1.1 | 单元/集成测试 |
| Playwright | 1.65.1 | Electron 隐藏窗口界面探针 |
| DSH（DeepSeek Harness SDK） | 0.2.2-rc.5 | 内置对话的 Agent 循环 |
| BeatDesign | 0.2.5 fork | 画布，`vendor/beatdesign` |

### 4.2 进程与数据流

```
Electron 主进程  apps/desktop/src/main/main.ts
 ├─ 窗口、preload 白名单（preload.ts）、Key 加密保存（safeStorage）、MCP 管道（mcp-pipe.ts）
 ├─ React 界面  apps/desktop/src/renderer/*（无 Node 权限，只能 window.lumi.call(命令)）
 └─ 业务服务（子进程）services/workflow/src/server.ts
      ├─ DB worker  db/worker.ts（唯一写 SQLite；模块 workspace.ts、ai.ts、production.ts 等）
      ├─ AI 模型路由  ai/openai-compatible.ts（调用厂商；Key 只在内存）
      ├─ 生产服务  production/service.ts（报价、确认、派发器：提交/跟进/下载存盘）
      ├─ 视频适配器  packages/providers/src/video/adapters.ts（方舟、百炼）
      ├─ 外部 AI 工具  mcp/external-tools.ts
      └─ DSH 进程（不能联网，没有 Key）integrations/agent/dsh/*
           模型调用经 model-router.mjs → 私有通道 lumi/llm.complete → 业务服务
           业务工具经 business-tools.mjs → lumi/tool.read → tools/read-bridge.ts
```

### 4.3 关键约定

- **界面调用服务**：渲染进程 `window.lumi.call(method, params)` → preload 白名单 → 主进程白名单 `methods` → 业务服务 `execute(method)`。新命令要同时加在 `preload.ts` 的 `allowed`、`main.ts` 的 `methods`、`server.ts` 的 `switch`。
- **账本命令**：业务服务 `ledger.call('模块.命令', 参数)` → `db/worker.ts` 按前缀分发（`workspace.`、`ai.`、`video.`）。新表放在对应模块文件开头的 `CREATE TABLE IF NOT EXISTS`。
- **AI 工具**：定义在 `integrations/agent/dsh/tools.json`（JSON Schema），实现在 `services/workflow/src/tools/read-bridge.ts`；工具名还要加到 `db/workspace.ts` 的工具记录枚举里。错误码只能是 `^[A-Z][A-Z0-9_]{2,80}$`（不要带冒号后缀，否则会被统一成 TOOL_READ_FAILED）。
- **任务状态**（`video_jobs.state`）：APPROVED → SENDING（发请求前落库）→ ACCEPTED / REJECTED / UNKNOWN → RUNNING → SUCCEEDED → SAVED；另有 FAILED、CANCELLED、EXPIRED。进程重启时 SENDING 一律改为 UNKNOWN。**UNKNOWN 永不自动重发。**
- **适配器错误约定**：只有平台返回 400/401/403/404 且带错误内容才抛 `VideoSubmitRejected`（未创建、未扣费）；其他任何错误都是结果不明。
- **目录规则**：`<视频总目录>\<M月D日>-<Seedance|Wan3.0>\<剧情类别>\<序号>-<视频名>-v<版本>.mp4`，同时建 `原片`、`废片`；序号接组内最大已用号；不覆盖同名文件。详见 `docs/工作流与目录规则.md`。

## 5. 开发规则（摘自 AGENTS.md，必须遵守）

1. 先记账后发送；结果不明不重发，不换 ID 重提。
2. 批准只来自用户在对话里的确认；AI 输出、工具参数不算。
3. 批准绑定报价号、条目、金额、有效期。
4. 业务账本是唯一真源；画布和聊天不存费用事实。
5. 成功即下载校验；同名不同内容不覆盖。
6. 开发和测试只用假模型、假视频平台（`tests/fakes/`）。**真实生成、扣费、上传、推送 GitHub 都需要用户在对话里明确同意。**
7. Key 只在本机加密保存，不进数据库明文、日志、AI 上下文、git。
8. Electron 测试必须设 `LUMI_BACKGROUND_TEST=1`，不弹窗、不抢前台。不要双击 `启动开发版.cmd`。
9. 不要删测试、改断言来“通过”。界面改版只允许改导航选择器，被检查的行为不能少。
10. 新写的代码按正常格式书写（不要压成长单行）。旧代码的格式整理单独提交（T9）。
11. 提交用：`git -c user.name="Codex" -c user.email="codex@lumi.local" commit`，标题 `[Codex] ……`，正文列要点和验证结果。

## 6. 环境与验证

### 6.1 本机

开发缓存已准备好：`E:\Lumi-DevCache`。仓库：`E:\Desktop\噜咪工作台-开发工作区\lumi-workbench`。

```powershell
cd E:\Desktop\噜咪工作台-开发工作区\lumi-workbench
$env:LUMI_BACKGROUND_TEST='1'
$node = (Get-Content -Raw .local/dev-paths.json | ConvertFrom-Json).node
& $node scripts/verify.mjs                 # 源码审计 + 类型检查 + 构建 + 全部测试（约 2 分钟）
& $node scripts/probe-desktop.mjs          # 主界面
& $node scripts/probe-canvas-ui.mjs        # 画布
& $node scripts/probe-production-plan.mjs  # 制作方案
& $node scripts/probe-video-flow.mjs       # 真实生成界面流程（假 AI + 假平台）
& $node scripts/screenshot-ui.mjs          # 截图到 E:\Lumi-DevCache\evidence\ui\
```

只跑某个测试文件（改代码后先 `scripts/build.mjs`，因为测试用的是构建产物）：

```powershell
& $node scripts/build.mjs
& $node node_modules/vitest/vitest.mjs run --config vitest.config.mts tests/cards/video-production.test.ts
```

### 6.2 新电脑

`powershell -ExecutionPolicy Bypass -File tools\Bootstrap-NewMachine.ps1 -Verify`（详见 `docs/换电脑开发.md`；会下载约 1–2 GB，先征得用户同意）。

### 6.3 网络提示

本机访问 `registry.npmjs.org` 会断开，安装依赖用 `registry.npmmirror.com`（脚本默认）。不要修改系统代理或 Clash 设置。

### 6.4 现有测试与假服务

| 文件 | 用途 |
|---|---|
| `tests/fakes/openai-server.ts` | 假的 OpenAI 兼容对话接口 |
| `tests/fakes/scripted-model.ts` | 可编排的假 AI（按用户话决定调哪个工具） |
| `tests/fakes/video-platforms.ts` | 假方舟 + 假百炼（可模拟成功、401、500、连接中断） |
| `tests/workflow-process.ts` | 像主进程一样启动业务服务子进程 |
| `tests/cards/video-production.test.ts` | 报价、确认、提交、存盘、不重发的完整测试（新测试照这个写） |
| `scripts/probe-video-flow.mjs` | 隐藏窗口界面全流程（新界面探针照这个写） |

---

## 7. 任务清单（按顺序做）

每个任务完成的统一标准：`verify.mjs` 全过、四个原有探针全过、本任务新增的测试/探针通过、开发日志已写、单独提交。

### T1 完成外部 AI（MCP）接入 —— 优先级最高

**目标**：用户在 Codex / Claude Code / Gemini 的对话里，用一条命令注册后，就能读剧情和规则、报价、在对话里回复确认后生成、查进度。工作台需要开着。

**已完成**：`services/workflow/src/mcp/external-tools.ts`（7 个工具）、`server.ts` 的 `mcpTools`/`mcpCall`、`apps/desktop/src/main/mcp-pipe.ts`（命名管道 + 令牌，连接信息写在 `<profile>/mcp/connection.json`）、`main.ts` 的 `externalAccess` 命令。

**要做**：

1. **新建 `integrations/mcp/lumi-mcp.mjs`**（纯 Node ESM，不加依赖）：MCP stdio 服务器。
   - 参数：`--connection <connection.json 路径>`（必填）。
   - stdin/stdout 使用换行分隔的 JSON-RPC 2.0（MCP stdio 传输）。stdout 只输出协议消息，日志写 stderr。
   - 处理方法：`initialize`（返回 `protocolVersion` 取客户端请求的版本、`capabilities: { tools: {} }`、`serverInfo: { name: 'lumi-workbench', version }`；记下 `params.clientInfo.name`）；`notifications/initialized`（忽略）；`ping`（返回 `{}`）；`tools/list`（向管道发 `{method:'tools'}`，返回 `{ tools }`）；`tools/call`（发 `{method:'call', params:{ sessionKey, client, tool: name, args: arguments }}`，结果包成 `{ content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] }`；错误返回 `{ content:[{type:'text', text: 中文说明 + 错误码}], isError: true }`）；未知方法返回 JSON-RPC 错误 -32601。
   - `sessionKey`：进程启动时 `crypto.randomUUID()`，整个进程不变。
   - 连接管道：每次请求前若未连接则读 connection.json → `net.connect(pipe)` → 发 `{type:'hello', token}` → 等 `{type:'ready'}`。读不到文件或连不上时，对 `tools/list` 和 `tools/call` 返回错误说明：“噜咪工作台没有打开。请先打开工作台，再重试。”
   - 请求 id 自增，按 id 匹配响应；单个请求超时 10 分钟（报价可能等模型）。
2. **设置页“外部 AI 接入”**（`apps/desktop/src/renderer/SettingsPage.tsx` 的 `external` 分区）：调用 `externalAccess`，显示三条可复制命令（加“复制”按钮，用 `navigator.clipboard.writeText`）：
   - Codex：`codex mcp add lumi -- "<node>" "<script>" --connection "<connectionFile>"`
   - Claude Code：`claude mcp add lumi -- "<node>" "<script>" --connection "<connectionFile>"`
   - Gemini CLI：在 `~/.gemini/settings.json` 的 `mcpServers` 里加 `{"lumi": {"command": "<node>", "args": ["<script>", "--connection", "<connectionFile>"]}}`（显示 JSON 片段）。
   - 说明文字：工作台需要保持打开；费用确认要在该 AI 的对话里回复，AI 会把原话交给工作台核对；可在“模型与 Key”页设每日上限（见第 4 步）。
3. **界面显示外部会话的报价**：外部会话的报价 `assistantId` 以 `mcp-` 开头，不对应任何消息。在 `main.tsx` 对话视图里，把“找不到对应消息的报价”按时间顺序显示在对话末尾（仍用 `VideoQuoteCard`）。左栏会话标题已是“Codex · 外部 AI”等。
4. **每日上限设置**：`VideoSettings.tsx` 增加“每日生成上限（元，留空不限）”输入，保存为 `dailyLimitFen`（元 × 100 取整）。
5. **测试**：
   - `tests/cards/mcp-external.test.ts`：直接启动业务服务子进程（`startWorkflow`），配置假平台（同 `video-production.test.ts`），调用 `mcpCall` 验证：`lumi_guide` 返回规则清单含 `rule-production`；`lumi_material_read` 读到 `tool-replace` 全文；`lumi_quote_create` 返回报价且平台 0 次提交；`lumi_quote_confirm` 无 `userConfirmation` → 参数错误；`userConfirmation:'这个怎么样'` → `VIDEO_CONFIRM_NOT_EXPLICIT`；金额不符 → `VIDEO_CONFIRM_AMOUNT_MISMATCH`；正确原话 → 提交 1 次、确认记录 `source` 为 `mcp:Codex`（client 传 `codex-mcp-client`）；`dailyLimitFen` 小于金额 → `VIDEO_DAILY_LIMIT_EXCEEDED`；同一 sessionKey 只建一个会话，换 sessionKey 建新会话。
   - `scripts/probe-mcp.mjs`（加到 `package.json` 的 `check:mcp`）：启动隐藏 Electron（同 `probe-video-flow.mjs` 配好假平台和视频 Key），等 `connection.json` 出现，`child_process.spawn(node, [lumi-mcp.mjs, '--connection', file])`，通过 stdin/stdout 发 `initialize`、`tools/list`（断言 7 个工具）、`tools/call lumi_quote_create`、`tools/call lumi_quote_confirm`（带原话）；等待任务 SAVED；断言窗口里出现“Codex · 外部 AI”会话和报价卡；断言用错误令牌连管道会被断开。
6. **文档**：在 `docs/项目总览.md` 的使用方式里写明注册命令；在 `AGENTS.md` 验证命令加 `probe-mcp.mjs`。

**验收**：上面测试和探针通过；实际在本机用 Codex 运行 `codex mcp add` 命令注册后能列出工具（这一步需要用户在场，写进日志“待用户验收”）。

### T2 结果不明任务的人工处理

**背景**：UNKNOWN 任务可能已在平台创建并扣费，但我们没拿到任务号；它会一直占用并发名额。旧工具的做法是让用户在原结果卡里填入平台任务号继续跟进。

**要做**：

1. 账本（`db/production.ts`）新增两个命令，都只允许从 UNKNOWN 出发，并写入操作记录表 `video_job_actions(id, jobId, action, detail, createdAt)`：
   - `video.attachTask {jobId, taskId}` → 状态改 ACCEPTED，`taskId` 写入，`nextPollAt=0`。若该 taskId 已被别的任务使用 → `VIDEO_TASK_ID_IN_USE`。
   - `video.markNotCreated {jobId, note}` → 新状态 `VOID_NOT_CREATED`（不占名额、不计费、可在任务页看到原因）。
2. 服务 `server.ts` 新命令 `videoAttachTask`、`videoMarkNotCreated`（主进程和 preload 白名单同步）。`attachTask` 之后先调用一次平台查询；若平台返回任务不存在（方舟 404 / 百炼 UNKNOWN），回滚为 UNKNOWN 并提示“平台查不到这个任务号”。
3. 任务页（`VideoJobsPanel.tsx`）在 UNKNOWN 行显示两个按钮：“填入平台任务号”（弹出行内输入框）和“我已在平台确认没有这条任务”（二次确认文字：“确认后这条不会再被查询，名额释放；如果平台其实已生成，费用仍会产生”）。按钮旁写明在哪里查：方舟控制台“视频生成任务”列表 / 百炼控制台“任务管理”。
4. `JOB_STATE` 增加 `VOID_NOT_CREATED: '已确认未创建'`；派发器并发统计只算 SENDING/ACCEPTED/RUNNING/UNKNOWN。
5. 测试：在 `video-production.test.ts` 或新文件里：drop 模式产生 UNKNOWN → `attachTask` 用假平台真实任务号 → 最终 SAVED 且提交次数仍为 1；`markNotCreated` → 名额释放（新确认的任务能提交）；从非 UNKNOWN 状态调用 → `VIDEO_JOB_STATE_CONFLICT`。

### T3 自动质检（切镜、抽帧、技术参数）

**背景**：旧工具的成片问题主要是切镜（常在提示词分段交界处）、角色变形、真人入镜；AI 只能看零散截图，听不了声音。

**方案**（不引入 FFmpeg）：

1. **技术检查**（业务服务，Node）：用 BeatDesign 依赖里已有的 `mediabunny` 只做解封装，读出时长、宽高、帧率、是否有音轨。若在 Node 中导入有困难，改在第 2 步的隐藏窗口里读。结果写入 `video_jobs.qcJson.technical`。
2. **抽帧与切镜检测**（主进程开一个隐藏 `BrowserWindow`，`show:false`、`offscreen:true`，加载本地页面 `apps/desktop/src/qc/qc.html`，经独立 preload 只接收一个文件 URL）：
   - 媒体访问：主进程注册自定义协议 `lumi-media://job/<jobId>`，只按账本里 SAVED 任务的 `filePath` 返回文件流（支持 Range），不接受任意路径。审核台（T5）也用这个协议。
   - 页面用 `<video>` 逐步 seek（每 0.25 秒），把帧画到 64×64 的 canvas，计算每帧灰度直方图（32 档）；相邻帧直方图差（L1 距离 / 像素数）> 0.5 且前后 2 帧都平稳的位置判为切镜，记录秒数。
   - 每秒取 1 帧缩放到 240 宽，拼成网格图（contact sheet），保存为 PNG 到应用数据目录 `qc/<jobId>.png`（不放视频目录）。
   - 返回 `{ cuts: [秒...], frames: n, contactSheet: 路径 }`。
3. 触发：任务变为 SAVED 后自动排入质检（主进程监听，或业务服务新增状态字段 `qcState: PENDING/DONE/FAILED`，由主进程轮询领取）。质检失败不影响收片，只记录“未核”。
4. 展示：报价卡和任务页在已存盘条目旁显示“切镜 N 处（4.6s、10.8s）”或“未发现切镜”，技术参数（时长/分辨率/有声音轨）。
5. 给 AI：新工具 `lumi_video_qc {jobId}`（内置和 MCP 都加），返回技术参数、切镜时间点和网格图路径。内置 AI 暂不支持读图片时，只返回文字结果。
6. 测试：用 `vendor/beatdesign/tests/fixtures` 里的测试视频（如没有带切镜的样本，用 canvas + MediaRecorder 在测试里生成一段前 1 秒黑、后 1 秒白的 webm，转成测试素材）验证能检测出 1 处切镜；技术参数正确；协议拒绝非 SAVED 任务和任意路径。
7. 暂不做：语音转文字核对台词（需要额外模型/服务，写进“后续”）。

### T4 标题与封面

1. 新 AI 工具 `lumi_video_title_set {jobId, title}`：保存到 `video_jobs.title`（新字段 `publishTitle`，不改文件名用的 `title`）；人工改过的标题不被 AI 覆盖（字段 `publishTitleSource: 'ai'|'user'`）。
2. 封面：在质检网格里选一帧（默认第一个完整露出两个角色的帧由 AI 指定秒数，工具 `lumi_video_cover_set {jobId, second}`），用隐藏窗口截取该秒原分辨率帧保存为 JPG，文件名与视频同 stem（`1-满院落叶清扫-v1.jpg`），放在视频同目录，不覆盖。
3. 报价卡/作品页显示标题和封面缩略图，用户可改标题（改后 `publishTitleSource='user'`）。
4. 测试：同 stem 命名、不覆盖、人工标题不被覆盖。

### T5 作品页审核台（真实任务）

1. 作品页（`review` 标签）顶部换成真实任务：左侧已存盘列表，中间用 `<video src="lumi-media://job/<id>">` 播放，右侧显示文件名、路径、标题、封面、质检结果、检查记录。
2. 操作：“通过并选择发布账号”（账号列表在设置里维护，文件名追加 `-<账号后缀>`，再次修改是替换不是追加）；“废弃”（文件移入同类别 `废片\`，状态记为废弃；移动前后校验 SHA，失败回滚）。所有文件操作写入 `video_job_actions`。
3. 用户要标记“已看完 / 已听”才能点通过（检查记录写明实际看过/听过，未听写“声音未核”）。
4. 原有模拟测试片面板保留在下方（M0 探针依赖它）。
5. 测试：通过/废弃后的文件位置与名称；账号后缀替换；SHA 校验失败时不移动。

### T6 画布（BeatDesign）改造 —— 较大，T1–T5 之后做

1. 中文化：`vendor/beatdesign/messages` 增加 zh-CN 或直接改 `src/lumi` 嵌入入口的文案；配色改用 `packages/ui/src/tokens.css` 的令牌（画布底 `#141416`、节点 `#1E1E22`、边 `#2E2E34`、品牌紫 `#6E56CF`）。
2. 生成按钮：当前 `vendor/beatdesign/src/lumi/browser-generation-providers.ts` 一律拒绝。改为：把选中提示词节点和参考图组成报价请求，经画布与主界面之间已有的消息桥交给业务服务创建报价，报价出现在当前对话里，由用户在对话里确认。画布里不新增任何直接调用平台的代码。
3. 生成完成后在画布上新增成片节点（引用已存盘文件，经 `lumi-media://` 预览）。
4. 修改 `vendor/beatdesign` 要在 `vendor/beatdesign/LUMI_FORK.md` 记录。保持 `probe-canvas-ui.mjs` 通过（必要时只改选择器）。

### T7 后台常驻（关窗不停任务）

1. 关闭主窗口时不退出：隐藏窗口，托盘图标（`Tray`）显示“噜咪工作台 · 生成中 N 条”；托盘菜单：打开、退出。
2. 退出时若有 APPROVED/SENDING/ACCEPTED/RUNNING/SUCCEEDED 任务，提示“还有 N 条在生成，退出后不会丢失，下次打开会继续跟进”。
3. 开机自启动为可选设置，默认关闭。
4. 测试：隐藏窗口模式下模拟关闭窗口，业务服务仍在运行、派发器继续 tick（探针里断言）。

### T8 安装包与 GitHub 自动更新

1. 新 appId：`com.lumi.workbench.v1`（与旧版不同，两者可共存）；产品名“噜咪工作台”。用户数据目录用 `app.getPath('userData')`，开发版继续用缓存 profile。
2. electron-builder（已在 devDependencies）生成 NSIS 安装包：打包业务服务、DB worker、DSH 依赖（`E:\Lumi-DevCache\dsh-runtime` 的锁定依赖）、画布构建产物、资源（剧情、规则、角色图）。打包清单用白名单，不能带 `.local`、测试、`参考资料`、开发缓存。
3. 自动更新：electron-updater，provider 为 GitHub，指向**公开的 Releases 仓库**。仓库所有者和名称只写在 `build/release-config.json`（由用户提供后填写，本任务先留占位并在日志写“待用户提供”）。检查到新版本时界面提示；用户确认后：停止新提交 → 等待在途任务进入安全状态（或用户选择稍后）→ 备份 SQLite（`VACUUM INTO` 到 `backups/` 并校验）→ 安装重启。
4. `scripts/release.mjs` 目前固定返回阻断：保留阻断逻辑，只有清单完整、许可清单（`build/dependency-inventory.json`）更新、安装测试通过时才放行。
5. 不要自己推送或发布 Release，打包产物交给用户确认后再发布。

### T9 旧代码格式整理

1. 加 Prettier（固定版本，`--save-exact`，用 npmmirror 安装），配置：`printWidth: 140`、`singleQuote: true`、`trailingComma: 'all'`。
2. 只格式化本项目自己的代码（`apps/`、`services/`、`packages/`、`integrations/`、`scripts/`、`tests/`），不碰 `vendor/`。
3. 单独一个提交，提交前后测试与探针结果必须一致，日志写明“纯格式化，无逻辑改动”。

### T10 真实试单前检查（给用户用，Codex 只准备材料）

写 `docs/真实试单清单.md`：用户填 Key 的位置、百炼业务空间 ID 的获取方法、建议的最小试单（Wan 3.0 480P 5 秒、或 Seedance 2.0 Mini 480P 5 秒，先报价看金额）、试单后要核对的点（平台控制台任务存在且只有一个、金额与报价对比、文件位置与命名、Seedance 2.5 Flash 模型 ID 是否正确）。**不要自己用真实 Key 调用。**

---

## 8. 已知问题与风险

| 问题 | 说明 |
|---|---|
| Seedance 2.5 Flash 模型 ID | `doubao-seedance-2-5-flash-261115` 只在第三方文章见到，设置里可改，试单时核对 |
| Wan 720P/1080P 单价 | 官方页未列出，需用户在设置里填写，否则不能报价 |
| Seedance token 估算 | 按官方公式（时长 × 宽 × 高 × 24 / 1024）估算，实际以平台 `usage.completion_tokens` 为准 |
| 境外模型网络 | 本机访问部分境外域名会断开，Claude/GPT/Gemini 能否直连待实测 |
| 回复整段返回 | 对话模型目前非流式，长回复要等完整结果 |
| M0 遗留 | `batches/attempts/nonces` 等模拟批次逻辑仍在，供原有测试使用，不要删；真实生成只走 `video_*` 表 |
| 视频 URL 24 小时有效 | 成功后必须尽快下载；应用长时间关闭会导致过期，过期后只能到平台控制台手动下载 |

## 9. 交接给 Claude 审查时要附带的内容

每完成一个任务，在开发日志里写清楚：

1. 改了哪些文件、为什么这样做（特别是偏离本任务书的地方）。
2. 跑了哪些验证命令、结果（贴通过数量）。
3. 新增的测试覆盖了哪些情况、哪些没覆盖。
4. 需要用户人工验收的点。

Claude 审查重点：费用与重复提交相关的状态转换、Key 与路径安全、错误时是否保留证据、界面文字是否会误导用户（尤其“已扣费/未扣费”）、测试是否真的检查了行为。

## 附录 A · 外部平台接口摘要（2026-11-30 读取官方文档）

**火山方舟 Seedance**

- 创建：`POST https://ark.cn-beijing.volces.com/api/v3/contents/generations/tasks`，`Authorization: Bearer <Key>`。体：`model`、`content`（`{type:'text',text}`；参考图 `{type:'image_url', image_url:{url}, role:'reference_image'}`，url 可为 `data:image/png;base64,...`）、`resolution`（480p/720p/1080p）、`ratio`、`duration`、`generate_audio`、`watermark`。返回 `{id}`。
- 查询：`GET …/tasks/{id}`，`status`：queued/running/succeeded/failed/cancelled/expired；成片 `content.video_url`（24 小时有效）；用量 `usage.completion_tokens`。
- 取消：`DELETE …/tasks/{id}`（仅 queued 可取消）。
- 价格（元/百万 token，不含输入视频）：2.5：70（480p/720p）、77（1080p）；2.5 Flash：46；2.0：46、51（1080p）；2.0 Fast：37；2.0 Mini：23。

**阿里云百炼 Wan 3.0**

- 创建：`POST https://{WorkspaceId}.cn-beijing.maas.aliyuncs.com/api/v1/services/aigc/video-generation/video-synthesis`，头 `Authorization: Bearer <Key>`、`X-DashScope-Async: enable`。体：`model`（wan3.0-video / wan3.0-video-prime）、`input.prompt`、`input.media`（`{type:'reference_image', url}`，可 base64）、`parameters`（`resolution` 480P/720P/1080P、`ratio`、`duration` 2–30、`audio`、`prompt_extend`（我们设 false，保证按原提示词）、`watermark`）。返回 `output.task_id`。
- 查询：`GET https://{WorkspaceId}.cn-beijing.maas.aliyuncs.com/api/v1/tasks/{task_id}`，`output.task_status`：PENDING/RUNNING/SUCCEEDED/FAILED/CANCELED/UNKNOWN；成片 `output.video_url`（24 小时有效）；用量 `usage.output_video_duration`、`usage.served_model`。建议约 15 秒查询一次。

## 附录 B · 主要命令清单（界面 → 服务）

| 命令 | 作用 |
|---|---|
| `overview`、`getChat`、`chat`、`newChat`、`saveDraft` | 项目、会话、发消息（`getChat`/`chat` 返回附带 `videoQuotes`） |
| `aiSettings`、`saveAiSettings`、`setAiKey`、`aiTest`、`aiUsage` | 对话模型设置、Key、测试连接、用量 |
| `videoSettings`、`saveVideoSettings`、`setVideoKey` | 视频通道设置、Key、单价、目录 |
| `videoJobs`、`videoJob`、`revealVideo`、`videoTick` | 任务列表、单个任务、打开文件夹、手动推进派发器（测试用） |
| `externalAccess` | 外部 AI 注册命令所需路径 |
| `mcpTools`、`mcpCall` | 仅经 MCP 管道调用（不在界面白名单里） |
| `setSecrets` | 仅主进程推送 Key（不在界面白名单里） |
