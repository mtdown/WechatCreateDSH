# @deepseek-ai/dsh-tool-zhaoxin-video-workflow

[English](README.md) | 中文

面向模型的 `zhaoxin_video_workflow` 工具为 `marketing` preset 运行有状态的昭信教育微信公众号宣传视频工作流。主智能体传入文章链接或粘贴文案；工具持有本地运行记录，把文案拆成带风格锁的分镜，逐镜生成一张图，再把每张分镜图转为一段视频片段，在人工确认分镜后用 ffmpeg 拼接成一份本地保存的宣传视频。它是叠在 `ctx.subagents` 与 `ctx.tools` 上的普通插件；`standard` preset 不会获得视频策略。

## 契约

`zhaoxin_video_workflow({ sourceUrl?, copy?, runId?, confirmedStoryboard? })` 需要调用方 Agent，因为该 Agent 会作为子会话父级并提供运行记录的工作目录。首次调用时必须提供 `copy` 或 `sourceUrl`；后续调用用 `runId` 续跑。

首次调用会默认在 `.dsh/zhaoxin-video-workflows/` 下写入一份 JSON 记录。记录保存来源、分镜、逐镜的图片与片段生成状态，以及最终视频路径。续跑时复用已完成的分镜，不会重新拆分来源或重复生成已存在的片段。

工作拆成三个子智能体角色。分镜子智能体必须使用 `zhaoxin-video-storyboard` skill；它是唯一一个在未提供文案时可用 `web_fetch` 抓取来源 URL 的子智能体，然后把文章拆成 3–6 镜并强制风格统一。图片子智能体必须使用 `zhaoxin-video-image` skill，把某一镜的画面要求转成图片工具参数。host 调用 `imageToolName` 前会从 `toolArgs.prompt` 或 `positivePrompt` 解析出非空供应商 `prompt`；两者都不存在时，工作流会在分发图片工具前失败。片段子智能体必须使用 `zhaoxin-video-clip` skill，把某一镜的图片转成图生视频参数。host 工具层串行调用配置好的图片与视频工具，记录每个结果，并用 ffmpeg 拼接片段。

首次运行在人确认前返回 `needs_storyboard_confirmation`。带上 `runId` 与 `confirmedStoryboard: true` 传入即进入图片与片段生成，随后拼接。终态 `video_ready` 携带 `videoPath` 与 `coverUrl`，仅本地保存。

成功终态信封是 `{ runId, recordPath, agentsStarted, result }`。`result.status` 是 `needs_user_input`、`needs_storyboard_confirmation`、`needs_revision` 或 `video_ready` 之一。`video_ready` 必须带非空 `videoPath`；渲染文案说明视频仅本地保存、未上传微信公众号素材库。

## 配置

| 键 | 默认值 | 含义 |
|---|---|---|
| `toolName` | `zhaoxin_video_workflow` | 面向模型的工具名。 |
| `subagentProvider` | `spawn` | 每次子 Agent 调用使用的提供方。 |
| `maxTotalAgents` | `12` | 单次工具调用最多启动的子 Agent 调用数。 |
| `maxResultChars` | `16000` | 返回给父级模型的渲染结果最大字符数。 |
| `imageToolName` | `mcp__zhipu_media_marketing__generate_image` | host 层为每张分镜图调用的工具。 |
| `videoToolName` | `mcp__zhipu_media_marketing__generate_video` | host 层为每段分镜片段调用的工具。 |
| `recordDir` | `.dsh/zhaoxin-video-workflows` | 运行记录目录；相对路径在父会话 cwd 下解析。 |

## 模型体验

### 工具系统提示

#### 模型会看到什么

插件挂载后会加入一个 `tool:zhaoxin_video_workflow` 系统提示段。

##### 系统提示原文

```markdown
Use the zhaoxin_video_workflow tool ONLY for Zhaoxin Education WeChat promotional-video workflows that need copy extraction, storyboarding, per-scene image generation, image-to-video clips, and local concatenation. It stops for missing copy, storyboard confirmation, and revision failures; it never uploads to the WeChat material library on its own. For WeChat article drafting use zhaoxin_wechat_workflow.
```

#### Token 影响

插件挂载期间固定；只有把 `toolName` 配成其他值时，这段文本才变化。

#### KV Cache 影响

在同一个 preset 和 `toolName` 下，该段保持前缀稳定；变更挂载或工具名会改变提示前缀。

### 工具 schema

#### 模型会看到什么

工具 schema 出现在生成的 [tool catalog](../../../docs/tool-catalog.md#deepseek-aidsh-tool-zhaoxin-video-workflow) 中，包含 `sourceUrl`、`copy`、`runId` 和 `confirmedStoryboard` 参数。

#### Token 影响

工具挂载期间固定，配置的工具名替换除外。

#### KV Cache 影响

在同一个 preset 和 `toolName` 下，该 schema 保持前缀稳定；挂载或隐藏工具会改变提示前缀。

### 工具结果

#### 模型会看到什么

工具结果会渲染 workflow 状态、需要人工回答的问题、分镜状态、封面位置，以及可用时的本地最终 `videoPath`。

#### Token 影响

随数据变化，并受 `maxResultChars` 限制；过长结果会以本包的截断提示结尾。

#### KV Cache 影响

每次工具调用独立；运行记录或分镜状态变化会改变该次调用渲染出的结果。

## 已知限制和延期工作

- **仅本地交付**：工具不上传微信公众号素材库；上传推迟到后续版本。
- **仅营销 preset**：随附的 `standard` preset 不挂载该工具。
- **需要 `web_fetch`**：分镜子智能体用继承的 `web_fetch` 工具抓取 `sourceUrl`，因此挂载处必须启用 `web_fetch`（`marketing` preset 已启用）。否则仅 URL 调用会以「未知工具」响亮失败。
- **需要 ffmpeg**：拼接依赖 PATH 上的 ffmpeg。
