# @deepseek-ai/dsh-tool-zhaoxin-video-workflow

English | [中文](README.zh.md)

The model-facing `zhaoxin_video_workflow` tool runs the stateful Zhaoxin Education WeChat promotional-video workflow for the `marketing` preset. The main agent passes an article link or pasted copy; the tool owns a local run record, splits the copy into a style-locked storyboard, generates one image per scene, turns each scene image into a video clip, and after human storyboard confirmation concatenates the clips into a locally-saved video. It is an ordinary plugin over `ctx.subagents` and `ctx.tools`; the standard preset does not gain video policy.

## Contract

`zhaoxin_video_workflow({ sourceUrl?, copy?, runId?, confirmedStoryboard? })` requires a calling Agent because that Agent parents child sessions and supplies the workspace for the run record. `copy` or `sourceUrl` is required on the first call; later calls resume by `runId`.

The first call writes a JSON record under `.dsh/zhaoxin-video-workflows/` by default. The record stores the source, storyboard, per-scene image and clip generation status, and the final video path. Existing completed scenes are reused on resume; the tool does not re-split the source or regenerate clips that already exist.

Work is split across three child roles. The storyboard child must use the `zhaoxin-video-storyboard` skill; it is the one child that may fetch the source URL with `web_fetch` when no copy is provided, then splits the article into 3–6 style-locked scenes. The image child must use the `zhaoxin-video-image` skill to turn one scene's visual brief into image-tool arguments. Before the host calls `imageToolName`, it resolves a non-empty supplier `prompt` from `toolArgs.prompt` or `positivePrompt`; if neither exists, the workflow fails before dispatching the image tool. The clip child must use the `zhaoxin-video-clip` skill to turn one scene image into image-to-video arguments. The host tool layer calls the configured image and video tools serially, records each result, and concatenates the clips with ffmpeg.

The first run returns `needs_storyboard_confirmation` until the human confirms. Passing `confirmedStoryboard: true` with the `runId` enters image and clip generation, then concatenation. The terminal `video_ready` result carries `videoPath` and `coverUrl` and is saved locally only.

The successful terminal envelope is `{ runId, recordPath, agentsStarted, result }`. `result.status` is one of `needs_user_input`, `needs_storyboard_confirmation`, `needs_revision`, or `video_ready`. `video_ready` requires a non-empty `videoPath`; the renderer states the video is saved locally and not uploaded to the WeChat material library.

## Config

| Key | Default | Meaning |
|---|---|---|
| `toolName` | `zhaoxin_video_workflow` | Model-facing tool name. |
| `subagentProvider` | `spawn` | Provider used for every child call. |
| `maxTotalAgents` | `12` | Maximum child-agent calls in one tool call. |
| `maxResultChars` | `16000` | Maximum characters in the parent-facing rendered result. |
| `imageToolName` | `mcp__zhipu_media_marketing__generate_image` | Tool called by the host layer for each scene image. |
| `videoToolName` | `mcp__zhipu_media_marketing__generate_video` | Tool called by the host layer for each scene clip. |
| `recordDir` | `.dsh/zhaoxin-video-workflows` | Run-record directory; relative values resolve under the parent session cwd. |

## Model Experience

### Tool system prompt

#### What the model sees

The package adds a `tool:zhaoxin_video_workflow` system-prompt section when the plugin is mounted.

##### Verbatim system-prompt text

```markdown
Use the zhaoxin_video_workflow tool ONLY for Zhaoxin Education WeChat promotional-video workflows that need copy extraction, storyboarding, per-scene image generation, image-to-video clips, and local concatenation. It stops for missing copy, storyboard confirmation, and revision failures; it never uploads to the WeChat material library on its own. For WeChat article drafting use zhaoxin_wechat_workflow.
```

#### Token effect

Fixed while the plugin is mounted; the text changes only when `toolName` is configured to a different value.

#### KV Cache effect

The section is prefix-stable for a given preset and `toolName`; changing the mount or configured tool name changes the prompt prefix.

### Tool schema

#### What the model sees

The tool schema appears in the generated [tool catalog](../../../docs/tool-catalog.md#deepseek-aidsh-tool-zhaoxin-video-workflow) with the `sourceUrl`, `copy`, `runId`, and `confirmedStoryboard` arguments.

#### Token effect

Fixed while the tool is mounted, except for configured tool-name substitution.

#### KV Cache effect

The schema is prefix-stable for a given preset and `toolName`; mounting or hiding the tool changes the prompt prefix.

### Tool result

#### What the model sees

Tool results render the workflow status, human questions, storyboard scene statuses, cover location, and final local `videoPath` when available.

#### Token effect

Data-dependent and capped by `maxResultChars`; long results end with the package's truncation notice.

#### KV Cache effect

Independent per tool call; changing the run record or advancing scene status changes the rendered result for that call.

## Known Limitations and Deferred Work

- **Local delivery only**: the tool never uploads to the WeChat material library; upload is deferred to a later version.
- **Marketing preset only**: the shipped `standard` preset does not mount this tool.
- **`web_fetch` required**: the storyboard child fetches a `sourceUrl` with the inherited `web_fetch` tool, so the mount must enable `web_fetch` (the `marketing` preset does). Without it, a URL-only call fails loud as an unknown tool.
- **ffmpeg required**: concatenation requires ffmpeg on PATH.
