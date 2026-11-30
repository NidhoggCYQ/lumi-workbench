# Agent与画布接入协议｜LumiDesign v1

> 状态：完整产品开发计划，所有模块/接口/命令/测试为待创建与待验收目标，不是已实现应用。本次仅编写文档与静态HTML，没有启动模型、应用、生产任务或付费接口。

本路线只接DSH与BeatDesign，不引入第二助手。

## 1. 适配器与上游协议分层
下面`LumiDesign/v1`所有命令/工具/事件都是**本方案定义、待实现**，不是声称DSH/Pi/画布已提供的公共API。上游SDK原方法仅在末尾本路线小节列出；锁具体版本后做contract测试，不把内部HTTP或源码函数当稳定官方SDK。

应用项目ID、聊天ID、Agent sessionID、画布project/documentID、批次ID、jobID、attemptID、providerTaskID分别保存。一个项目多聊；一聊一session；多个聊可查询同项目，但只有持批次租约者能改该批。画布资源ID只指本机asset/version，云taskID只来自供应商可信回执。不得把一条聊天结束等价为一条视频完成。

## 2. 命令信封与资源Schema（设计v1）
```json
{"protocol":"LumiDesign/v1","commandId":"uuid","type":"RequestQuote","projectId":"p-demo","chatId":"c-demo","batchId":"b-demo","expectedRevision":4,"leaseEpoch":9,"payload":{"reviewId":"rv-demo","reviewRevision":2}}
```
JSON Schema等价约束：object/additionalProperties=false；protocol常量；commandId UUID；type为已注册枚举；ID非空长度≤200；expectedRevision/leaseEpoch非负整数；payload逐type独立Schema。body限额按元数据设计且可配置，不设旧64KiB硬上限；大批次按cursor分页、资源引用流式读取，不传大base64。请求太大返回`PAYLOAD_TOO_LARGE`和可执行分片策略，不丢原意图。
ResourceRef：`{resourceId,assetId,version,sha256,mediaKind,grantId}`；sha256为64hex、version正整数、mediaKind=text/image/video/audio/document；服务核项目归属/大小/格式/授权，客户端不得用同名路径代替。ResourceRef从已选普通文件或已有asset生成，不接受模型任意输入绝对路径。素材改版使旧报价失效，不追溯改已提交快照。

## 3. 只给Agent的业务工具（设计名，不等于上游工具名）
| 工具 | 输入必需字段（除公共project/chat/opId） | 输出 | 权限/副作用 |
|---|---|---|---|
| lumi_project_read | projectId | projectRevision/confirmedSettings/ruleRefs | 只读当前授权项目 |
| lumi_context_read | storyId/storyRevision | 全文或分页/ContextReceipt/source SHA/缺项 | 不含Key/私人他项目资料 |
| lumi_assets_search | roleId?/purpose?/tags?/cursor | matches/resourceRefs/歧义 | 只查已授权库，不全盘扫描 |
| lumi_story_draft | storyId/selectedBranches/requirements/expectedRevision | draftId/revision/needsConfirmation | 草稿写入，不能确认剧情代替用户 |
| lumi_batch_prepare | confirmedDraftId/jobs[]/resourceRefs | batchId/reviewId/revision | 形成审阅包，未提交 |
| lumi_quote_request | reviewId/revision | quoteId/exactness/amount/scale/currency/expiresAt/source | 精确报价；依赖收费动作须先经业务允许，否则报价阻塞 |
| lumi_generation_request | reviewId/quoteId/expectedRevision | WAITING_TRUSTED_APPROVAL或已有attempt摘要 | 只请求可信UI卡，不签批准、不裸POST |
| lumi_batch_query | batchId/cursor | 五维状态/已受理/未知保留/可执行动作 | 只查账本，必要query由业务统一限流 |
| lumi_media_command | documentId/documentRevision/operationId/ops[] | savedRevision/receipt或EDIT_BUSY | 受限媒体操作；调用付费相关操作重新走审阅链 |
| lumi_recovery_inspect | attemptId | 原请求/证据摘要/缺项 | 不报价、不新提交、不自动重生 |

工具输入均additionalProperties=false、字符串/数组按明确上界验证，分页总量不限制用户产量。危险字段`approved`/`trusted`/`videoApiKey`/`rawHttp`/`shell`/`filePath`不在工具Schema。用户偏好只能提议待确认，不自动写confirmed；日志输入输出脱敏。

工具调用/响应示例（示例数据）：
```json
{"tool":"lumi_generation_request","arguments":{"projectId":"p-demo","chatId":"c-demo","opId":"uuid","reviewId":"rv-demo","quoteId":"q-demo","expectedRevision":4}}
```
```json
{"status":"WAITING_TRUSTED_APPROVAL","reviewId":"rv-demo","quoteId":"q-demo","snapshotHash":"demo-hash-placeholder","expiresAt":"示例时间，不可当真实报价","actions":["openApprovalCard"]}
```
示例字符串仅说明形状，hash/expires生产须满足Schema而不能直接用此占位。Agent无需长时间悬挂tool；可信批准完成后的实际派发由业务服务管理，下一轮Agent查状态即可。

