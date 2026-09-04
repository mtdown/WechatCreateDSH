# Storyboard Rules

Split one article's copy into an ordered promotional storyboard for a Zhaoxin Education WeChat promotional video. The resulting scenes drive later image generation and image-to-video.

## Scene Count

Produce 3–6 scenes. Use fewer for a single, focused message and more for a multi-beat narrative. Each scene is one continuous shot; do not split a single beat across scenes.

## Scene Fields

- `sceneId`: stable key like `scene-1`, `scene-2`. It identifies the scene across image and clip stages.
- `caption`: the on-screen text or voiceover line for this scene. Written in the article's language. Concise — one short sentence or fragment.
- `visualBrief`: what the scene shows: subject, setting, composition, mood, color. Concrete enough for an image generator to act on.
- `videoPrompt`: a first-draft image-to-video prompt (at most 512 characters). Describe the motion path: subject action, camera movement, and any transition. The image child refines the still and the clip child refines the motion.
- `duration`: 5 or 10 seconds.

## Style Lock

Enforce one cross-scene style: the same art style, palette, and recurring subject/appearance across every scene. Name the style once (for example "明亮教育科技插画，蓝白色系") and reuse it verbatim in every `visualBrief`.

## Fact Gates

Do not invent logos, QR codes, certificates, real-person portraits, awards, names, titles, dates, or contact details. When the source omits a publication-sensitive fact, mark it for the human instead of writing it into a caption.

## Example

```json
{
  "status": "ready",
  "storyboard": [
    {
      "sceneId": "scene-1",
      "caption": "昭信教育，赋能每一次成长",
      "visualBrief": "明亮教育科技插画，蓝白色系；一位学生站在洒满晨光的校门口，前景是打开的笔记本",
      "videoPrompt": "镜头从校门口缓缓推近，学生翻开笔记本，阳光扫过纸面",
      "duration": 5
    }
  ]
}
```
