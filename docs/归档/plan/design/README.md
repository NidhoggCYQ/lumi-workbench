# 设计材料索引

> 状态：完整产品开发计划，所有模块/接口/命令/测试为待创建与待验收目标，不是已实现应用。本次仅编写文档与静态HTML，没有启动模型、应用、生产任务或付费接口。

## 最终主壳方向
[00-主聊天工作台.html](00-主聊天工作台.html)：左项目/组内多聊、主消息/工具/可信批准、媒体工作标签、同步/未知/恢复/错误。

[完整UI规范与功能追踪](界面规范与功能追踪.md)和[产品文档](../01-完整产品开发文档.md)控制实现；01–04只保制作模块，不当最终全应用主壳。

## 制作模块参考（历史HTML/PNG，示例金额不是真实价格）
- [01-batch-create.html](01-batch-create.html) / [01-batch-create.png](01-batch-create.png)
- [02-queue.html](02-queue.html) / [02-queue.png](02-queue.png)
- [03-review.html](03-review.html) / [03-review.png](03-review.png)
- [04-assets.html](04-assets.html) / [04-assets.png](04-assets.png)
- [历史四页总览](00-overview.png)

## 令牌与说明
[tokens.css](tokens.css) / [tokens.js](tokens.js)是视觉规范起点；[历史评审说明](design-review.md)已注明新主壳覆盖旧假设。tailwind.js/lucide.js仅本地原型依赖，不等于生产必须使用此构建。

## 辅助mockups
- [a-production-chat.html](mockups/a-production-chat.html)
- [a-production-chat.png](mockups/a-production-chat.png)
- [b-task-center.html](mockups/b-task-center.html)
- [b-task-center.png](mockups/b-task-center.png)
- [c-review-grid.html](mockups/c-review-grid.html)
- [c-review-grid.png](mockups/c-review-grid.png)
- [d-update-popup.html](mockups/d-update-popup.html)
- [d-update-popup.png](mockups/d-update-popup.png)

## references：外部产品视觉借鉴，不进公开发行白名单
- [01-moneyprinterturbo-webui.jpg](references/01-moneyprinterturbo-webui.jpg)
- [02-narratoai-2.png](references/02-narratoai-2.png)
- [02-narratoai-index.png](references/02-narratoai-index.png)
- [03-trigger-trace-view.png](references/03-trigger-trace-view.png)
- [04-shadcn-admin.png](references/04-shadcn-admin.png)
- [05-lobechat-1.webp](references/05-lobechat-1.webp)
- [05-lobechat-2.webp](references/05-lobechat-2.webp)
- [06-comfyui.png](references/06-comfyui.png)
- [07-shadcn-tasks.png](references/07-shadcn-tasks.png)
- [08-shadcn-dashboard.png](references/08-shadcn-dashboard.png)
- [09-linear-issues.png](references/09-linear-issues.png)
- [13-videogen-interface.webp](references/13-videogen-interface.webp)
- [14-dribbble-vidgen.png](references/14-dribbble-vidgen.png)
- [15-vynex-dashboard.webp](references/15-vynex-dashboard.webp)

## img：演示场景，不是批准随产品发行的角色图清单
- [chase.jpg](img/chase.jpg)
- [door.jpg](img/door.jpg)
- [milktea.jpg](img/milktea.jpg)
- [mischief.jpg](img/mischief.jpg)
- [ref-dahuang.jpg](img/ref-dahuang.jpg)
- [tool.jpg](img/tool.jpg)

旧legacy-screens可能含实际历史信息，本独立文档包不复制；本包仍保留现有四页制作原型/更新弹窗/参考图/tokens和已确认两角色素材。真实打包只按materials资产白名单，不能整文件夹扔公开仓库。

## 用户上传参考补审
主聊天HTML已补原批次绑定/纯排期、晚报价、应急收片/转存、动作Hold与设置状态示例；[采纳证据](../references/Codex参考方案补审与采纳清单.md)及界面规范§7说明与任务/测试对应。颜色和指定画布不被旧案替换。
