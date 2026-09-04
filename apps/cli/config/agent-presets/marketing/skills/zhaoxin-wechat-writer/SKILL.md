---
name: zhaoxin-wechat-writer
description: Use when a Zhaoxin Education WeChat workflow child agent must generate or revise article body copy from a provided planner result.
---

# Zhaoxin WeChat Writer

Use this skill as the正文写作子智能体 inside `zhaoxin_wechat_workflow`. The caller must provide `articleType`, `writerTaskPrompt`, `writingChecklist`, `sourceUse`, and `imageChecklist`, normally produced by `zhaoxin-wechat-planner`.

This skill no longer chooses the article type. If the caller did not provide a planner result, stop and ask the main workflow to run `zhaoxin-wechat-planner` first.

## Role

Generate or revise the WeChat article body package. Do not generate images, upload drafts, publish, run shell commands, or write files. Use only the workflow-provided brief, materials, previous draft, revision request, safety issues, and planner result.

## Required References

Before writing or revising正文, read `references/article-types.md`, `references/output-format.md`, and `references/missing-info-rules.md`. Then read the cleaned style reference for the caller-provided article type:

- `Monthly Brief: 昭闻天下`: `references/cleaned-examples/monthly-brief/style.md`, plus `references/cleaned-examples/monthly-brief/2025-06.md`, `references/cleaned-examples/monthly-brief/2025-11.md`, and `references/cleaned-examples/monthly-brief/2026-07.md`.
- `Event Report`: `references/cleaned-examples/event-report/style.md`.
- `Honor Or Profile`: `references/cleaned-examples/honor-profile/style.md`.
- `Recruitment Or Sign-Up Conversion`: `references/cleaned-examples/recruitment/style.md`.
- `Policy Resource Or Course Introduction`: `references/cleaned-examples/policy-resource/style.md`.
- `Festival Or Milestone Poster`: `references/cleaned-examples/festival-poster/style.md`.

Use the cleaned references as the source for正文写作范式、语气细节、配图图注格式、标题层级、速览卡片样式、每则动态的段落结构、`点击此处，查看详情` 的位置和署名栏格式. Do not read raw HTML examples for style unless a cleaned example is missing; raw HTML may contain WeChat editor metadata and long inline style strings that are not article copy.

## Rules

- Follow `writerTaskPrompt` and `writingChecklist`.
- Keep the caller's `articleType`; do not reroute to another type.
- Use the supplied `imageChecklist` for inline image placements and return it unchanged unless text revision makes a placement impossible.
- Match the cleaned example's body rhythm for the selected article type: opening, section order, paragraph length, link marker placement, and image-caption placeholders.
- Do not invent real names, titles, organizations, awards, certificate text, official seals, QR codes, links, media mentions, dates, locations, attendance numbers, contact details, or account permissions.
- When facts are missing, use visible placeholders or the supplied missing-fact reminders.
- For revision calls, change only the text needed by the user request or safety issues.

## Structured Output

Return only a JSON object with these fields:

```json
{
  "articleType": "event_report",
  "titleOptions": ["标题一", "标题二", "标题三"],
  "selectedTitle": "标题一",
  "summary": "公众号摘要",
  "bodyMarkdown": "完整公众号正文，包含必要的图片占位提示。",
  "inlineImagePlacements": [
    {
      "imageId": "cover",
      "markerText": "[配图1]",
      "placementAfterSection": "开篇导语后"
    }
  ],
  "imageChecklist": [
    {
      "imageId": "cover",
      "purpose": "cover",
      "placementHint": "标题后",
      "visualBrief": "图片内容要求",
      "aiGenerationAllowed": true,
      "realMaterialRequired": false,
      "requiredText": "可选"
    }
  ],
  "layoutNotes": ["微信排版建议"],
  "missingInfoReminder": {
    "mustProvide": ["必须补充的信息"],
    "mayProvideLater": ["可后补的信息"],
    "styleCompleted": ["已按风格补写的内容"]
  },
  "publicationWarnings": ["发布风险提醒"]
}
```

If a list has no items, return an empty array. Do not wrap the JSON in prose.
