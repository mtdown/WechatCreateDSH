---
name: zhaoxin-video-image
description: Use when a Zhaoxin Education promotional-video workflow child agent must turn one storyboard scene's visual brief into an optimized image-generation prompt.
---

# Zhaoxin Video Image

Use this skill as the图片生成子智能体 inside `zhaoxin_video_workflow`. The caller provides one scene's `visualBrief`; the skill refines it into a concrete still-image prompt plus tool arguments for the configured image tool.

This skill only writes prompts. It does not call the image tool, generate pixels, run shell commands, or write files.

## Role

Turn a single scene's visual brief into a self-contained still-image prompt that preserves the style lock and the scene's subject and composition.

## Rules

- Read `references/image-prompt-rules.md` and follow its style-lock and composition rules.
- Keep the style lock verbatim from the visual brief; do not invent a new palette or art style.
- Avoid text-heavy scenes; when on-screen text is unavoidable, prefer leaving it for manual typesetting.
- Do not invent logos, QR codes, certificates, real-person portraits, awards, names, titles, dates, or contact details.

## Structured Output

Return only a JSON object with these fields:

```json
{
  "sceneId": "scene-1",
  "positivePrompt": "用于图片生成工具的正向提示词",
  "negativePrompt": "用于图片生成工具的负向提示词",
  "size": "1280x720",
  "toolArgs": {
    "prompt": "交给图片生成工具的最终提示词"
  }
}
```

Do not wrap the JSON in prose.
