/**
 * Model-facing stateful Zhaoxin Education WeChat promotional-video workflow. The
 * tool owns run records, starts three narrow child-agent roles (storyboard split,
 * image prompt, image-to-video prompt), generates images and clips itself through
 * the configured media tools, and concatenates the clips into a local video.
 * @module @deepseek-ai/dsh-tool-zhaoxin-video-workflow
 */

import { execFile } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { isAbsolute, join } from 'node:path'
import { promisify } from 'node:util'
import type { Context } from '@deepseek-ai/cordis'
import z from '@deepseek-ai/schemastery'
import type { Agent } from '@deepseek-ai/dsh-agent'
import type { CallId, ContentBlock } from '@deepseek-ai/dsh-llm'
import { CallId as makeCallId } from '@deepseek-ai/dsh-llm'
import type { JsonValue } from '@deepseek-ai/dsh-session'
import type { SubagentResult } from '@deepseek-ai/dsh-subagent'
import { defineTool } from '@deepseek-ai/dsh-tools'
import type {
  ObjectJsonSchema,
  ToolCallView,
  ToolExecutionResult,
  ToolExecutionToken,
  ToolRestriction,
  ToolResultView,
} from '@deepseek-ai/dsh-tools'
// Declaration merge only: makes ctx.systemPrompt and ctx.subagents visible.
import type {} from '@deepseek-ai/dsh-system-prompt'
import type {} from '@deepseek-ai/dsh-subagent'

const ffmpegExec = promisify(execFile)

export const name = 'tool-zhaoxin-video-workflow'
export const inject = ['tools', 'subagents', 'systemPrompt']

/** Deployment policy for the stateful Zhaoxin video workflow tool. */
export interface Config {
  /** Model-facing tool name (default `zhaoxin_video_workflow`). */
  toolName?: string
  /** Subagent provider used by the workflow (default `spawn`). */
  subagentProvider?: string
  /** Maximum child-agent calls one tool call may start (default 12). */
  maxTotalAgents?: number
  /** Maximum characters in the rendered parent-facing result (default 16000). */
  maxResultChars?: number
  /** Image tool name called by the host workflow layer (default GLM-Image). */
  imageToolName?: string
  /** Video tool name called by the host workflow layer (default CogVideoX-3). */
  videoToolName?: string
  /** Record directory; relative values are resolved under the parent session cwd. */
  recordDir?: string
}

/** Schemastery configuration for the stateful Zhaoxin video workflow tool. */
export const Config: z<Config> = z.object({
  toolName: z.string().default('zhaoxin_video_workflow'),
  subagentProvider: z.string().default('spawn'),
  maxTotalAgents: z.number().step(1).min(1).max(Number.MAX_SAFE_INTEGER).default(12),
  maxResultChars: z.number().step(1).min(1).max(Number.MAX_SAFE_INTEGER).default(16_000),
  imageToolName: z.string().default('mcp__zhipu_media_marketing__generate_image'),
  videoToolName: z.string().default('mcp__zhipu_media_marketing__generate_video'),
  recordDir: z.string().default('.dsh/zhaoxin-video-workflows'),
})

interface ResolvedConfig {
  readonly toolName: string
  readonly subagentProvider: string
  readonly maxTotalAgents: number
  readonly maxResultChars: number
  readonly imageToolName: string
  readonly videoToolName: string
  readonly recordDir: string
}

interface ZhaoxinVideoWorkflowCallArgs {
  sourceUrl?: string
  copy?: string
  runId?: string
  confirmedStoryboard?: boolean
}

type WorkflowStatus =
  | 'needs_user_input'
  | 'needs_storyboard_confirmation'
  | 'needs_revision'
  | 'video_ready'

interface VideoWorkflowResult {
  readonly status: WorkflowStatus
  readonly message: string
  readonly questions: readonly string[]
  readonly storyboard: readonly SceneRecord[]
  readonly videoPath: string
  readonly coverUrl: string
  readonly recordPath: string
}

interface StoryboardSplitResult {
  readonly status: 'ready' | 'needs_user_input'
  readonly message?: string
  readonly questions?: readonly string[]
  readonly storyboard?: readonly StoryboardScene[]
}

