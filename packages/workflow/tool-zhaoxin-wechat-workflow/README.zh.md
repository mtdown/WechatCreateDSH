# @deepseek-ai/dsh-tool-zhaoxin-wechat-workflow

[English](README.md) | 中文

面向模型的 `zhaoxin_wechat_workflow` 工具为 `marketing` preset 运行有状态的昭信教育公众号文章 workflow。主智能体先使用 `zhaoxin-wechat-planner` 生成结构化 plan，再把 plan 传给这个工具。工具创建本地运行记录，只把正文写作、正文安全检查、单图提示词生成分发给子智能体，并通过配置的图片工具逐张生成图片。

## 契约

`zhaoxin_wechat_workflow({ brief?, materials?, plan?, runId?, action?, textRevisionRequest?, rejectedImages?, confirmImages?, confirmUpload? })` 需要调用方 Agent，因为该 Agent 负责子会话父级关系，也提供记录文件所在工作目录。第一次调用必须传入 `brief` 和 `plan`。后续调用用 `runId` 续跑。

第一次调用默认在 `.dsh/zhaoxin-wechat-workflows/` 下写入 JSON 记录。记录保存 planner 结果、正文状态、图片清单、每张图的生成状态、人工否决原因和上传确认状态。续跑会复用已完成项目；正文已锁定时不再调用 writer，未被人工否决的图片也不再生成。人工要求修订正文时会重新打开文本循环，并重置图片生成状态，避免旧图继续匹配新稿。

文本阶段有两个子角色。正文写作子智能体只获得 `skill` 工具，用来加载 `zhaoxin-wechat-writer`、清洗后的月报示例和 planner 提供的 `writerTaskPrompt`，不能重新选择文章类型。正文审核子智能体只检查涉黄、暴力、违法内容，且不获得工具。安全检查失败时工具返回 `needs_text_revision`，不进入图片生成。

图片阶段只在正文锁定后开始。每张待生成或被人工否决、且允许 AI 生成的图片都会先由单图提示词子智能体返回结构化图片工具参数。宿主工具层串行调用配置的图片工具，记录返回的 URL 或路径，并把该图标记为 `generated`。标记为必须真实素材的图片会留给人工提供，不会被编造成 AI 图片。当前没有机器审图；图片生成后返回 `needs_image_review`，等待人工目检。传回被否决的 `imageId` 时，只重生成这些图片。

`confirmImages` 会把已生成图片标记为人工通过。`confirmUpload` 当前返回 `ready_to_upload`；草稿箱上传仍由独立发布流程处理。

## 配置

| Key | 默认值 | 含义 |
|---|---|---|
| `toolName` | `zhaoxin_wechat_workflow` | 面向模型的工具名。 |
| `subagentProvider` | `spawn` | 子智能体调用使用的 provider。 |
| `maxTotalAgents` | `8` | 单次工具调用最多启动的子智能体数量。 |
| `maxResultChars` | `16000` | 父级可见渲染结果的最大字符数。 |
| `imageToolName` | `mcp__zhipu_media_marketing__generate_image` | 宿主层为每张图调用的图片工具。 |
| `recordDir` | `.dsh/zhaoxin-wechat-workflows` | 运行记录目录；相对路径按父会话 cwd 解析。 |

## Model Experience

### System prompt

#### What the model sees

模型会看到一段精简指引：首次调用必须来自 planner 结果，后续通过 `runId` 续跑，子角色保持窄权限，生成图片必须经过人工审查。

##### Zhaoxin WeChat workflow guidance

```markdown
Before starting zhaoxin_wechat_workflow, use zhaoxin-wechat-planner to produce the plan argument. Use this tool only for Zhaoxin Education WeChat article workflows that need stateful text generation, text safety review, serial image generation, human image review, and a runId record. Resume with runId instead of starting over. Child agents are limited to text writing, text safety review, and single-image prompt generation; the writer child may use only the skill tool, and the safety and image-prompt children receive no tools.
```

#### Token effect

插件启用时，每次请求有少量固定提示成本。

#### KV Cache effect

插件作用域和提示文本不变时，前缀保持稳定。

### Tool schema

#### What the model sees

生成的 [`zhaoxin_wechat_workflow` schema](../../../docs/tool-catalog.md#deepseek-aidsh-tool-zhaoxin-wechat-workflow) 暴露 brief、可选 materials、首次 plan、续跑 `runId`、人工文本/图片输入和上传确认。子智能体提示词、子输出 schema、记录文件更新和图片工具调度由部署侧拥有。

#### Token effect

工具可见时，每次请求有少量固定 schema 成本。

#### KV Cache effect

工具定义和可见性不变时，前缀保持稳定。

### Child requests and parent result

#### What the model sees

子智能体只看到窄角色提示词和对象根 schema。正文写作子智能体只获得 `skill`，用来读取打包的 writer skill 和清洗参考示例；正文安全检查和单图提示词子智能体收到空工具允许列表。父级只看到终态工具结果，包括 `runId`、`recordPath`、`agentsStarted` 和精简状态报告。

#### Token effect

首次运行会产生正文写作、正文安全检查，以及每张图片一个单图提示词子智能体。续跑会跳过已完成工作。

#### KV Cache effect

每个子请求有独立请求缓存。续跑因记录状态跳过子工作而更短。

## 已知限制和后续工作

- **草稿箱上传已拆出**：这个有状态 workflow 返回 `ready_to_upload`；现有发布流程负责微信公众号草稿箱上传。
- **本地记录快照**：当前用户可读 JSON 文件是运行账本。后续可从 session event 投射同一状态。
- **图片工具返回较宽松**：配置的图片工具必须返回 `url`、`imageUrl`、`path`、`localPath` 等 URL 或路径字段。
