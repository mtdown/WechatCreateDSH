# Agent Note: 昭信微信公众号工作流工具

Status: implemented

[English](2026-08-30-zhaoxin-wechat-workflow-tool.md) | 中文

## 问题

`marketing` preset 需要一条面向“一句话生成微信公众号文章草稿”任务的硬性工作流。persona 指令和公众号写作 skill 可以引导模型，但路由、反复确认、图片启动时机、子智能体权限和局部续跑仍是普通模型行为。第一版固定脚本实现会在人工反馈后重启完整 workflow，导致已确认正文和已生成图片可能被重新计算，而不是从上次状态继续。

## 决策

**由专用有状态 workflow 工具持有文章流程。** `@deepseek-ai/dsh-tool-zhaoxin-wechat-workflow` 在 `ctx.subagents` 和 `ctx.tools` 之上注册 `zhaoxin_wechat_workflow`。随附的 `marketing` preset 挂载它；随附的 `standard` preset 不挂载它。

**规划从写作中拆出。** 主智能体在第一次调用工具前使用 `zhaoxin-wechat-planner`。该 skill 选择文章类型、写正文清单、生成图片清单，并创建 `writerTaskPrompt`。`zhaoxin-wechat-writer` skill 收窄为正文写作子角色，只遵循传入的 planner 结果，不再重新路由。

**workflow 通过 `runId` 记录状态。** 第一次调用必须传 `plan`，并默认在 `.dsh/zhaoxin-wechat-workflows/` 下写入 JSON 快照。后续调用传 `runId`，复用已锁定正文、已生成图片和 planner 输出。只有人工否决的图片会被标记为需要重生成。

**子智能体职责窄，且只有写作角色可访问 skill。** 工具只启动三类子智能体：正文写作、正文安全检查、单图提示词写作。正文写作子智能体只获得 `skill` 工具，用来加载打包的 `zhaoxin-wechat-writer` 指令和清洗示例。正文安全检查和单图提示词子智能体接收空工具允许列表。文件写入、记录更新和图片工具调用留在宿主工具层。

**文本循环和图片循环分离。** 文本循环写作或修订正文，然后由安全检查子智能体只检查涉黄、暴力、违法内容。只有正文锁定后才启动图片生成。图片循环一次处理一张图，完成后返回 `needs_image_review` 等待人工目检；当前模型不能可靠看图时，不做机器图片审核。

## 曾考虑的替代方案

**只保留 skill 指令。** 不采用：skill 是模型指令和资源，不是受约束的编排边界。用户需要硬顺序、状态复用和子智能体权限限制。

**直接使用通用 `workflow` 工具。** 不采用：通用工具允许模型为每次 run 编写脚本。该 workflow 需要部署侧拥有的状态和记录更新，不应由被编排的同一次模型调用改写。

**先升级通用 workflow 引擎。** 不采用：本次直接故障在一个业务 workflow 中。等这个 workflow 证明所需状态词汇后，通用 journal/resume 接口仍可再抽象。

**让 writer 子智能体生成图片或写文件。** 不采用：这会把内容生成和副作用耦合在一起，并让局部续跑更难判断。宿主层拥有文件和图片工具调度。

## 后果

营销会话获得一条有状态公众号文章 workflow。首轮更显式，因为主智能体必须调用 `zhaoxin-wechat-planner` 并传入 plan；后续轮次可用 `runId` 跳过完整重跑。草稿箱上传重新拆回发布流程；当正文和人工通过的图片准备完成后，该 workflow 返回 `ready_to_upload`。
