# 噜咪工作台 · 开发协作规则（Codex、Claude Code、Gemini 共用）

本文件是参与本仓库开发的 AI（Codex、Claude Code、Gemini 等）和人工开发者的**唯一工作规则入口**。开始任何修改前先读完本文件，再读 [docs/项目总览.md](docs/项目总览.md) 和 [docs/开发日志.md](docs/开发日志.md) 最新的 3 条记录。

用户在会话中的最新明确指示优先于本文件。本文件与 `docs/归档/plan/` 下的旧计划冲突时，以本文件为准；`docs/归档/plan/` 是原始完整设计（含 27 条不变量、43 张任务卡、35 条旧故障），用于查某个模块的详细背景。

---

## 1. 每次开发必须做的三件事

### ① 开工前
1. `git status` 确认工作区干净；不干净先弄清楚是谁留下的改动（看开发日志最新一条），不要直接覆盖或丢弃。
2. 读开发日志最新 3 条，了解另一位开发者（Codex / Claude Code）刚做了什么、留下了什么未完成事项。
3. 在 `main` 上开发即可；较大或有风险的改动先建分支 `feat/<简述>` 或 `fix/<简述>`。

### ② 完成一次开发或更新后
1. 跑验证（见第 4 节），如实记录结果。失败就写失败，不要改断言、删测试来“通过”。
2. 在 [docs/开发日志.md](docs/开发日志.md) **最上方**追加一条记录（格式见该文件开头的模板）：做了什么、改了哪些文件、怎么验证的、还有什么没做/风险、如何回退。
3. 提交 git。日志和代码改动放在**同一个提交**里，提交信息格式：
   ```
   [Claude] 简短中文标题        或   [Codex] 简短中文标题

   - 改动要点 1
   - 改动要点 2
   验证：node scripts/verify.mjs 通过 63/63
   ```
   提交时用参数标明作者身份，不要改全局 git 配置：
   ```
   git -c user.name="Claude Code" -c user.email="claude-code@lumi.local" commit ...
   git -c user.name="Codex"       -c user.email="codex@lumi.local"       commit ...
   git -c user.name="Gemini"      -c user.email="gemini@lumi.local"      commit ...
   ```
   Gemini 的提交标题前缀用 `[Gemini]`。
4. 一次提交只做一件事。不要把不相关的改动混进同一个提交，方便单独回退。

### ③ 出问题需要回退时
- 撤销某一次提交（保留历史，最安全）：`git revert <提交号>`，然后在开发日志里记一条“回退 <提交号>，原因……”。
- 查某个文件是谁、哪次改的：`git log --oneline -- <文件>`，`git show <提交号>`。
- 发布版本打 tag（`v1.0.0` 等），可以 `git checkout v1.0.0` 查看任意已发布版本的代码。
- **禁止** `git push --force`、`git reset --hard` 已推送的提交、改写已推送的历史，除非用户明确要求。

---

## 2. 不可降低的产品底线（用测试守住）

这个工具会花用户的真钱生成视频。以下规则任何人都不能为了赶进度绕过：

1. **先记账后发送**：提交视频生成前，先把“提交意图”写入业务账本（SQLite），再发网络请求。所有创建请求只能经业务服务发出。
2. **结果不明不重发**：发出后没拿到回执、超时、崩溃，状态记为 UNKNOWN（可能已扣费），保留原记录和并发名额，只按原请求查询；禁止自动重发、换 ID 重提。只有确证请求没发出去，才允许接着发。
3. **批准 = 用户在对话里回复确认，不弹窗**（用户 2026-11-30 决定）：内置对话和外部 AI（Codex / Claude Code / Gemini）都一样，用户在对话界面回复确认（如“费用 13.50 元我确认，开始生成”或“先生成前两个”）。工具收到批准时必须核对：确认针对的是哪一份报价、哪几条、金额与报价一致。视频报价不设时间限制，任何一项对不上就拒绝并让 AI 把差异告诉用户。AI 不得在用户没有回复确认时自行发起批准；批准记录保存用户确认原话、报价号、金额和时间。可选的“每日生成预算上限”在设置里，默认关闭。
4. **批准绑定内容**：提示词、参考图 SHA、模型、条数、金额任一变化，批准失效，需要重新批准。
5. **业务账本是唯一真源**：任务、费用、批准、云端任务 ID 只以账本为准；画布、聊天只保存自己的内容。
6. **“继续”先找原批次，但新做永远可以直接新建**：已受理的查原任务，已成功的收原片；用户要新做的内容不要求关联旧任务。防重保护只针对“同一次提交”，不能挡住正常的新工作（旧版教训见复盘文档）。
7. **及时收片**：生成成功立即下载、校验 SHA；先写文件后登记；同名不同内容不覆盖。
8. **关闭窗口时正常退出**：主窗口右上角关闭会退出桌面应用和本机服务。任务状态保存在账本，下次启动沿原任务继续；更新前先安全排空在途任务并备份。
9. **分开记录**：生成、收片、AI 检查、人工审核、归档各自记录；没真正看/听过不能标“通过”。
10. **Key 安全**：两类 Key（AI 对话 Key、视频生成 Key）只在本机加密保存，不进数据库明文、聊天、日志、AI 上下文、git 仓库。

## 3. 开发安全边界