interface StoryboardScene {
  readonly sceneId: string
  readonly caption: string
  readonly visualBrief: string
  readonly videoPrompt: string
  readonly duration: number
}

interface ImagePromptResult {
  readonly sceneId: string
  readonly positivePrompt: string
  readonly negativePrompt: string
  readonly size: string
  readonly toolArgs?: unknown
}

interface ClipPromptResult {
  readonly sceneId: string
  readonly imageUrl: string
  readonly prompt: string
  readonly duration: number
  readonly toolArgs?: unknown
}

type SceneStatus =
  | 'storyboard_ready'
  | 'image_generated'
  | 'clip_generated'

interface SceneRecord extends StoryboardScene {
  status: SceneStatus
  imagePath: string
  imagePrompt: ImagePromptResult | null
  clipPath: string
  clipPrompt: ClipPromptResult | null
}

interface WorkflowRecord {
  runId: string
  status:
    | 'source_pending'
    | 'storyboard_ready'
    | 'video_ready'
  sourceUrl: string
  copy: string
  storyboard: SceneRecord[]
  videoPath: string
  coverUrl: string
}

interface ExecutionState {
  agentsStarted: number
}

const EMPTY_TOOL_FILTER = { allow: [] as const }
// The storyboard split child may fetch an article URL directly; every other child stays tool-free.
const WEB_FETCH_FILTER: ToolRestriction = { allow: ['web_fetch'] }
const RUN_ID_PATTERN = /^[A-Za-z0-9_-]+$/
const TRUNCATION_NOTICE = '\n... [truncated]'

const DESCRIPTION = 'Run the stateful Zhaoxin Education WeChat promotional-video workflow: extract copy from a '
  + 'link or pasted text, split it into a style-locked storyboard, generate one image per scene, turn each scene '
  + 'image into a video clip, and after human storyboard confirmation concatenate the clips into a locally-saved video.'

const storyboardSchema: ObjectJsonSchema = {
  type: 'object',
  properties: {
    status: { type: 'string', enum: ['ready', 'needs_user_input'] },
    message: { type: 'string' },
    questions: { type: 'array', items: { type: 'string' } },
    storyboard: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          sceneId: { type: 'string' },
          caption: { type: 'string' },
          visualBrief: { type: 'string' },
          videoPrompt: { type: 'string' },
          duration: { type: 'integer' },
        },
        required: ['sceneId', 'caption', 'visualBrief', 'videoPrompt', 'duration'],
        additionalProperties: false,
      },
    },
  },
  required: ['status'],
  additionalProperties: false,
}

const imagePromptSchema: ObjectJsonSchema = {
  type: 'object',
  properties: {
    sceneId: { type: 'string' },
    positivePrompt: { type: 'string' },
    negativePrompt: { type: 'string' },
    size: { type: 'string' },
    toolArgs: { type: 'object', additionalProperties: true },
  },
  required: ['sceneId', 'positivePrompt', 'negativePrompt', 'size'],
  additionalProperties: false,
}

const clipPromptSchema: ObjectJsonSchema = {
  type: 'object',
  properties: {
    sceneId: { type: 'string' },
    imageUrl: { type: 'string' },
    prompt: { type: 'string' },
    duration: { type: 'integer' },
    toolArgs: { type: 'object', additionalProperties: true },
  },
  required: ['sceneId', 'imageUrl', 'prompt', 'duration'],
  additionalProperties: false,
}

function resolveConfig(config: Config): ResolvedConfig {
  const toolName = config.toolName ?? 'zhaoxin_video_workflow'
  const subagentProvider = config.subagentProvider ?? 'spawn'
  const maxTotalAgents = config.maxTotalAgents ?? 12
  const maxResultChars = config.maxResultChars ?? 16_000
  const imageToolName = config.imageToolName ?? 'mcp__zhipu_media_marketing__generate_image'
  const videoToolName = config.videoToolName ?? 'mcp__zhipu_media_marketing__generate_video'
  const recordDir = config.recordDir ?? '.dsh/zhaoxin-video-workflows'
  for (const [field, value] of Object.entries({ toolName, subagentProvider, imageToolName, videoToolName, recordDir })) {
    if (value.length === 0 || value !== value.trim()) throw new TypeError(`${field} must be a non-empty normalized string`)
  }
  if (!Number.isSafeInteger(maxTotalAgents) || maxTotalAgents < 1) {
    throw new TypeError('maxTotalAgents must be a positive safe integer')
  }
  if (!Number.isSafeInteger(maxResultChars) || maxResultChars < 1) {
    throw new TypeError('maxResultChars must be a positive safe integer')
  }
  return { toolName, subagentProvider, maxTotalAgents, maxResultChars, imageToolName, videoToolName, recordDir }
}

