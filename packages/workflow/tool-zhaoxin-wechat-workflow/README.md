# @deepseek-ai/dsh-tool-zhaoxin-wechat-workflow

English | [中文](README.zh.md)

The model-facing `zhaoxin_wechat_workflow` tool runs the stateful Zhaoxin Education WeChat article workflow for the `marketing` preset. The main agent first uses `zhaoxin-wechat-planner` to produce a structured plan, then calls this tool with that plan. The tool creates a local run record, delegates only text writing, text safety review, and single-image prompt generation to child agents, and generates images one by one through the configured image tool.

## Contract

`zhaoxin_wechat_workflow({ brief?, materials?, plan?, runId?, action?, textRevisionRequest?, rejectedImages?, confirmImages?, confirmUpload? })` requires a calling Agent because that Agent parents child sessions and supplies the workspace for the run record. `brief` and `plan` are required on the first call. Later calls resume with `runId`.

The first call writes a JSON record under `.dsh/zhaoxin-wechat-workflows/` by default. The record stores the planner result, text state, image checklist, per-image generation status, rejection reasons, and upload confirmation state. Existing completed items are reused on resume; the tool does not re-run the writer for locked text or regenerate images that were not rejected by the human. A human text revision request reopens the text loop and resets image generation so pictures match the revised article.

Text work has two child roles. The writer child receives only the `skill` tool so it can load `zhaoxin-wechat-writer`, including the cleaned monthly-brief examples and the planner-provided `writerTaskPrompt`; it does not choose article type. The safety-review child only checks sexual, violent, or illegal content and receives no tools. If safety review fails, the tool returns `needs_text_revision` and does not enter image generation.

Image work starts only after text is locked. For each pending or human-rejected image that allows AI generation, a single-image prompt child returns structured image-tool arguments. The host tool layer calls the configured image tool serially, records the resulting URL or path, and marks the image `generated`. Items marked as requiring real material are left for the human instead of being fabricated. Machine image review is intentionally absent; generated images return `needs_image_review` for human visual approval. Passing rejected `imageId` values regenerates only those images.

`confirmImages` marks generated images as human approved. `confirmUpload` currently returns `ready_to_upload`; draft-box upload remains a separate publish flow.

## Config

| Key | Default | Meaning |
|---|---|---|
| `toolName` | `zhaoxin_wechat_workflow` | Model-facing tool name. |
| `subagentProvider` | `spawn` | Provider used for child calls. |
| `maxTotalAgents` | `8` | Maximum child-agent calls in one tool call. |
| `maxResultChars` | `16000` | Maximum characters in the parent-facing rendered result. |
| `imageToolName` | `mcp__zhipu_media_marketing__generate_image` | Tool called by the host layer for each generated image. |
| `recordDir` | `.dsh/zhaoxin-wechat-workflows` | Run-record directory; relative paths resolve under the parent session cwd. |

## Model Experience

### System prompt

#### What the model sees

The model sees concise guidance that requires a planner-produced first call, resume-by-`runId`, narrow child roles, and explicit human review for generated images.

##### Zhaoxin WeChat workflow guidance

```markdown
Before starting zhaoxin_wechat_workflow, use zhaoxin-wechat-planner to produce the plan argument. Use this tool only for Zhaoxin Education WeChat article workflows that need stateful text generation, text safety review, serial image generation, human image review, and a runId record. Resume with runId instead of starting over. Child agents are limited to text writing, text safety review, and single-image prompt generation; the writer child may use only the skill tool, and the safety and image-prompt children receive no tools.
```

#### Token effect

Small fixed guidance cost per request while the plugin is active.

#### KV Cache effect

Prefix-stable while the plugin scope and guidance text are unchanged.

### Tool schema

#### What the model sees

The generated [`zhaoxin_wechat_workflow` schema](../../../docs/tool-catalog.md#deepseek-aidsh-tool-zhaoxin-wechat-workflow) exposes the brief, optional materials, first-run planner result, resume `runId`, human text/image inputs, and upload confirmations. Child-agent prompts, child output schemas, record-file updates, and image-tool dispatch remain deployment-owned.

#### Token effect

Small fixed schema cost on each request where the tool is visible.

#### KV Cache effect

Prefix-stable while the definition and visibility are unchanged.

### Child requests and parent result

#### What the model sees

Children see narrow role prompts and object-rooted output schemas. The writer child receives only `skill` so it can read the bundled writer skill and cleaned reference examples; safety-review and image-prompt children receive an empty tool allow-list. The parent sees the terminal tool result with `runId`, `recordPath`, `agentsStarted`, and a compact status report.

#### Token effect

The first run pays for text writer, safety review, and one single-image prompt child per image. Resume calls skip completed work.

#### KV Cache effect

Each child request has an independent request cache. Resume calls are shorter when record state skips child work.

## Known Limitations and Deferred Work

- **Draft-box upload split out**: this stateful workflow returns `ready_to_upload`; the existing publish flow handles WeChat draft-box upload.
- **Local record snapshot**: the user-readable JSON file is the current run ledger. Future work can project the same state from session events.
- **Image tool contract is broad**: the configured image tool must return a URL or path field such as `url`, `imageUrl`, `path`, or `localPath`.
