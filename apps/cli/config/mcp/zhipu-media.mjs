#!/usr/bin/env node

const JSON_RPC = '2.0'
const DEFAULT_BASE_URL = 'https://open.bigmodel.cn/api'
const IMAGE_MODEL = 'glm-image'
const VIDEO_MODEL = 'cogvideox-3'

const imageTool = {
  name: 'generate_image',
  description: 'Generate a single image with Zhipu AI GLM-Image and return the image URL plus the raw API response.',
  inputSchema: {
    type: 'object',
    properties: {
      prompt: {
        type: 'string',
        description: 'Text prompt for the image. GLM-Image supports up to 1000 characters.',
      },
      size: {
        type: 'string',
        description: 'Image size, for example 1280x1280, 1568x1056, 1056x1568, 1728x960, or 960x1728.',
        default: '1280x1280',
      },
      quality: {
        type: 'string',
        enum: ['hd'],
        description: 'GLM-Image supports hd quality.',
        default: 'hd',
      },
      watermark_enabled: {
        type: 'boolean',
        description: 'Whether Zhipu should add AI-generated content watermarks.',
      },
      user_id: {
        type: 'string',
        description: 'Optional end-user id for platform abuse mitigation.',
      },
    },
    required: ['prompt'],
    additionalProperties: false,
  },
}

const videoTool = {
  name: 'generate_video',
  description: 'Generate or check a video with Zhipu AI CogVideoX-3. Returns the task id and, when ready, video URLs.',
  inputSchema: {
    type: 'object',
    properties: {
      prompt: {
        type: 'string',
        description: 'Text prompt for the video. CogVideoX-3 supports up to 512 characters.',
      },
      image_url: {
        oneOf: [
          { type: 'string' },
          { type: 'array', items: { type: 'string' }, minItems: 2, maxItems: 2 },
        ],
        description: 'Optional source image URL/Base64, or first-frame and last-frame image URLs/Base64 values.',
      },
      task_id: {
        type: 'string',
        description: 'Existing async task id to check instead of starting a new generation.',
      },
      quality: {
        type: 'string',
        enum: ['speed', 'quality'],
        default: 'speed',
      },
      with_audio: {
        type: 'boolean',
        default: false,
      },
      size: {
        type: 'string',
        enum: ['1280x720', '720x1280', '1024x1024', '1920x1080', '1080x1920', '2048x1080', '3840x2160'],
        default: '1920x1080',
      },
      fps: {
        type: 'integer',
        enum: [30, 60],
        default: 30,
      },
      duration: {
        type: 'integer',
        enum: [5, 10],
        default: 5,
      },
      wait_for_result: {
        type: 'boolean',
        description: 'Poll async result until success, failure, or timeout.',
        default: true,
      },
      timeout_ms: {
        type: 'integer',
        description: 'Maximum polling time when wait_for_result is true.',
        default: 180000,
        minimum: 1000,
      },
      poll_interval_ms: {
        type: 'integer',
        description: 'Polling interval when wait_for_result is true.',
        default: 5000,
        minimum: 500,
      },
      watermark_enabled: {
        type: 'boolean',
        description: 'Whether Zhipu should add AI-generated content watermarks.',
      },
      request_id: {
        type: 'string',
        description: 'Optional unique client request id.',
      },
      user_id: {
        type: 'string',
        description: 'Optional end-user id for platform abuse mitigation.',
      },
    },
    additionalProperties: false,
  },
}

const tools = [imageTool, videoTool]

let buffer = ''
process.stdin.setEncoding('utf8')
process.stdin.on('data', chunk => {
  buffer += chunk
  while (true) {
    const next = buffer.indexOf('\n')
    if (next < 0) return
    const line = buffer.slice(0, next).trim()
    buffer = buffer.slice(next + 1)
    if (line !== '') void handleLine(line)
  }
})

async function handleLine(line) {
  let message
  try {
    message = JSON.parse(line)
  } catch (error) {
    writeError(null, -32700, `Invalid JSON: ${errorMessage(error)}`)
    return
  }

  if (message.id === undefined) return

  try {
    const result = await handleRequest(message.method, message.params ?? {})
    write({ jsonrpc: JSON_RPC, id: message.id, result })
  } catch (error) {
    writeError(message.id, -32603, errorMessage(error))
  }
}

async function handleRequest(method, params) {
  switch (method) {
    case 'initialize':
      return {
        protocolVersion: params.protocolVersion ?? '2024-11-05',
        capabilities: { tools: {} },
        serverInfo: { name: 'dsh-zhipu-media', version: '0.1.0' },
      }
    case 'tools/list':
      return { tools }
    case 'tools/call':
      return await callTool(params)
    default:
      throw new Error(`unsupported MCP method ${method}`)
  }
}

async function callTool(params) {
  const name = stringField(params, 'name')
  const args = objectField(params, 'arguments')
  try {
    switch (name) {
      case 'generate_image':
        return textResult(await generateImage(args))
      case 'generate_video':
        return textResult(await generateVideo(args))
      default:
        return errorResult(`unknown tool ${name}`)
    }
  } catch (error) {
    return errorResult(errorMessage(error))
  }
}

async function generateImage(args) {
  const prompt = stringField(args, 'prompt')
  const body = clean({
    model: IMAGE_MODEL,
    prompt,
    size: optionalString(args, 'size'),
    quality: optionalString(args, 'quality'),
    watermark_enabled: optionalBoolean(args, 'watermark_enabled'),
    user_id: optionalString(args, 'user_id'),
  })
  const response = await post('/paas/v4/images/generations', body)
  return {
    model: IMAGE_MODEL,
    image_url: response.data?.[0]?.url,
    response,
  }
}

