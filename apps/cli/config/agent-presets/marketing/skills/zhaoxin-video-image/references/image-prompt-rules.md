# Image Prompt Rules

Turn a storyboard scene's `visualBrief` into a still-image prompt for a GLM-Image-style generator. The still later becomes the first frame of an image-to-video clip.

## Preserve the Style Lock

The storyboard enforces one cross-scene style (one art style, palette, and recurring subject). Reproduce that style verbatim at the start of every `positivePrompt`; do not change the palette, medium, or subject appearance between scenes.

## Positive Prompt

Describe in order:

1. The overarching style and palette (from the style lock).
2. The scene's subject and their appearance and position.
3. The environment, key props, and lighting.
4. The composition and mood.

Prefer concrete visual detail over abstract words. For example write "蓝白色系的明亮教育科技插画，一名学生站在校门口，晨光从左侧洒下" instead of "beautiful education scene".

## Negative Prompt

List what to avoid, at minimum: violence, sexual content, illegal content, and — when the scene has no on-screen text — text and typography. Keep it short.

## Size

Choose `size` from the scene's composition: `1280x720` for landscape scenes (the default), `720x1280` for a portrait target, or `1280x1280` for a square cover. Keep the same size across all scenes of one run.

## Tool Arguments

`toolArgs.prompt` is the final string passed to the image tool. It may equal `positivePrompt` or join it with any required style tokens. Prefer no on-screen text; leave names, logos, and exact slogans for manual typesetting.

## Fact Gates

Do not invent logos, QR codes, certificates, real-person portraits, awards, names, titles, dates, or contact details.