- 开发与测试只用**假模型、假视频平台**（`tests/fakes/`）。真实生成、真实扣费、上传、发布、推送 GitHub，都要用户在会话里明确同意。
- 不读取、不修改用户旧版噜咪工作台的安装目录、生产数据库、真实视频、个人 Key 和聊天记录。
- **GitHub 隐私**：不要把用户的 GitHub 账号名、邮箱、仓库地址写进代码、文档、开发日志、提交信息或任何外部请求；发布所需的仓库信息只放在发布配置一处（用户同意后填写）。在 GitHub 上只做与本项目开发相关的操作，不浏览、修改用户的其他仓库和账号设置。
- 换了新电脑：先按 [docs/换电脑开发.md](docs/换电脑开发.md) 准备环境，再开始开发。
- 自动化测试不能弹出或抢占前台窗口：Electron 相关测试必须设置 `LUMI_BACKGROUND_TEST=1`。不要自动双击 `启动开发版.cmd`。原生确认弹窗等前台人工验收，没有用户授权不要运行。
- 依赖只按锁文件安装（`--frozen-lockfile`）；新增或升级依赖要在开发日志里写明原因。
- DSH（DeepSeek Harness SDK）与 BeatDesign 使用 `build/component-lock.json` 锁定的版本。`vendor/beatdesign` 是 BeatDesign 的 fork（Apache-2.0，保留 LICENSE/NOTICE），改它要在 `vendor/beatdesign/LUMI_FORK.md` 里记录。
- 同步 SQLite 只能在 `services/workflow/src/db/worker.ts` 所在的专用 worker 里使用，其他地方异步调用。
- `build:release` 在发行条件（安装、更新、许可审查）满足前必须返回阻断，不要为了出包关掉检查。开发版不能冒充可正式制作视频的发行版。

## 4. 环境与验证命令

开发缓存（依赖、构建产物、测试数据）放在仓库**外面**，路径记录在本机 `.local/dev-paths.json`（不进 git）。本机已准备好的缓存是 `E:\Lumi-DevCache`。新电脑按 [docs/开发环境.md](docs/开发环境.md) 准备。

在仓库根目录（PowerShell）：
```powershell
$env:LUMI_BACKGROUND_TEST='1'
$node = (Get-Content -Raw .local/dev-paths.json | ConvertFrom-Json).node
& $node scripts/verify.mjs                 # 代码检查 + 类型检查 + 构建 + 全部核心测试
& $node scripts/probe-desktop.mjs          # 主界面离屏测试
& $node scripts/probe-canvas-ui.mjs        # 画布离屏测试
& $node scripts/probe-production-plan.mjs  # 制作方案流程离屏测试
& $node scripts/probe-video-flow.mjs       # 真实生成界面流程（假 AI + 假视频平台）：填 Key、报价、对话确认、收片存盘
& $node scripts/probe-mcp.mjs              # 外部 AI 接入：本机管道、报价确认、界面和收片（假视频平台）
& $node scripts/probe-mcp.mjs --qc-cut     # 使用离屏录制的黑白切镜样片验证自动质检
& $node scripts/probe-canvas-quote.mjs     # 画布发起报价、对话确认和已存盘视频节点
& $node scripts/probe-mcp.mjs --close-recovery # 主窗口关闭后退出，重开后继续查询和收片
& $node scripts/screenshot-ui.mjs          # 隐藏窗口截取主要页面到缓存 evidence/ui/
& $node scripts/test.mjs --card M0-05      # 只跑某张任务卡的测试
```
改了哪部分就至少跑 `verify.mjs` 加对应的探针。缺测试、跳过、未验不算通过。真实音画、安装升级这类需要人工的验收，单独写“待人工验收”，不能写成通过。

## 5. 代码约定

- TypeScript 严格模式；新写和修改的代码按正常格式书写（每行一条语句、合理换行、有意义的命名），不要压缩成超长单行。旧代码的格式整理单独提交。
- 渲染进程（renderer）不能拿到 Node 能力和 Key，只通过 preload 白名单命令和主进程通信。
- 新增视频模型 = 新增通道配置 + 适配器，不在业务流程里写死某个厂商。
- 界面文案用中文，面向不懂技术的创作者；SHA、批次 ID 等技术信息默认折叠。

## 6. 目录速查

| 位置 | 内容 |
|---|---|
| `apps/desktop/` | Electron 主进程、preload、React 界面 |
| `services/workflow/` | 后台业务服务：账本、报价、批准、派发、收片 |
| `packages/` | contracts（接口形状）、domain（状态与哈希）、providers（视频通道）、ui（主题） |
| `integrations/agent/dsh/` | 内置 AI 对话（DSH SDK）接入与工具 |
| `integrations/canvas/beatdesign/` | 画布接入探针与媒体 worker |
| `vendor/beatdesign/` | BeatDesign 画布 fork 源码 |
| `resources/materials/` | 五套剧情模板、两张角色参考图 |
| `tests/` | 测试卡、崩溃注入、假平台 |
| `scripts/` | 构建、验证、探针、发行检查 |
| `tools/` | 开发环境准备脚本 |
| `docs/` | 项目总览、工作流与目录规则、开发日志、开发环境、换电脑开发、设计稿（设计/）、验证证据（evidence/）、旧计划归档（归档/） |