async function generateVideo(args) {
  const taskId = optionalString(args, 'task_id')
  const wait = optionalBoolean(args, 'wait_for_result') ?? true
  if (taskId !== undefined) {
    return await maybePollVideo(taskId, wait, args)
  }

  const prompt = optionalString(args, 'prompt')
  const imageUrl = optionalImageUrl(args.image_url)
  if (prompt === undefined && imageUrl === undefined) {
    throw new Error('generate_video requires prompt, image_url, or task_id')
  }

  const body = clean({
    model: VIDEO_MODEL,
    prompt,
    image_url: imageUrl,
    quality: optionalString(args, 'quality'),
    with_audio: optionalBoolean(args, 'with_audio'),
    size: optionalString(args, 'size'),
    fps: optionalInteger(args, 'fps'),
    duration: optionalInteger(args, 'duration'),
    watermark_enabled: optionalBoolean(args, 'watermark_enabled'),
    request_id: optionalString(args, 'request_id'),
    user_id: optionalString(args, 'user_id'),
  })
  const response = await post('/paas/v4/videos/generations', body)
  if (!wait || typeof response.id !== 'string') {
    return { model: VIDEO_MODEL, task_id: response.id, response }
  }
  const result = await maybePollVideo(response.id, true, args)
  return { model: VIDEO_MODEL, task_id: response.id, initial_response: response, ...result }
}

async function maybePollVideo(taskId, wait, args) {
  if (!wait) {
    return { task_id: taskId, response: await get(`/paas/v4/async-result/${encodeURIComponent(taskId)}`) }
  }
  const timeoutMs = optionalInteger(args, 'timeout_ms') ?? 180_000
  const intervalMs = optionalInteger(args, 'poll_interval_ms') ?? 5_000
  const deadline = Date.now() + timeoutMs
  let response
  do {
    response = await get(`/paas/v4/async-result/${encodeURIComponent(taskId)}`)
    if (response.task_status === 'SUCCESS' || response.task_status === 'FAIL') {
      return { task_id: taskId, video_url: response.video_result?.[0]?.url, cover_image_url: response.video_result?.[0]?.cover_image_url, response }
    }
    await delay(intervalMs)
  } while (Date.now() < deadline)
  return { task_id: taskId, task_status: response?.task_status ?? 'UNKNOWN', response }
}

async function post(path, body) {
  return await zhipuFetch(path, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
}

async function get(path) {
  return await zhipuFetch(path, { method: 'GET' })
}

async function zhipuFetch(path, init) {
  const apiKey = apiKeyFromEnv()
  const response = await fetch(`${baseUrl()}${path}`, {
    ...init,
    headers: {
      ...init.headers,
      authorization: `Bearer ${apiKey}`,
    },
  })
  const text = await response.text()
  const body = text === '' ? {} : JSON.parse(text)
  if (!response.ok) {
    throw new Error(`Zhipu API ${response.status}: ${JSON.stringify(body)}`)
  }
  return body
}

function apiKeyFromEnv() {
  const apiKey = process.env.ZHIPUAI_API_KEY?.trim() || process.env.ZAI_API_KEY?.trim() || process.env.ZHIPU_API_KEY?.trim()
  if (apiKey === undefined || apiKey === '') {
    throw new Error('missing ZHIPUAI_API_KEY; set ZHIPUAI_API_KEY, ZAI_API_KEY, or ZHIPU_API_KEY before calling Zhipu media tools')
  }
  return apiKey
}

function baseUrl() {
  return (process.env.ZHIPUAI_BASE_URL?.trim() || process.env.ZAI_BASE_URL?.trim() || DEFAULT_BASE_URL).replace(/\/+$/, '')
}

function textResult(value) {
  return { content: [{ type: 'text', text: JSON.stringify(value, null, 2) }] }
}

function errorResult(message) {
  return { content: [{ type: 'text', text: message }], isError: true }
}

function write(message) {
  process.stdout.write(`${JSON.stringify(message)}\n`)
}

function writeError(id, code, message) {
  write({ jsonrpc: JSON_RPC, id, error: { code, message } })
}

function objectField(value, field) {
  const found = value?.[field]
  if (typeof found !== 'object' || found === null || Array.isArray(found)) {
    throw new Error(`${field} must be an object`)
  }
  return found
}

function stringField(value, field) {
  const found = value?.[field]
  if (typeof found !== 'string' || found.trim() === '') {
    throw new Error(`${field} must be a non-empty string`)
  }
  return found
}

function optionalString(value, field) {
  const found = value?.[field]
  if (found === undefined) return undefined
  if (typeof found !== 'string' || found.trim() === '') {
    throw new Error(`${field} must be a non-empty string when provided`)
  }
  return found
}

function optionalBoolean(value, field) {
  const found = value?.[field]
  if (found === undefined) return undefined
  if (typeof found !== 'boolean') throw new Error(`${field} must be a boolean when provided`)
  return found
}

function optionalInteger(value, field) {
  const found = value?.[field]
  if (found === undefined) return undefined
  if (!Number.isInteger(found)) throw new Error(`${field} must be an integer when provided`)
  return found
}

function optionalImageUrl(value) {
  if (value === undefined) return undefined
  if (typeof value === 'string') return value
  if (Array.isArray(value) && value.length === 2 && value.every(item => typeof item === 'string' && item.trim() !== '')) {
    return value
  }
  throw new Error('image_url must be a string or an array of exactly two non-empty strings')
}

function clean(value) {
  return Object.fromEntries(Object.entries(value).filter(([, entry]) => entry !== undefined))
}

function delay(ms) {
  return new Promise(resolve => setTimeout(resolve, ms))
}

function errorMessage(error) {
  return error instanceof Error ? error.message : String(error)
}
