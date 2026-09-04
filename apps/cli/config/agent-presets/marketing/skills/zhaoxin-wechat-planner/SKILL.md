---
name: zhaoxin-wechat-planner
description: Use when a Zhaoxin Education WeChat workflow needs article-type routing, first-run writing checklists, image checklists, or a writer child-agent prompt.
---

# Zhaoxin WeChat Planner

Use this skill only from the main workflow agent before the first `zhaoxin_wechat_workflow` call that lacks a `runId`. It plans the work; it does not write the article, generate images, upload drafts, read images, or review finished visuals.

## Inputs

Use only the user's brief and supplied materials. Treat them as the factual source of truth.

When routing needs the Zhaoxin article taxonomy, read `../zhaoxin-wechat-writer/references/article-types.md`. When publication facts are missing or sensitive, read `../zhaoxin-wechat-writer/references/missing-info-rules.md`.

## Output

Return one JSON object that can be passed as the `plan` argument to `zhaoxin_wechat_workflow`:

```json
{
  "articleType": "event_report",
  "writerTaskPrompt": "给正文写作子智能体的完整任务提示词。",
  "writingChecklist": {
    "targetAudience": "新生、家长或其他明确对象",
    "tone": "正式、温暖、教育机构口吻",
    "requiredSections": ["开篇", "正文重点", "结尾"],
    "mustIncludeFacts": ["只列用户材料中已经给出的事实"],
    "allowedStyleCompletion": ["开篇导语", "过渡句", "价值总结", "结尾展望"],
    "publicationWarnings": ["不能编造真实姓名、职务、组织、奖项、日期、地点、二维码、联系方式、链接、参会人数或发布资质"]
  },
  "sourceUse": {
    "factualSourceSummary": "用户材料事实摘要",
    "missingFacts": [
      {
        "field": "缺失字段",
        "requiredForPublish": true,
        "reason": "为什么影响发布准确性"
      }
    ],
    "forbiddenAssumptions": ["不得补写成事实的内容"]
  },
  "imageChecklist": [
    {
      "imageId": "cover",
      "purpose": "cover",
      "placementHint": "标题后",
      "visualBrief": "图片内容要求",
      "aiGenerationAllowed": true,
      "realMaterialRequired": false,
      "requiredText": "可选；需要画面文字时填写"
    }
  ]
}
```

Use these `articleType` values only: `monthly_brief`, `event_report`, `honor_profile`, `recruitment`, `policy_resource`, `festival_poster`.

## Planning Rules

- Generate the structured checklist only on the first workflow call; later calls should resume by `runId`.
- Put all type-specific writing instructions into `writerTaskPrompt`, because the writer child agent does not route.
- Keep image requirements as a checklist. The image stage runs only after text is approved.
- Mark missing publish facts instead of inventing them.
- For real people, real venues, awards, certificates, QR codes, official seals, screenshots, and links, set `realMaterialRequired: true` when the image must not be AI-generated.
