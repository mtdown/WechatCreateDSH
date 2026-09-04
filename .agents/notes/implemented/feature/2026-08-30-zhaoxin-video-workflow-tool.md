# Agent Note: Zhaoxin video workflow tool

Status: implemented

English | [中文](2026-08-30-zhaoxin-video-workflow-tool.zh.md)

## Problem

The `marketing` preset turns an article into a WeChat draft, but promotional needs also call for a short video derived from the same copy. A persona line or a skill can describe a "link/text → storyboard → video" pipeline, yet the multi-step order — source extraction, storyboard confirmation, per-scene image-to-video, ffmpeg assembly, and local delivery — would stay ordinary model behavior. The existing `zhaoxin_wechat_workflow` ends at the draft box and has no video phase.

## Decision

**A sibling stateful workflow tool owns the video workflow.** `@deepseek-ai/dsh-tool-zhaoxin-video-workflow` registers `zhaoxin_video_workflow` over `ctx.subagents` and `ctx.tools`, mirroring `tool-zhaoxin-wechat-workflow`. A host-orchestrated tool owns the run record, not a fixed script. The `marketing` preset mounts it beside the article tool and enables `web_fetch`; `standard` does not mount it.

**One host orchestration with three child roles.** The host tool owns a local JSON run record under `recordDir`, then starts three narrow child agents — a storyboard splitter (`zhaoxin-video-storyboard`), an image-prompt child (`zhaoxin-video-image`), and an image-to-video-prompt child (`zhaoxin-video-clip`) — and generates images and clips itself through the configured `imageToolName` and `videoToolName`. The storyboard child is the only child with a tool: `web_fetch` to fetch a `sourceUrl` when no copy is pasted; the image and clip children run with an empty tool filter. Before calling `imageToolName`, the host resolves the supplier prompt from non-empty `toolArgs.prompt` or `positivePrompt` and fails locally when both are empty.

**The storyboard carries an enforced style lock and a confirmation gate.** The splitter produces 3–6 scenes with `{sceneId, caption, visualBrief, videoPrompt, duration}` and hard-gates cross-scene style consistency. The storyboard returns `needs_storyboard_confirmation`; passing `confirmedStoryboard: true` with the `runId` enters image and clip work.

**Video assembly is per-scene image-to-video plus ffmpeg in the host.** Each scene image drives `videoToolName` (CogVideoX-3) and each clip is concatenated with ffmpeg by the host layer; `runId` resume reuses completed scenes.

**Delivery is local only.** `video_ready` returns `videoPath` and `coverUrl`. Upload to the WeChat material library is deferred to a later version.

## Alternatives considered

**Add a video branch to `zhaoxin_wechat_workflow`.** Rejected: one script would mix two deliverables and two confirmation cadences; a sibling tool keeps each fixed script small and independently testable.

**Skill-only pipeline.** Rejected for the same reason as the article workflow: skills cannot enforce ordering, confirmation pauses, or delivery claims.

**Pure text-to-video.** Rejected: a single ≤512-character CogVideoX prompt cannot honor the multi-scene storyboard.

## Consequences

The `marketing` preset gains a stateful promotional-video path while `standard` keeps the previous catalog. The tool depends on `web_fetch` (enabled in the marketing preset), the marketing Zhipu media tool names configured as `imageToolName`/`videoToolName`, and ffmpeg on PATH; copying the preset must preserve those names and the ffmpeg dependency. The host tool owns the run record, resumes by `runId`, and never uploads to the WeChat material library.
