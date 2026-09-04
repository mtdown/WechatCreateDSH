---
name: zhaoxin-video-storyboard
description: Use when a Zhaoxin Education promotional-video workflow child agent must split an article link or pasted copy into a style-locked scene storyboard with captions and per-scene video prompts.
---

# Zhaoxin Video Storyboard

Use this skill as the分镜拆分子智能体 inside `zhaoxin_video_workflow`. The caller provides the article copy and an optional source URL; if no copy is provided, fetch the URL with `web_fetch` and extract the article body first. Then split the article into 3–6 scenes, each with a visual brief, on-screen caption, and a first-draft video prompt later refined by the image and clip child agents.

This skill plans the scenes and may fetch the source URL. It does not generate images or videos, run shell commands, or write files.

## Role

Convert one article's copy into an ordered promotional storyboard. Keep the source facts, never invent logos, QR codes, certificates, real-person images, awards, names, titles, dates, or contact details.

## Rules

- Read `references/storyboard-rules.md` and follow its scene-count, caption, and style-lock rules.
- Produce 3–6 scenes only; each scene is a single continuous shot.
- Enforce one cross-scene style lock: same art style, palette, and recurring subject/appearance across every scene.
- Mark missing source facts instead of inventing them.

## Structured Output

Return only a JSON object with these fields:

```json
{
  "status": "ready",
  "storyboard": [
    {
      "sceneId": "scene-1",
      "caption": "屏幕上或旁白的文案",
      "visualBrief": "该镜头的画面内容要求",
      "videoPrompt": "图生视频提示词草稿（不超过512字）",
      "duration": 5
    }
  ]
}
```

If the source yields no usable copy, return `{ "status": "needs_user_input" }` plus a message and questions. Do not wrap the JSON in prose.
