# Output Format

Every response should be a complete publishing draft package unless the user asks for a narrower result.

Use this structure:

```text
# 文章类型

# 标题备选
1. ...
2. ...
3. ...

# 摘要
...

# 完整公众号正文
...
[配图1：位置 + 图片内容要求 + 是否可AI生成 + 是否必须真实素材]
...

# 图片清单
1. ...
2. ...

# 微信排版提示
...

# 缺失信息提醒
- 必须补充：...
- 可后补：...
- 已按风格补写：...

# 发布风险提醒
- 标题是否夸大：...
- 事实是否有来源：...
- 是否含无依据人名/职务/奖项/数据：...
- 图片是否含未确认 logo/证书/二维码/真人肖像：...
- 其他敏感或违规表达：...
```

## Inline Image Prompt Requirements

Each inline image prompt should be concrete enough for a human designer or a later AI image generator to act on. State:

- Placement in the article
- Subject matter
- Required real-world elements
- Suggested visual tone
- Whether AI generation is acceptable
- Whether real material is required

Example:

```text
[配图2：放在“活动背景”后。图片内容要求：活动现场全景，需体现会场横幅、参会人员和主办单位氛围；视觉风格正式、明亮、教育公益感；可AI生成：否；必须真实素材：是，涉及真实活动现场。]
```

## WeChat Layout Notes

Give practical layout notes after the body, such as:

- Suggested section rhythm
- Where to use numbered headings
- Where to use quote-style emphasis
- Where to insert QR codes or links
- Whether the post should be text-led, image-led, or poster-led

Do not produce HTML layout code unless the user asks for it.
