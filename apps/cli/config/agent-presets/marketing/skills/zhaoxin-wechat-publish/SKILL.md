---
name: zhaoxin-wechat-publish
description: Push a finished Zhaoxin Education WeChat article into the account 草稿箱 via the Official Account API — upload cover/body images, add the draft, and optionally attempt publish. Documents the account credential location and the unverified-account 48001 publish limit.
---

# Zhaoxin WeChat Publish

Use this skill when the user asks to 推送 / 发布 / 发表 / push a finished Zhaoxin Education public-account article to the WeChat account, or to turn a completed draft into a 草稿箱 entry.

## When To Use

- The article text is already written (use `zhaoxin-wechat-writer` first for drafting).
- The user wants it pushed as a draft, or published.

## What The Pipeline Does

1. Get an `access_token`.
2. Upload optional body images via `/cgi-bin/media/uploadimg`, substituting `{{body_image_0}}`, `{{body_image_1}}`, ... placeholders inside the HTML in order.
3. Upload the cover image as permanent material via `/cgi-bin/material/add_material`.
4. Add the draft via `/cgi-bin/draft/add`.
5. Optionally attempt `/cgi-bin/freepublish/submit`.

## Script

Run the bundled script:

```
node <skill>/scripts/push-wechat.js --json <article.json> --config <credentials> [--publish]
```

`node <skill>/scripts/push-wechat.js --help` prints the full `article.json` schema. The script holds no credentials and is safe to reuse.

## Credentials

AppID/AppSecret are NOT stored in this skill. They live in the session workspace:

- `<workspace>/mcp/wechat-official-account-mcp/mcpServers.json` (mcpServers format)

Resolve them and pass via `--appid/--secret`, `WECHAT_APP_ID`/`WECHAT_APP_SECRET`, or `--config <mcpServers.json>`. Do not invent credentials; read them from that file.

## Account Capability — Draft Only

The account is an unverified personal subscription account. `freepublish` (`发布`) and `mass_send` (`群发`) return `48001 api unauthorized`. The working flow ends at the draft:

- Report the draft `media_id` and confirm it is in the 草稿箱.
- Tell the user to publish manually: mp.weixin.qq.com → 草稿箱 → 发表/群发.

## HTML Template

Before building `content_html`, resolve the article type from the finished draft or the `zhaoxin_wechat_workflow` record's planner/writer `articleType`. Map it to a reference folder by replacing `_` with `-`:

`monthly_brief` → `monthly-brief`, `event_report` → `event-report`, `honor_profile` → `honor-profile`, `recruitment` → `recruitment`, `policy_resource` → `policy-resource`, `festival_poster` → `festival-poster`.

Look in `../zhaoxin-wechat-writer/references/examples/<folder>/`. When that folder contains HTML example files, **you must use one of them as the template** so the published article looks as polished as the example:

- Take the article body inside the `#js_content` / `rich_media_content` container as the layout template, and **keep its inline styles** — the `<section>`/`<p>`/`<img>` `style` attributes (colors, backgrounds, font sizes, spacing, alignment, decorative SVG) that produce the visual polish.
- Replace the example's own images (its `mmbiz.qpic.cn` CDN URLs) with `{{body_image_N}}` placeholders, and supply the real images through `body_images` so the push script swaps them in.
- Do NOT copy the page shell into `content_html`: drop the `<head>` CSS, `<body>` classes, author/time meta bar, comment/like widgets, and ad banners. Only the styled body fragment belongs there.
- When no matching example exists, generate the HTML freely.

## Steps

1. Produce title, digest, and HTML content (reuse the finished draft or `zhaoxin-wechat-writer`, and apply the HTML template requirement above).
2. (Optional) Generate a cover image with the local ComfyUI MCP and save it locally.
3. Build `article.json` with `content_html`/`content_html_file`, `cover_image`, optional `body_images` + placeholders.
4. Run the script. Report `draft_media_id` and the publish result (`48001` is expected on the unverified account).
5. Do not call `--publish` as a substitute for the user's manual action; explain the 48001 limit.

## Safety

- Never commit or hardcode the AppSecret.
- Replace test placeholders and review the article before a real push.
- Report the publish block honestly; never claim the article was published when only a draft was created.
