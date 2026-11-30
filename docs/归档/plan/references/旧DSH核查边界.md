# 留存DSH安装核查的记忆/执行边界（私有静态参考）

核查样本0.2.2-rc.1/nightly Windows x64，不是本方案已验收runtime；未读取会话、Key或用户数据库。这里重新摘记00–04报告，不复制164个静态资源或个人安装。

| 核查所见 | 原证据模块/行 | 对本方案意义 |
|---|---|---|
| SDK stdio JSON-RPC，prompt只持久入队，wait为空闲非云视频完成 | dsh-sdk-protocol README.zh L42–78 | SDK可研究，不能用idle代视频终态 |
| 精确sessionId与同home恢复 | dsh-session-persistence-jsonl README.zh L32、57–87 | 专用`<DSH_HOME>/sessions/--<normalized-cwd>--/<encoded-session-id>/session[.vN].jsonl[.zstd]`，不是本机隐私路径 |
| compaction摘要/工具裁剪/图片offload | dsh-compaction-basic README.zh L28–32、84–88、241 | 摘要不完整原文/无限记忆，不作账本 |
| session_projcache为派生；全文SQLite存在但默认不开 | base patch L149–185；session-query-sqlite index.js L85–136 | 表search_state/persisted_sessions/FTS persisted_docs/live_docs仅静态所见，不等于实际用户历史已存SQLite |
| jobs-local运行态在内存，退出不恢复 | dsh-jobs-local README.zh L28–32、55–67 | 噜咪业务SQLite/outbox不可省略 |
| 工具并行10与owner jobs10是内核设置 | agent-loop README.zh L55；jobs-local README.zh L44 | 不等于百炼云5，不能拿它当生产限流 |
| 默认全权限/插件安装/SDK重启边界 | permission presets；plugin-manager README.zh L31–40、124–132；sdk-app L38、72 | 按白名单裁剪，依赖闭包构建，不能默认全开 |
| 关窗口是隐藏非退出 | desktop lib/main.js L21108–21119 | 停机升级要确认实际退出含托盘后台 |
| Mnemon等包已安装，但未确认启用/依赖/效果 | 核查报告01的插件metadata范围 | 不是MVP必选，不声称已有永久项目记忆 |
| JSON/KV缺跨进程锁/批量崩溃原子性 | dsh-storage-json README.zh L142–145 | 不回退成大JSON业务账本，双入口写必须验证 |

本路线将DSH作为候选执行内核，但上表不能直接验收0.2.2-rc.3；M0须对锁版本重测。原版UI同session共用待验证，失败禁入口。

原始核查报告快照SHA256（仅标识，不附个人数据）：
- 00-核查结论.md：`14deef184176cc86f3c0912728d93afbc70342a88cbddce1248e99bd064d104c`
- 01-安装与执行机制证据.md：`021cc0ad96b3df6aa0e3bb2014a12eee3f56a6379b9df6616cc91477eb02064f`
- 02-上下文持久化与记忆.md：`7a367db3f8b114cd31b26183cf684bc59c8b17bbae1b65bbbbaee7a92046580a`
- 03-集成路线与最小验证.md：`d6935a3f46f1cfb46cbf75591db125c8607de8366304208f18b8ddb97dcd3b9c`
- 04-核查范围与证据清单.md：`5e4a88174f64af6ae667deb733bdfbd340a95e03102a9e8b0988ab561edd6b5b`