## 4. 不注册给Agent/画布的可信入口
`RecordUserApproval`仅可信批准窗→Main→服务：reviewId、quoteId、snapshotHash、nonce、expiresAt、actorGrant；Main服务核窗口/用户操作，事务内匹配一次nonce与快照版本并记录HMAC/签名证明。密钥仅本机生成存OS安全区，不在设计包/代码硬编码；这是应用批准证明，不是Windows代码签名证书。
受控`OpsReleaseReservation/OpsReturnQueue/OpsCancel`须用户明确选择目标/证据/理由并取得一次操作grant，GUI/CLI用相同gateway。CLI不能自造trustedActor，受控本机握手+用户显式确认/批准；如权限无法等价核验，只读诊断可用，写运维标阻塞。无开放原始SQL/任意网络/付费shell工具。

## 5. 媒体命令与生成拦截
设计媒体ops最少：addTextNode、attachResourceNode、connectNodes、moveNodes、renameAssetAlias、selectAssetVersion、openPreview、setTimelineClip、exportPreviewPlan。ops是语义操作，不接受任意JS或SQLite语句。每次带operationId+documentRevision，返回revision/变更ID/冲突差异。人工编辑持document lease，Agent语义写在revision和lease规则下交接；批次lease独立，不能拿UI布局锁当云任务名额。
媒体导入新文件需要用户资源选择许可；历史迁入视频是readOnlyExternalLink，播放器受控读取，绝不调用默认导入复制媒体。对视频重做/续段/云分析/上传参考等所有可能付费或外发路径建立拦截清单；首发未批准收费类型直接disabled并说明，不让上游默认模型报价绕过。
生成意图先回噜咪草稿/审阅流程；完成后向媒体文档投影`businessJobId/businessAttemptId/businessAssetId/businessRevision`。如上游必须有自己的job id，只能是`lumi-controlled`本地投影引用，不伪作真实providerTaskID，不独自派发/轮询/变更业务终态。文件写入/导出同样走ResourceGrant和计划授权。

## 6. 事件、重连与去重（设计v1）
```json
{"protocol":"LumiDesign/v1","eventId":"uuid","sequence":1201,"projectId":"p-demo","chatId":"c-demo","runId":"run-demo","commandId":"uuid","aggregateId":"b-demo","aggregateRevision":5,"type":"batch.acceptance_unknown","payload":{"attemptId":"a-demo","reservation":"held","code":"SUBMIT_TIMEOUT_UNKNOWN"}}
```
业务事件sequence由SQLite全局AUTOINCREMENT生成，与业务命令同事务入event/outbox。UI存lastAppliedSequence，重连请求afterSequence分页回放；重复eventId去重、断档停止增量转快照，快照携snapshotSequence防覆盖新事件；事件只通知，不重复执行command。过旧游标返回CURSOR_EXPIRED+快照，不能清空历史。Agent token增量单独streamSeq，最终消息有stable messageId；不是把每token进业务事务。上游Agent_END与业务完成明确分开。
画布投影消费者用(operationId,businessRevision)唯一回执，落盘后ACK再更新cursor；ACK丢失重放同语义命令返回旧回执。若未知能否写成功，查询原operation receipt，不换新ID再写。读/布局CAS冲突可回读重试；付费提交不属于此类重试。快照/事件校验版本和项目归属，不接受另一路线schema。

## 7. 租约/编辑冲突与故障策略
批次lease：holder入口/会话、leaseUntil、递增fencingEpoch；所有生产写在事务重验epoch，过期holder一律拒绝。到期只收回本地控制，不能释放UNKNOWN/已受理云任务。接管需用户确认与审计。
画布document lease：人工编辑与Agent语义编辑同一时刻单writer；只读查询可并行。先保存/确认revision→显式暂停编辑释放lease→应用AI变更/事件投影→重新获取lease显示新revision。若上游只能关闭项目窗口才释放，M0须证明可实现“保存并暂停编辑”或明确用户手动关闭再打开，未验收不得声称无缝同步；不能另起第二套Agent/存储躲冲突。
错误码分开：REVISION_CONFLICT、LEASE_BUSY、EDIT_BUSY、QUOTE_NOT_EXACT、QUOTE_EXPIRED、APPROVAL_REQUIRED、ACCEPTANCE_UNKNOWN、RESOURCE_DENIED、UPSTREAM_UNSUPPORTED、SDK_INCOMPATIBLE、SCHEMA_RECOVERY_REQUIRED；保存原HTTP/status/code/阶段耗时/关联ID（脱敏），不要统一未分类。上游超时不能仅改成更大的常数；服务端运行/客户端等待/查询分别计时。

