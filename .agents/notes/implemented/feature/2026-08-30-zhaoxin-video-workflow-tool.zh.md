# Agent Note: 昭信视频工作流工具

Status: implemented

[English](2026-08-30-zhaoxin-video-workflow-tool.md) | 中文

## 问题

`marketing` preset 能把文章转成微信公众号草稿，但宣传需求还需要基于同一份文案生成短视频。persona 行或 skill 可以描述「链接/文本 → 分镜 → 视频」的流水线，但多步骤顺序——来源抽取、分镜确认、逐镜图生视频、ffmpeg 拼接和本地交付——仍会停留在普通模型行为。现有 `zhaoxin_wechat_workflow` 止步于草稿箱，没有视频阶段。

## 决策

**由平行的有状态工作流工具持有视频工作流。** `@deepseek-ai/dsh-tool-zhaoxin-video-workflow` 在 `ctx.subagents` 与 `ctx.tools` 之上注册 `zhaoxin_video_workflow`，镜像 `tool-zhaoxin-wechat-workflow`。由 host 编排的工具持有运行记录，而非固定脚本。`marketing` preset 把它挂在文章工具旁边并开启 `web_fetch`；`standard` 不挂载它。

**一套 host 编排 + 三个子角色。** host 工具在 `recordDir` 下持有本地 JSON 运行记录，随后启动三个窄子智能体——分镜拆分（`zhaoxin-video-storyboard`）、图片提示词（`zhaoxin-video-image`）、图转视频提示词（`zhaoxin-video-clip`）——并自己通过配置的 `imageToolName` 与 `videoToolName` 生成图片和片段。分镜子智能体是唯一带工具的子角色：未粘贴文案时用 `web_fetch` 抓取 `sourceUrl`；图片与片段子智能体在空工具表下运行。调用 `imageToolName` 前，host 会从非空 `toolArgs.prompt` 或 `positivePrompt` 解析供应商 prompt，两者都为空时在本地失败。

**分镜带强制风格锁和确认闸门。** 拆分器产出 3–6 镜，每镜含 `{sceneId, caption, visualBrief, videoPrompt, duration}`，并硬性约束跨镜头风格统一。分镜先返回 `needs_storyboard_confirmation`；带上 `runId` 与 `confirmedStoryboard: true` 传入即进入图片与片段阶段。

**视频拼接 = 逐镜图生视频 + host 侧 ffmpeg。** 每张分镜图驱动 `videoToolName`（CogVideoX-3），host 层用 ffmpeg 拼接片段；用 `runId` 续跑时复用已完成的分镜。

**交付仅本地。** `video_ready` 返回 `videoPath` 与 `coverUrl`。上传微信公众号素材库推迟到后续版本。

## 曾考虑的替代方案

**给 `zhaoxin_wechat_workflow` 加视频分支。** 不采用：单一脚本会混合两种交付物和两套确认节奏；平行工具让每个固定脚本更小、可独立测试。

**仅用 skill 流水线。** 不采用：理由同文章工作流——skill 无法强制顺序、确认暂停或交付措辞。

**纯文生视频。** 不采用：单条 ≤512 字符的 CogVideoX prompt 无法满足多镜头分镜。

## 后果

`marketing` preset 获得一条有状态的宣传视频路径，`standard` 保持原有目录。该工具依赖 `web_fetch`（营销 preset 已开启）、配置为 `imageToolName`/`videoToolName` 的营销智谱媒体工具名，以及 PATH 上的 ffmpeg；复制 preset 时必须保留这些名称和 ffmpeg 依赖。host 工具持有运行记录、用 `runId` 续跑，且永不上传微信公众号素材库。
