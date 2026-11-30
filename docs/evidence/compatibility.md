# M0 实际兼容性与验证报告

测试环境：当前 Windows x64；数据全部为新工程合成资料。后台执行，不接真实 API。原方案 117 文件清单已核对，0 个 SHA 不一致，见 `plan-source.json`。

## 路线与组件

| 组件 | 固定实测版本 | 实际结果 | 尚不能推断 |
|---|---|---|---|
| Node | 24.22.0，项目专用副本 | SQLite worker 与 libSQL 可运行 | 发行用户无依赖安装已经完成 |
| Electron | 45.4.1 | 真实离屏桌面启动、聊天和重启恢复通过 | 原生批准/Win11 全矩阵/安装更新已通过 |
| DSH | 0.2.2-rc.5 / 2e39e70496aa02986ca6a820c5d497e816b69d7e | 真 SDK + 假模型原会话冷恢复、4 个业务读取 + 1 个受控本地媒体工具、工具记录恢复通过 | 用户个人插件可复用、长期记忆/RAG/上下文压缩全场景已验 |
| BeatDesign | 0.2.5 / 796d89f0f451b436877836f91392152f43c3e270 | 全源码、类型、受控草稿 UI、UI/DSH 交接、原操作回执和强杀/冷恢复通过 | 所有资源/时间线/生产功能、编码/解码及所有出口安全已验 |
| better-sqlite3 | 13.2.0 | 专用 Node worker 实际读写/崩溃恢复通过 | Electron 内嵌 Node ABI 或发行 ABI 已验 |
| @libsql/client / libsql | 0.14.0 / 0.4.7 | 专用 Node + 本地 VC Runtime 可查询和运行真实画布核心 | 系统 VC Runtime 已安装、允许直接分发所有 DLL |

完整版本和文件摘要在 `build/component-lock.json`、`build/development-runtime-lock.json`。原生 ABI 通过独立 Node 进程隔离，不把系统 Node 假称为发行依赖已闭包。

## 证据分层

- 核心：`pnpm verify`；严格测试禁止零项、skip/todo 冒充通过，最新核心为 61 项通过；第四轮证据看 `canvas-ui-integration.json` 与更新后的 `verification-summary.json`。第二轮独立证据仍保留。
- DSH：实际子进程 SDK 的新 session → 本地假模型响应/业务只读工具 → 关闭 → 同 sessionId 和工具记录恢复。没有只写一个“记忆”静态字符串当测试。
- 桌面：`pnpm check:desktop`，Electron `offscreen:true`、`show:false`，并校验背景模式拒绝原生批准。测试覆盖同会话恢复、草稿恢复、明暗、1000 行及未批准 POST=0。**没有测试真实付费。**
- 画布：`pnpm check:canvas`，真正的完整 fork 和 SQLite。两次独立 Node 进程验证图片 SHA/原 ID/节点/时间线/命令回执，旧 revision 拒绝、原命令重放无新增。网络与 TSX 启动管道均拦截并分类；上游媒体探针没有网络尝试。新增 `probe-document-gateway.mjs` 验证真实文档交接内核、快照/回执原子保存、载荷去重与强杀恢复；新增 `check:canvas-ui` 已通过 5 组真实离屏交互，验证 UI/DSH 保存交接和原操作回执恢复；媒体导入、时间线及生产写入尚未完整接通。
- 上游回归：432 总项，427 通过、0 失败、5 跳过。跳过的是缺 FFmpeg 的两项抽帧、两项音频滤镜、一项视频缩略图解码。**跳过不算通过，媒体验收仍未完成。**
- 原生批准：前台尝试未形成有效取消证据，`NATIVE_CANCEL_NOT_OBSERVED`；当前 PENDING。仅密码学 nonce/proof 和业务服务单元测试通过，不拿它们代替原生 UI 验收。

原始日志/截图/测试数据库在聊天缓存 `evidence`、`profiles`。工程目录保留摘要与日志 SHA，避免把用户运行数据混入源码。

## 依赖、许可与发行门槛

`build/dependency-inventory.json` 记录 1,438 个开发依赖身份及声明许可证，**它不是发行 SBOM 或许可结论**。DSH SDK 的完整开发安装仍包含未启用的 CLI/文档工具；最终运行闭包必须裁定并实测，不按“未启用”就删除锁中依赖。

需进一步审查：sharp Windows 包的 Apache-2.0 AND LGPL-3.0-or-later；jszip 的双许可选择；sqlite-wasm-kysely 未声明许可证；字体与所有发行文本。上游 MIT/Apache-2.0 LICENSE/NOTICE 保留，第一方源码目前为 UNLICENSED，未对外发布。

VC Runtime 下载来自微软官方入口，下载及使用 DLL 的 Authenticode 为 Valid / Microsoft Corporation；只提取到开发缓存，未执行系统安装器。微软对重新分发有许可条件，正式安装器不得直接假设本机开发提取等于可发行授权。来源：[官方最新运行库](https://learn.microsoft.com/en-us/cpp/windows/latest-supported-vc-redist?view=msvc-170)、[重新分发说明](https://learn.microsoft.com/en-us/cpp/windows/redistributing-visual-cpp-files?view=msvc-170)。

首次 Electron 安装脚本原生解压失败后，验证官方 ZIP SHA 并用标准 ZIP 解压用于实验；补齐专用运行时后，官方安装脚本复核成功。完整下载与可执行文件哈希登记，不修改安装清单绕过身份检查。

## 安全范围与具体缺口

- DSH runtime 的 JS 网络/子进程封锁和插件白名单是实验防线，**不是可运行任意恶意插件的 OS 沙箱**。文件权限、单独产品安装并存、重启后的所有隐式出口、升级机制和生产插件闭包仍待完整验收。
- BeatDesign 默认付费 provider 已解除注册，当前入口明确拒绝。源码中的上传、下载代理、存储设置和 MCP 原接口还未全部接到噜咪资源许可/任务服务，故没有作为正式浏览器服务开放给用户或提供生产 Key。
- 界面模型不是 DeepSeek 真实模型，未验证任何模型实时权限/余额/免费额度。不会把本地假报价当正式报价。
- 软件发布、更新清单信任/签名与公钥轮换、安装器、备份迁移/回退、干净机测试尚未实现/验收；发行命令保持拒绝。