## 8. DSH真实接口→噜咪适配映射
已读上游`packages/sdk/client/README.md` L12、28–32、56、69–82、99–113：`DeepSeekHarness`显式dshBin/dshHome/profile，`run(...,{onNotification})`、`harness.client`/JSON-RPC、`resumeSession(savedId)`、`close()`。启用`approvalRequests:true`后先装`client.onRequest`处理`approval/request`，缺处理failclosed；它不改变Session权限模式，也不等于噜咪费用批准！Native permission请求和业务quote批准是两道门。
事件有session树/managed descendants，普通run结果是到下一整体idle的活动区间，可能含steering，不保证一prompt独占因果；噜咪每聊一次活动/输入队列、保存message/opId并做相关性映射，不拿最后一句文本当任务回执。超时/observer错误不回滚runtime、不授权重试视频。恢复session用原home/workspace和savedId，缺失/占用拒绝不造新session冒充恢复。
最小探针序列（全部假模型假业务）：launch固定SDK/runtime→注册受限插件/工具与failclosed权限→创建session并记映射→订阅→聊天草稿→可信UI批准业务quote→假工具submit→记录sessionID/事件游标→正常关闭/强杀→同home resume→核账本/事件与会话恢复→POST不增长。工具通过审过插件或本地受控MCP注册，具体接入扩展钩子按锁定源码导出核实；本方案不编造`registerLumiTools`之类上游方法。
记忆：DSH会话/上下文摘要留专用home，摘要只帮助对话；项目确认偏好由噜咪表存、可改可追溯；业务状态每次读SQLite。安装Mnemon不等于启用可用，不是MVP必需。DSH本地jobs非业务恢复账本。原版UI双入口session占用/持久化锁若不能安全串行，不开放入口。

## 9. 可信批准的具体最小实现约束
可信批准页只展示业务服务读取的固定快照，禁任意HTML/外链/第三方脚本/聊天渲染；Main签名前再校验review/quote/hash/nonce/期限/活动窗口与权限。最终高风险确认建议由Main调用原生确认对话框呈现相同条数/费用/模型/快照短hash，并仅将原生返回值作为此次用户确认来源；不能相信renderer传`event.isTrusted`或一个自称用户的IPC。这样即便工具文本/普通聊天被注入，也只能请求展示确认，不能替用户点原生确认。OS/已被攻陷Main或管理员仍在剩余风险内，不能声称本机HMAC对抗一切篡改。


## 10. 补审后原批次/报价/媒体动作协议细化（噜咪设计v1草案revision2）
- `ResolveContinuation(projectId,chatId,sourceEventId,explicitRefs,filters,bindingRevision)`仅返回bound/needs_selection/not_found和候选revision；`BindExistingBatch`在服务认证项目/真实选择、CAS后记录绑定，不签批准、不新建batch/attempt。明确任务卡优先于旧绑定；无匹配返回说明，不以最近同名猜目标。“明确新做一次”才建新的RequestOrigin，且仍走完整审阅。
- `RequestQuote`先持久quoteRequestId并尽快返回LOCAL_RECORDED，网络/计算报价在独立安全队列；`GetCommandResult/GetQuoteStatus`读原命令/报价进度。原始命令号同号不同payload拒绝，同号重送不另建报价。quote回执先落库再发事件；不同稿/账号域/计价单位或过期不覆盖当前卡。未证明有远端quote查找能力就只查本地回执/显示受限，不能编造远端接口。
- 本地“入队已记录”只说明intent/outbox事务成功，不是平台已受理；providerTaskId以后由受理回执事件补齐。UI取消等待不撤销持久命令，不把本地等候timeout显示成未分类/可再发。查询/入队/报价/提交/接续分别记录分段耗时、触发入口、实际派发进程与correlationId。
- 画布现有正式节点生成按钮：已绑定job→查看原队列/原任务；独立草稿→初次审阅；改了内容→差异审阅受影响未发项。删卡/连线/布局/打开原型均不取消云任务、不删除作品、不新建批准；每一种快捷键/redo/右键/MCP别名须捕获业务服务计数，不能只测显式主按钮。
- `GetEligibility`返回allowedActions/reasonCodes、objectRevision、holdPolicyRevision、capabilityRevision、observedAt/最后可证阶段；客户端只展示，执行TX再算。界面未知原因明确缺什么证据，账号持有人需补证的提示按incident合并，不让每次查询弹一次。
- 新可信维护入口`SetOperationHold/ReleaseOperationHold`、`ConfigureFallback/ApproveRelocationPlan/RestorePreview/AdoptDocumentVersion`不注册模型普通工具，核用户明确动作、证据、版本、审计。model只能请求解释/展示卡；复制后台参数不能取得可信权限。
- 能力配置用verified_supported/verified_unsupported/unverified三态，键包含provider/adapter/API或CLI版本/accountScope/region/model；记录证据、核验时点、有效期、幂等window/作用域/隐藏POST retry、task/URL保留期、查询404语义。未验不当支持；本产品1.0仍默认UNKNOWN不重放POST，参考中的精确重放分支不是新增开关。