function parentCwd(parent: Agent): string {
  const cwd = parent.session.header.cwd
  return typeof cwd === 'string' && cwd.trim().length > 0 ? cwd : process.cwd()
}

function recordRoot(parent: Agent, config: ResolvedConfig): string {
  return isAbsolute(config.recordDir) ? config.recordDir : join(parentCwd(parent), config.recordDir)
}

function normalizeRunId(runId: string): string {
  const normalized = runId.trim()
  if (!RUN_ID_PATTERN.test(normalized)) throw new Error('Zhaoxin video workflow runId must contain only letters, numbers, _ or -')
  return normalized
}

function createRunId(): string {
  return `zhaoxin_video_${randomUUID().replaceAll('-', '')}`
}

function recordPath(root: string, runId: string): string {
  return join(root, `${normalizeRunId(runId)}.json`)
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function normalizeSource(args: ZhaoxinVideoWorkflowCallArgs): ZhaoxinVideoWorkflowCallArgs {
  const sourceUrl = args.sourceUrl?.trim()
  const copy = args.copy?.trim()
  if (args.runId === undefined && (sourceUrl ?? '') === '' && (copy ?? '') === '') {
    throw new Error('Zhaoxin video workflow requires a non-empty sourceUrl, copy, or an existing runId')
  }
  return {
    ...(sourceUrl === undefined || sourceUrl === '' ? {} : { sourceUrl }),
    ...(copy === undefined || copy === '' ? {} : { copy }),
    ...(args.runId === undefined ? {} : { runId: args.runId.trim() }),
    confirmedStoryboard: args.confirmedStoryboard === true,
  }
}

async function loadOrCreateRecord(
  args: ZhaoxinVideoWorkflowCallArgs,
  parent: Agent,
  config: ResolvedConfig,
): Promise<{ record: WorkflowRecord; path: string }> {
  const root = recordRoot(parent, config)
  await mkdir(root, { recursive: true })
  if (args.runId !== undefined) {
    const runId = normalizeRunId(args.runId)
    const path = recordPath(root, runId)
    const record = JSON.parse(await readFile(path, 'utf8')) as WorkflowRecord
    return { record, path }
  }
  const runId = createRunId()
  const path = recordPath(root, runId)
  const record: WorkflowRecord = {
    runId,
    status: 'source_pending',
    sourceUrl: args.sourceUrl ?? '',
    copy: args.copy ?? '',
    storyboard: [],
    videoPath: '',
    coverUrl: '',
  }
  await saveRecord(path, record)
  return { record, path }
}

async function saveRecord(path: string, record: WorkflowRecord): Promise<void> {
  await writeFile(path, `${JSON.stringify(record, null, 2)}\n`, 'utf8')
}

async function runStructuredChild<T>(
  ctx: Context,
  parent: Agent,
  config: ResolvedConfig,
  state: ExecutionState,
  label: string,
  prompt: string,
  schema: ObjectJsonSchema,
  signal: AbortSignal,
  toolFilter: ToolRestriction = EMPTY_TOOL_FILTER,
): Promise<T> {
  if (state.agentsStarted >= config.maxTotalAgents) {
    throw new Error(`Zhaoxin video workflow exceeded maxTotalAgents (${config.maxTotalAgents})`)
  }
  state.agentsStarted += 1
  const run = await ctx.subagents.start(config.subagentProvider, {
    label,
    prompt: [{ type: 'text', text: prompt }],
    parent,
    signal,
    outputSchema: schema,
    toolFilter,
  })
  try {
    const result: SubagentResult = await run.result
    if (result.stopReason !== 'completed') throw new Error(`${label} ended with ${result.stopReason}`)
    if (result.structured === undefined) throw new Error(`${label} did not return a structured result`)
    return result.structured as T
  } finally {
    await run.dispose()
  }
}

function storyboardPrompt(copy: string, sourceUrl: string): string {
  return [
    'Use the zhaoxin-video-storyboard skill as the分镜拆分子智能体 inside zhaoxin_video_workflow.',
    'Do not run shell commands. Do not write files. Return only JSON matching the schema.',
    'If a source URL is provided and no copy, fetch it with web_fetch and extract only the article body before splitting.',
    'Split the article copy into 3 to 6 style-locked scenes, each with a caption, visual brief, video prompt draft, and duration (5 or 10 seconds).',
    'Source URL:',
    sourceUrl.length === 0 ? '(none)' : sourceUrl,
    'Article copy:',
    copy.length === 0 ? '(none — fetch from the source URL if provided)' : copy,
  ].join('\n\n')
}

function imagePromptPrompt(scene: SceneRecord): string {
  return [
    'Use the zhaoxin-video-image skill as the图片生成子智能体 inside zhaoxin_video_workflow.',
    'Handle exactly one scene. Do not read or write files. Do not run shell commands. Return only JSON matching the schema.',
    'Scene:',
    JSON.stringify(scene, null, 2),
  ].join('\n\n')
}

function clipPromptPrompt(scene: SceneRecord): string {
  return [
    'Use the zhaoxin-video-clip skill as the图转视频子智能体 inside zhaoxin_video_workflow.',
    'Handle exactly one scene. Do not read or write files. Do not run shell commands. Return only JSON matching the schema.',
    'The scene image is at the imagePath below; set imageUrl to it and describe the motion forward from it as the first frame.',
    'Scene:',
    JSON.stringify(scene, null, 2),
  ].join('\n\n')
}

async function ensureStoryboard(
  ctx: Context,
  parent: Agent,
  config: ResolvedConfig,
  state: ExecutionState,
  record: WorkflowRecord,
  signal: AbortSignal,
): Promise<void> {
  if (record.storyboard.length > 0) return
  // A storyboard is derived from the source exactly once; later resumes reuse it.
  const split = await runStructuredChild<StoryboardSplitResult>(
    ctx,
    parent,
    config,
    state,
    'Zhaoxin video storyboard split',
    storyboardPrompt(record.copy, record.sourceUrl),
    storyboardSchema,
    signal,
    WEB_FETCH_FILTER,
  )
  if (split.status === 'needs_user_input') {
    record.status = 'source_pending'
    return
  }
  record.storyboard = (split.storyboard ?? []).map(scene => ({
    ...scene,
    status: 'storyboard_ready',
    imagePath: '',
    imagePrompt: null,
    clipPath: '',
    clipPrompt: null,
  }))
  record.status = 'storyboard_ready'
}

function renderContent(content: readonly ContentBlock[]): string {
  return content.map(block => block.type === 'text' ? block.text : `[${block.type}]`).join('\n')
}

function findStringField(value: unknown, keys: ReadonlySet<string>): string | undefined {
  if (typeof value === 'string' && value.trim().length > 0) return value
  if (Array.isArray(value)) {
    for (const item of value) {
      const found = findStringField(item, keys)
      if (found !== undefined) return found
    }
    return undefined
  }
  if (!isRecord(value)) return undefined
  for (const [key, nested] of Object.entries(value)) {
    if (keys.has(key) && typeof nested === 'string' && nested.trim().length > 0) return nested
  }
  for (const nested of Object.values(value)) {
    const found = findStringField(nested, keys)
    if (found !== undefined) return found
  }
  return undefined
}

function extractLocation(value: unknown, keys: readonly string[], label: string): string {
  const found = findStringField(value, new Set(keys))
  if (found !== undefined) return found
  throw new Error(`${label} result did not include a URL or path`)
}

function normalizedString(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  const normalized = value.trim()
  return normalized.length === 0 ? undefined : normalized
}

function imageToolArgs(promptResult: ImagePromptResult): Record<string, JsonValue> {
  const args = isRecord(promptResult.toolArgs)
    ? { ...promptResult.toolArgs } as Record<string, JsonValue>
    : { size: promptResult.size }
  const prompt = normalizedString(args.prompt) ?? normalizedString(promptResult.positivePrompt)
  if (prompt === undefined) throw new Error(`image prompt child returned an empty prompt for ${promptResult.sceneId}`)
  args.prompt = prompt
  args.size ??= promptResult.size
  return args
}

function clipToolArgs(promptResult: ClipPromptResult): Record<string, JsonValue> {
  if (isRecord(promptResult.toolArgs)) return promptResult.toolArgs as Record<string, JsonValue>
  return { prompt: promptResult.prompt, image_url: promptResult.imageUrl, duration: promptResult.duration }
}

async function generateImage(
  ctx: Context,
  parent: Agent,
  config: ResolvedConfig,
  exec: ToolExecutionToken,
  callId: CallId,
  signal: AbortSignal,
  sceneId: string,
  promptResult: ImagePromptResult,
): Promise<string> {
  const result = await ctx.tools.execute({
    signal,
    callId: makeCallId(`${callId}:image:${sceneId}`),
    rootCallId: callId,
    parent: exec,
    agent: parent,
    name: config.imageToolName,
    arguments: imageToolArgs(promptResult),
  })
  if (result.isError) throw new Error(`image generation failed for ${sceneId}: ${renderContent(result.content)}`)
  return extractLocation(
    (result as ToolExecutionResult & { value?: unknown }).value,
    ['url', 'image_url', 'imageUrl', 'path', 'localPath', 'file', 'output'],
    'image generation',
  )
}

async function generateClip(
  ctx: Context,
  parent: Agent,
  config: ResolvedConfig,
  exec: ToolExecutionToken,
  callId: CallId,
  signal: AbortSignal,
  sceneId: string,
  promptResult: ClipPromptResult,
): Promise<string> {
  const result = await ctx.tools.execute({
    signal,
    callId: makeCallId(`${callId}:clip:${sceneId}`),
    rootCallId: callId,
    parent: exec,
    agent: parent,
    name: config.videoToolName,
    arguments: clipToolArgs(promptResult),
  })
  if (result.isError) throw new Error(`video generation failed for ${sceneId}: ${renderContent(result.content)}`)
  return extractLocation(
    (result as ToolExecutionResult & { value?: unknown }).value,
    ['video_url', 'url', 'videoUrl', 'path', 'localPath', 'file'],
    'video generation',
  )
}

async function runMediaStages(
  ctx: Context,
  parent: Agent,
  config: ResolvedConfig,
  state: ExecutionState,
  record: WorkflowRecord,
  exec: ToolExecutionToken,
  callId: CallId,
  signal: AbortSignal,
): Promise<void> {
  for (const scene of record.storyboard) {
    if (scene.status === 'clip_generated') continue
    if (scene.status === 'storyboard_ready') {
      const imagePrompt = await runStructuredChild<ImagePromptResult>(
        ctx, parent, config, state,
        `Zhaoxin image prompt: ${scene.sceneId}`,
        imagePromptPrompt(scene), imagePromptSchema, signal,
      )
      if (imagePrompt.sceneId !== scene.sceneId) {
        throw new Error(`image prompt child returned sceneId "${imagePrompt.sceneId}" for "${scene.sceneId}"`)
      }
      scene.imagePrompt = imagePrompt
      scene.imagePath = await generateImage(ctx, parent, config, exec, callId, signal, scene.sceneId, imagePrompt)
      scene.status = 'image_generated'
    }
    const clipPrompt = await runStructuredChild<ClipPromptResult>(
      ctx, parent, config, state,
      `Zhaoxin clip prompt: ${scene.sceneId}`,
      clipPromptPrompt(scene), clipPromptSchema, signal,
    )
    if (clipPrompt.sceneId !== scene.sceneId) {
      throw new Error(`clip prompt child returned sceneId "${clipPrompt.sceneId}" for "${scene.sceneId}"`)
    }
    scene.clipPrompt = clipPrompt
    scene.clipPath = await generateClip(ctx, parent, config, exec, callId, signal, scene.sceneId, clipPrompt)
    scene.status = 'clip_generated'
  }
}

function isRemoteLocation(location: string): boolean {
  return location.startsWith('http://') || location.startsWith('https://')
}

/** Download a remote clip URL into a workspace temp file, returning its local path. */
async function materializeClip(location: string, workDir: string, sceneId: string): Promise<string> {
  const dest = join(workDir, `${sceneId}.mp4`)
  const response = await fetch(location)
  if (!response.ok) throw new Error(`clip download for ${sceneId} returned ${response.status}`)
  const body = new Uint8Array(await response.arrayBuffer())
  await writeFile(dest, body)
  return dest
}

async function concatenateClips(record: WorkflowRecord): Promise<{ videoPath: string; coverUrl: string }> {
  const clips = record.storyboard.filter(scene => scene.clipPath.length > 0).map(scene => scene.clipPath)
  if (clips.length === 0) throw new Error('Zhaoxin video workflow has no clips to concatenate')
  if (clips.length === 1) {
    const single = clips[0]
    if (single === undefined) throw new Error('Zhaoxin video workflow clip is empty')
    if (!isRemoteLocation(single)) return { videoPath: single, coverUrl: record.coverUrl }
  }
  const workDir = await mkdtemp(join(tmpdir(), 'dsh-zhaoxin-video-'))
  const localClips: string[] = []
  for (const [index, clip] of clips.entries()) {
    localClips.push(isRemoteLocation(clip) ? await materializeClip(clip, workDir, `scene-${index + 1}`) : clip)
  }
  const listPath = join(workDir, 'concat.txt')
  const outputPath = join(workDir, 'final.mp4')
  await writeFile(listPath, `${localClips.map(path => `file '${path.replaceAll("'", "\\'")}'`).join('\n')}\n`, 'utf8')
  await ffmpegExec('ffmpeg', ['-y', '-f', 'concat', '-safe', '0', '-i', listPath, '-c', 'copy', outputPath])
  return { videoPath: outputPath, coverUrl: record.coverUrl }
}

async function finalize(
  record: WorkflowRecord,
  args: ZhaoxinVideoWorkflowCallArgs,
): Promise<{ record: WorkflowRecord; result: VideoWorkflowResult }> {
  if (record.status === 'source_pending') {
    return {
      record,
      result: {
        status: 'needs_user_input',
        message: '来源阶段没有返回可用文案。',
        questions: ['请提供文章链接或文案。'],
        storyboard: record.storyboard,
        videoPath: '',
        coverUrl: '',
        recordPath: '',
      },
    }
  }
  if (args.confirmedStoryboard !== true) {
    return {
      record,
      result: {
        status: 'needs_storyboard_confirmation',
        message: '分镜脚本和分镜图已完成，请人工确认后再生成最终视频。',
        questions: ['请确认分镜是否可以进入视频生成阶段。'],
        storyboard: record.storyboard,
        videoPath: '',
        coverUrl: '',
        recordPath: '',
      },
    }
  }
  if (record.storyboard.some(scene => scene.status !== 'clip_generated')) {
    return {
      record,
      result: {
        status: 'needs_revision',
        message: '部分分镜尚未完成片段生成，无法拼接。',
        questions: [],
        storyboard: record.storyboard,
        videoPath: '',
        coverUrl: '',
        recordPath: '',
      },
    }
  }
  const { videoPath, coverUrl } = await concatenateClips(record)
  record.videoPath = videoPath
  record.coverUrl = coverUrl
  record.status = 'video_ready'
  return {
    record,
    result: {
      status: 'video_ready',
      message: '最终视频已生成。',
      questions: [],
      storyboard: record.storyboard,
      videoPath,
      coverUrl,
      recordPath: '',
    },
  }
}

function withRecordPath(result: VideoWorkflowResult, path: string): VideoWorkflowResult {
  return { ...result, recordPath: path }
}

function renderWorkflowResult(result: VideoWorkflowResult, maxChars: number): string {
  const videoNote = result.status === 'video_ready'
    ? `\nVideo path: ${result.videoPath}\nDelivery: saved locally only. Upload to the WeChat material library is a separate manual step.`
    : ''
  const text = [
    `Zhaoxin video workflow status: ${result.status}`,
    `Message: ${result.message}`,
    result.questions.length === 0 ? 'Questions: none' : `Questions:\n${result.questions.map(item => `- ${item}`).join('\n')}`,
    result.storyboard.length === 0
      ? 'Storyboard: not ready'
      : `Storyboard:\n${result.storyboard.map(scene => `- ${scene.sceneId}: ${scene.caption} (${scene.duration}s; ${scene.status})`).join('\n')}`,
    result.coverUrl.length === 0 ? 'Cover: none' : `Cover: ${result.coverUrl}`,
    videoNote,
  ].filter(line => line !== '').join('\n\n')
  if (text.length <= maxChars) return text
  if (maxChars <= TRUNCATION_NOTICE.length) return TRUNCATION_NOTICE.slice(0, maxChars)
  return `${text.slice(0, maxChars - TRUNCATION_NOTICE.length)}${TRUNCATION_NOTICE}`
}

function renderToolOutput(value: JsonValue, maxChars: number): string {
  if (!isRecord(value)) throw new Error('Zhaoxin video workflow output must be an object')
  return renderWorkflowResult(value['result'] as unknown as VideoWorkflowResult, maxChars)
}

function presentCall(args: ZhaoxinVideoWorkflowCallArgs): ToolCallView {
  return { card: 'generic', title: 'zhaoxin_video_workflow', rawInput: args.sourceUrl ?? args.copy ?? args.runId ?? '' }
}

function presentResult(args: ZhaoxinVideoWorkflowCallArgs, result: { content: ContentBlock[]; isError: boolean }): ToolResultView {
  void args
  void result
  return { card: 'generic' }
}

/** Register the stateful Zhaoxin video workflow tool and its marketing-preset usage policy. */
export function apply(ctx: Context, config: Config): void {
  const resolved = resolveConfig(config)
  ctx.systemPrompt.section({
    name: `tool:${resolved.toolName}`,
    order: 118,
    text: `Use the ${resolved.toolName} tool ONLY for Zhaoxin Education WeChat promotional-video workflows that need copy extraction, storyboarding, per-scene image generation, image-to-video clips, and local concatenation. It stops for missing copy, storyboard confirmation, and revision failures; it never uploads to the WeChat material library on its own. For WeChat article drafting use zhaoxin_wechat_workflow.`,
  })
  ctx.tools.register(defineTool({
    name: resolved.toolName,
    description: DESCRIPTION,
    parameters: {
      sourceUrl: {
        type: 'string',
        description: 'URL to crawl for the article content. Use this or copy, not both.',
      },
      copy: {
        type: 'string',
        description: 'Pasted article copy used directly when no URL is provided.',
      },
      runId: {
        type: 'string',
        description: 'Existing workflow run id to resume without re-splitting the source.',
      },
      confirmedStoryboard: {
        type: 'boolean',
        description: 'Set true only after the human has explicitly confirmed the storyboard can enter video generation.',
      },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          runId: { type: 'string', required: true },
          recordPath: { type: 'string', required: true },
          agentsStarted: { type: 'integer', required: true },
          result: { type: 'json', required: true },
        },
      },
      render: (_args, value) => [{
        type: 'text',
        text: renderToolOutput(value, resolved.maxResultChars),
      }],
    },
    async execute(args, exec) {
      const parent = exec.agent
      if (parent === undefined) {
        throw new Error('Zhaoxin video workflow requires a calling agent (exec.agent was undefined)')
      }
      const normalized = normalizeSource(args)
      const { record, path } = await loadOrCreateRecord(normalized, parent, resolved)
      const state: ExecutionState = { agentsStarted: 0 }

      // The whole body runs under one finally that always persists `record`:
      // ensureStoryboard/runMediaStages mutate scenes in place as each child and
      // media call completes, so a later throw (a failed image/video call, a
      // maxTotalAgents cutoff, ffmpeg failing) must not discard already-paid-for
      // progress. Without this, a retry with the same runId would redo completed
      // scenes instead of resuming past them.
      try {
        await ensureStoryboard(ctx, parent, resolved, state, record, exec.signal)
        if (record.status !== 'source_pending' && normalized.confirmedStoryboard === true) {
          await runMediaStages(ctx, parent, resolved, state, record, exec.token, exec.callId, exec.signal)
        }
        const final = await finalize(record, normalized)
        return {
          runId: record.runId,
          recordPath: path,
          agentsStarted: state.agentsStarted,
          result: withRecordPath(final.result, path) as unknown as JsonValue,
        }
      } finally {
        await saveRecord(path, record)
      }
    },
    presentCall,
    presentResult,
  }))
}
