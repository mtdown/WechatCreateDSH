# Video Prompt Rules

Turn one generated scene image into an image-to-video prompt for a CogVideoX-3-style generator. The image is the first frame; the clip develops the scene's motion forward from it.

## First-Frame Anchor

The supplied image is the clip's first frame at 0.00 seconds. State that it is the first frame, then describe the motion that follows without re-describing the whole still. Keep the subject, palette, and composition consistent with the image.

## Motion Path

Describe a single continuous action:

1. What the subject does (a small, readable action).
2. How the camera moves, if it does — write motion as a natural action, for example "镜头缓缓推近" instead of a label list.
3. How the shot ends (a rest state or a cut-ready pose).

Keep the prompt to at most 512 characters, matching the scene `caption` and `duration`.

## Duration

Use the scene's duration (5 or 10 seconds). The clip length feeds the later concatenation.

## Tool Arguments

`toolArgs` is the final object passed to the video tool. It must set `image_url` to the first-frame image and `duration` to the scene duration, alongside `prompt`. For CogVideoX-3 the host may add `size` and `fps`; leave them default unless the scene demands otherwise.

## Fact Gates

Do not invent logos, QR codes, certificates, real-person portraits, awards, names, titles, dates, or contact details.
