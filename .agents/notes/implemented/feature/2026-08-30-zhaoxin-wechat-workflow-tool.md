# Agent Note: Zhaoxin WeChat workflow tool

Status: implemented

English | [中文](2026-08-30-zhaoxin-wechat-workflow-tool.zh.md)

## Problem

The `marketing` preset needs a hard workflow for “one sentence to WeChat article draft” tasks. A persona instruction and article-writing skill can guide the model, but they leave routing, repeated confirmation turns, image timing, child-agent permissions, and partial reruns as ordinary model behavior. The first fixed-script implementation still restarted the whole workflow after human feedback, so confirmed text and generated images could be recomputed instead of resumed.

## Decision

**A dedicated stateful workflow tool owns the article workflow.** `@deepseek-ai/dsh-tool-zhaoxin-wechat-workflow` registers `zhaoxin_wechat_workflow` over `ctx.subagents` and `ctx.tools`. The shipped `marketing` preset mounts it; the shipped `standard` preset does not.

**Planning is split out of writing.** The main agent uses `zhaoxin-wechat-planner` before the first tool call. That skill chooses the article type, writes the checklist, produces the image checklist, and creates the `writerTaskPrompt`. The `zhaoxin-wechat-writer` skill is narrowed to a writer-child role that follows the supplied planner result instead of rerouting.

**The workflow records state by `runId`.** The first call requires `plan` and writes a JSON snapshot under `.dsh/zhaoxin-wechat-workflows/` by default. Later calls pass `runId` and reuse locked text, generated images, and planner output. Human-rejected images are the only generated images marked for regeneration.

**Child agents are narrow, with writer-only skill access.** The tool starts only three child-agent roles: text writer, text safety reviewer, and single-image prompt writer. The text writer receives only the `skill` tool so it can load the bundled `zhaoxin-wechat-writer` instructions and cleaned examples. Safety-review and image-prompt children receive an empty tool allow-list. File writes, record updates, and image-tool calls stay in the host tool layer.

**Text and image loops are separated.** The text loop writes or revises body copy, then runs a safety child that only checks sexual, violent, or illegal content. Image generation starts only after the text is locked. The image loop processes one image at a time, then returns `needs_image_review` for human visual approval; there is no machine image review while the active model cannot inspect image quality.

## Alternatives considered

**Keep the flow as skill instructions only.** Rejected because skills are model instructions and resources, not an enforced orchestration boundary. The user needs hard order, state reuse, and child permission limits.

**Use the generic `workflow` tool directly.** Rejected because the generic tool lets the model author the script for each run. This workflow needs deployment-owned state and record updates that should not be rewritten by the same model call being orchestrated.

**Upgrade the generic workflow engine first.** Rejected for this change because the immediate failure is in one business workflow. A generic journal/resume interface remains plausible after this workflow proves the needed state vocabulary.

**Let writer children generate images or write files.** Rejected because it would couple content generation with side effects and make partial reruns harder to reason about. The host layer owns files and image-tool dispatch.

## Consequences

Marketing sessions gain a stateful public-account article workflow. The first turn becomes more explicit because the main agent must call `zhaoxin-wechat-planner` and pass the resulting plan, but later turns avoid full reruns by resuming with `runId`. Draft-box upload is split back out to the publish flow; this workflow returns `ready_to_upload` after text and human-approved images are ready.
