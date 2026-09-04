#!/usr/bin/env node
/**
 * Zhaoxin WeChat publish helper.
 *
 * Pushes a finished article (title + digest + HTML content + cover image) into
 * a WeChat Official Account 草稿箱 (draft box), then optionally attempts the
 * `freepublish` submit. Publishing itself requires a VERIFIED account; an
 * unverified personal subscription account returns 48001 and the draft must be
 * published manually from mp.weixin.qq.com.
 *
 * This script holds NO credentials. Provide them via CLI flags, env vars, or a
 * config file (see `--help`).
 *
 * Usage:
 *   node push-wechat.js --json article.json --config credentials.json [--publish]
 *
 * article.json schema:
 *   {
 *     "title":                "文章标题（必填）",
 *     "author":               "作者（可选）",
 *     "digest":               "摘要（可选，建议 <= 120 字）",
 *     "content_html":         "<p>HTML 正文</p>（与 content_html_file 二选一）",
 *     "content_html_file":    "正文 HTML 文件路径（与 content_html 二选一）",
 *     "content_source_url":   "原文链接（可选）",
 *     "cover_image":          "封面图绝对路径（必填，PNG/JPG <= 10MB）",
 *     "body_images":          ["正文配图绝对路径", ...]（可选）,
 *     "need_open_comment":    1 或 0（默认 1）,
 *     "only_fans_can_comment": 1 或 0（默认 0）,
 *     "publish":              true 则追加尝试发布（默认 false）
 *   }
 *
 * `body_images` are uploaded with `/cgi-bin/media/uploadimg` and substitute the
 * placeholders `{{body_image_0}}`, `{{body_image_1}}`, ... inside the content
 * HTML in order.
 */
import fs from 'node:fs';
import path from 'node:path';

const ENDPOINTS = {
  token: 'https://api.weixin.qq.com/cgi-bin/token',
  uploadImg: 'https://api.weixin.qq.com/cgi-bin/media/uploadimg',
  addMaterial: 'https://api.weixin.qq.com/cgi-bin/material/add_material',
  draftAdd: 'https://api.weixin.qq.com/cgi-bin/draft/add',
  freePublish: 'https://api.weixin.qq.com/cgi-bin/freepublish/submit',
};

const HELP = `usage: node push-wechat.js --json <article.json> [options]

options:
  --json <file>         article package JSON (schema above)
  -a, --appid <id>      WeChat AppID
  -s, --secret <secret> WeChat AppSecret
  --config <file>       credentials JSON: {appid, secret} or an mcpServers.json
  --publish             also attempt freepublish submit after the draft is added
  -h, --help            show this help

credentials resolution order:
  CLI flags > WECHAT_APP_ID/WECHAT_APP_SECRET env > --config file
`;

function parseArgs(argv) {
  const out = { publish: false };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    const next = () => argv[++i];
    if (a === '--json') out.json = next();
    else if (a === '-a' || a === '--appid') out.appid = next();
    else if (a === '-s' || a === '--secret') out.secret = next();
    else if (a === '--config') out.config = next();
    else if (a === '--publish') out.publish = true;
    else if (a === '-h' || a === '--help') out.help = true;
  }
  return out;
}

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

function mimeOf(file) {
  const ext = path.extname(file).toLowerCase();
  if (ext === '.jpg' || ext === '.jpeg') return 'image/jpeg';
  if (ext === '.png') return 'image/png';
  if (ext === '.gif') return 'image/gif';
  return 'image/png';
}

/** Resolve { appid, secret } from CLI flags, then env, then a config file. */
function resolveCredentials(args) {
  const appid = args.appid ?? process.env.WECHAT_APP_ID;
  const secret = args.secret ?? process.env.WECHAT_APP_SECRET;
  if (appid && secret) return { appid, secret };

  if (!args.config) {
    throw new Error('缺少凭据：请通过 --appid/--secret、WECHAT_APP_ID/WECHAT_APP_SECRET 或 --config 提供 AppID/AppSecret');
  }
  const cfg = readJson(args.config);
  if (cfg.appid && cfg.secret) return { appid: cfg.appid, secret: cfg.secret };
  if (cfg.appId && cfg.appSecret) return { appid: cfg.appId, secret: cfg.appSecret };
  for (const server of Object.values(cfg.mcpServers ?? {})) {
    const arr = server?.args ?? [];
    const ai = arr.indexOf('-a');
    const si = arr.indexOf('-s');
    if (ai >= 0 && si >= 0 && arr[ai + 1] && arr[si + 1]) {
      return { appid: arr[ai + 1], secret: arr[si + 1] };
    }
  }
  throw new Error('无法从 --config 解析 AppID/AppSecret（支持 {appid,secret} 或 mcpServers.json 两种格式）');
}

