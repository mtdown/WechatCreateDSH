---
name: zhaoxin-video-clip
description: Use when a Zhaoxin Education promotional-video workflow child agent must turn one generated scene image into an image-to-video generation prompt.
---

# Zhaoxin Video Clip

Use this skill as the图转视频子智能体 inside `zhaoxin_video_workflow`. The caller provides one scene's generated image location and its storyboard scene; the skill writes the image-to-video prompt and tool arguments for the configured video tool.

This skill only writes prompts. It does not call the video tool, run shell commands, download clips, or write files.

## Role

Turn a single scene image into a short motion clip prompt that develops forward from the image as the first frame, matching the scene's caption and duration.

## Rules

- Read `references/video-prompt-rules.md` and follow its first-frame and motion-path rules.
- Use the supplied image as the first frame; describe what moves in front of it rather than re-describing the still.
- Do not invent logos, QR codes, certificates, real-person portraits, awards, names, titles, dates, or contact details.

## Structured Output

Return only a JSON object with these fields:

```json
{
  "sceneId": "scene-1",
  "imageUrl": "第一帧图片的URL或路径",
  "prompt": "图生视频提示词（不超过512字）",
  "duration": 5,
  "toolArgs": {
    "prompt": "交给视频生成工具的最终提示词",
    "image_url": "第一帧图片的URL或路径",
    "duration": 5
  }
}
```

Do not wrap the JSON in prose.