async function getToken(cred) {
  const url = `${ENDPOINTS.token}?grant_type=client_credential&appid=${cred.appid}&secret=${cred.secret}`;
  const j = await (await fetch(url)).json();
  if (!j.access_token) throw new Error(`获取 access_token 失败: ${JSON.stringify(j)}`);
  return j.access_token;
}

async function uploadContentImage(token, file) {
  const buf = fs.readFileSync(file);
  const form = new FormData();
  form.append('media', new Blob([buf], { type: mimeOf(file) }), path.basename(file));
  const j = await (await fetch(`${ENDPOINTS.uploadImg}?access_token=${token}`, { method: 'POST', body: form })).json();
  if (!j.url) throw new Error(`上传正文配图失败: ${JSON.stringify(j)}`);
  return j.url;
}

async function uploadCover(token, file) {
  const buf = fs.readFileSync(file);
  const form = new FormData();
  form.append('media', new Blob([buf], { type: mimeOf(file) }), path.basename(file));
  const j = await (await fetch(`${ENDPOINTS.addMaterial}?access_token=${token}&type=image`, { method: 'POST', body: form })).json();
  if (!j.media_id) throw new Error(`上传封面失败: ${JSON.stringify(j)}`);
  return j.media_id;
}

async function addDraft(token, article, thumbMediaId) {
  const body = {
    articles: [{
      title: article.title,
      author: article.author ?? '',
      digest: article.digest ?? '',
      content: article.content,
      content_source_url: article.content_source_url ?? '',
      thumb_media_id: thumbMediaId,
      need_open_comment: article.need_open_comment ?? 1,
      only_fans_can_comment: article.only_fans_can_comment ?? 0,
    }],
  };
  const j = await (await fetch(`${ENDPOINTS.draftAdd}?access_token=${token}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })).json();
  if (!j.media_id) throw new Error(`新建草稿失败: ${JSON.stringify(j)}`);
  return j.media_id;
}

async function publish(token, draftMediaId) {
  return await (await fetch(`${ENDPOINTS.freePublish}?access_token=${token}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ media_id: draftMediaId }),
  })).json();
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help || !args.json) {
    console.log(HELP);
    process.exit(args.help ? 0 : 1);
  }

  const cred = resolveCredentials(args);
  const article = readJson(args.json);

  if (!article.title) throw new Error('article.json 缺少 title');
  if (!article.cover_image) throw new Error('article.json 缺少 cover_image');
  if (article.content_html && article.content_html_file) throw new Error('content_html 与 content_html_file 只能二选一');
  if (!article.content_html && !article.content_html_file) throw new Error('article.json 缺少 content_html 或 content_html_file');

  let content = article.content_html ?? fs.readFileSync(article.content_html_file, 'utf8');

  const token = await getToken(cred);
  console.log('[1/5] access_token ok');

  const bodyImages = article.body_images ?? [];
  for (let i = 0; i < bodyImages.length; i += 1) {
    const url = await uploadContentImage(token, bodyImages[i]);
    content = content.replaceAll(`{{body_image_${i}}}`, url);
    console.log(`[2/5] body image ${i} uploaded`);
  }

  const thumbMediaId = await uploadCover(token, article.cover_image);
  console.log(`[3/5] cover uploaded: ${thumbMediaId}`);

  const draftMediaId = await addDraft(token, { ...article, content }, thumbMediaId);
  console.log(`[4/5] draft added: ${draftMediaId}`);

  let publishResult = null;
  const wantPublish = args.publish || article.publish === true;
  if (wantPublish) {
    publishResult = await publish(token, draftMediaId);
    console.log(`[5/5] publish: ${JSON.stringify(publishResult)}`);
  } else {
    console.log('[5/5] publish skipped (use --publish to attempt)');
  }

  console.log('\nRESULT ' + JSON.stringify({ draft_media_id: draftMediaId, publish: publishResult }));
}

main().catch((e) => {
  console.error('FATAL: ' + e.message);
  process.exit(1);
});
