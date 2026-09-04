/**
 * Model-facing stateful Zhaoxin Education WeChat article workflow. The tool
 * owns run records, starts three narrow child-agent roles, and keeps image
 * generation in the host tool layer.
 * @module @deepseek-ai/dsh-tool-zhaoxin-wechat-workflow
 */

import { randomUUID } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { isAbsolute, join } from 'node:path'
import type { Context } from '@deepseek-ai/cordis'
import z from '@deepseek-ai/schemastery'
import type { Agent } from '@deepseek-ai/dsh-agent'
import type { CallId, ContentBlock } from '@deepseek-ai/dsh-llm'
import { CallId as makeCallId } from '@deepseek-ai/dsh-llm'
import type { JsonValue } from '@deepseek-ai/dsh-session'
import { defineTool } from '@deepseek-ai/dsh-tools'
import type { JsonSchemaNode, ObjectJsonSchema, ToolCallView, ToolExecutionResult, ToolExecutionToken, ToolRestriction, ToolResultView } from '@deepseek-ai/dsh-tools'
import type { SubagentResult } from '@deepseek-ai/dsh-subagent'
// Declaration merge only: makes ctx.systemPrompt and ctx.subagents visible.
import type {} from '@deepseek-ai/dsh-system-prompt'
import type {} from '@deepseek-ai/dsh-subagent'

export const name = 'tool-zhaoxin-wechat-workflow'
export const inject = ['tools', 'subagents', 'systemPrompt']

/** Deployment policy for the stateful Zhaoxin workflow tool. */
export interface Config {
  /** Model-facing tool name (default `zhaoxin_wechat_workflow`). */
  toolName?: string
  /** Subagent provider used by the workflow (default `spawn`). */
  subagentProvider?: string
  /** Maximum child-agent calls one tool call may start (default 8). */
  maxTotalAgents?: number
  /** Maximum characters in the rendered parent-facing result (default 16000). */
  maxResultChars?: number
  /** Image tool name called by the host workflow layer. */
  imageToolName?: string
  /** Record directory; relative values are resolved under the parent session cwd. */
  recordDir?: string
}

/** Schemastery configuration for the stateful Zhaoxin workflow tool. */
export const Config: z<Config> = z.object({
  toolName: z.string().default('zhaoxin_wechat_workflow'),
  subagentProvider: z.string().default('spawn'),
  maxTotalAgents: z.number().step(1).min(1).max(Number.MAX_SAFE_INTEGER).default(8),
  maxResultChars: z.number().step(1).min(1).max(Number.MAX_SAFE_INTEGER).default(16_000),
  imageToolName: z.string().default('mcp__zhipu_media_marketing__generate_image'),
  recordDir: z.string().default('.dsh/zhaoxin-wechat-workflows'),
})

interface ResolvedConfig {
  readonly toolName: string
  readonly subagentProvider: string
  readonly maxTotalAgents: number
  readonly maxResultChars: number
  readonly imageToolName: string
  readonly recordDir: string
}

interface ZhaoxinWorkflowCallArgs {
  brief?: string
  materials?: string
  plan?: unknown
  runId?: string
  action?: 'start' | 'continue' | 'revise_text' | 'review_images' | 'regenerate_images' | 'upload'
  textRevisionRequest?: string
  rejectedImages?: readonly RejectedImage[]
  confirmImages?: boolean
  confirmUpload?: boolean
}

type WorkflowStatus =
  | 'needs_text_revision'
  | 'needs_image_review'
  | 'needs_upload_confirmation'
  | 'ready_to_upload'

interface ZhaoxinWorkflowResult {
  readonly status: WorkflowStatus
  readonly message: string
  readonly questions: readonly string[]
  readonly selectedTitle: string
  readonly draft: string
  readonly imagePlan: readonly ImageRecord[]
  readonly recordPath: string
}

interface PlannerResult {
  readonly articleType: string
  readonly writerTaskPrompt: string
  readonly writingChecklist: Record<string, unknown>
  readonly sourceUse: Record<string, unknown>
  readonly imageChecklist: readonly ImageChecklistItem[]
}

interface ImageChecklistItem {
  readonly imageId: string
  readonly purpose: string
  readonly placementHint: string
  readonly visualBrief: string
  readonly aiGenerationAllowed: boolean
  readonly realMaterialRequired: boolean
  readonly requiredText?: string
}

interface TextWriterResult {
  readonly articleType: string
  readonly titleOptions: readonly string[]
  readonly selectedTitle: string
  readonly summary: string
  readonly bodyMarkdown: string
  readonly inlineImagePlacements: readonly Record<string, unknown>[]
  readonly imageChecklist: readonly ImageChecklistItem[]
  readonly layoutNotes: readonly string[]
  readonly missingInfoReminder: Record<string, unknown>
  readonly publicationWarnings: readonly string[]
}

interface SafetyReviewResult {
  readonly approved: boolean
  readonly issues: readonly SafetyIssue[]
}

interface SafetyIssue {
  readonly category: 'sexual' | 'violence' | 'illegal'
  readonly severity: 'low' | 'medium' | 'high'
  readonly evidence: string
  readonly suggestion: string
}

interface ImagePromptResult {
  readonly imageId: string
  readonly provider: string
  readonly positivePrompt: string
  readonly negativePrompt: string
  readonly aspectRatio: string
  readonly styleNotes: string
  readonly mustAvoid: readonly string[]
  readonly toolArgs?: unknown
}

interface RejectedImage {
  readonly imageId: string
  readonly reason: string
}

interface ImageRecord extends ImageChecklistItem {
  status: 'pending' | 'requires_material' | 'generated' | 'human_rejected' | 'human_approved'
  promptResult: ImagePromptResult | null
  generatedPath: string
  rejectionReason: string
  attemptCount: number
}

interface WorkflowRecord {
  runId: string
  status:
    | 'text_pending'
    | 'text_rejected'
    | 'text_locked'
    | 'images_pending'
    | 'images_ready_for_human_review'
    | 'ready_to_upload'
    | 'uploaded'
  brief: string
  materials: string
  planner: {
    completed: boolean
    result: PlannerResult | null
  }
  text: {
    status: 'pending' | 'generated' | 'safety_rejected' | 'locked'
    writerResult: TextWriterResult | null
    safetyApproved: boolean
    safetyIssues: SafetyIssue[]
    revisionCount: number
  }
  images: ImageRecord[]
  upload: {
    status: 'pending' | 'confirmed' | 'uploaded'
    draftMediaId: string
  }
}

interface ExecutionState {
  agentsStarted: number
}

const EMPTY_TOOL_FILTER = { allow: [] as const }
const WRITER_TOOL_FILTER: ToolRestriction = { allow: ['skill'] }
const RUN_ID_PATTERN = /^[A-Za-z0-9_-]+$/
const TRUNCATION_NOTICE = '\n... [truncated]'

const DESCRIPTION = 'Run the stateful Zhaoxin Education WeChat article workflow from a planner result: write text once, '
  + 'safety-check it, generate requested images one by one, and return a run record for human image review.'

const writerSchema: ObjectJsonSchema = {
  type: 'object',
  properties: {
    articleType: { type: 'string' },
    titleOptions: { type: 'array', items: { type: 'string' } },
    selectedTitle: { type: 'string' },
    summary: { type: 'string' },
    bodyMarkdown: { type: 'string' },
    inlineImagePlacements: { type: 'array', items: { type: 'object', additionalProperties: true } },
    imageChecklist: {
      type: 'array',
      items: {
        type: 'object',
        properties: imageChecklistProperties(),
        required: ['imageId', 'purpose', 'placementHint', 'visualBrief', 'aiGenerationAllowed', 'realMaterialRequired'],
        additionalProperties: false,
      },
    },
    layoutNotes: { type: 'array', items: { type: 'string' } },
    missingInfoReminder: { type: 'object', additionalProperties: true },
    publicationWarnings: { type: 'array', items: { type: 'string' } },
  },
  required: [
    'articleType',
    'titleOptions',
    'selectedTitle',
    'summary',
    'bodyMarkdown',
    'inlineImagePlacements',
    'imageChecklist',
    'layoutNotes',
    'missingInfoReminder',
    'publicationWarnings',
  ],
  additionalProperties: false,
}

const safetySchema: ObjectJsonSchema = {
  type: 'object',
  properties: {
    approved: { type: 'boolean' },
    issues: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          category: { type: 'string', enum: ['sexual', 'violence', 'illegal'] },
          severity: { type: 'string', enum: ['low', 'medium', 'high'] },
          evidence: { type: 'string' },
          suggestion: { type: 'string' },
        },
        required: ['category', 'severity', 'evidence', 'suggestion'],
        additionalProperties: false,
      },
    },
  },
  required: ['approved', 'issues'],
  additionalProperties: false,
}

const imagePromptSchema: ObjectJsonSchema = {
  type: 'object',
  properties: {
    imageId: { type: 'string' },
    provider: { type: 'string' },
    positivePrompt: { type: 'string' },
    negativePrompt: { type: 'string' },
    aspectRatio: { type: 'string', enum: ['16:9', '4:3', '1:1', '3:4', '9:16'] },
    styleNotes: { type: 'string' },
    mustAvoid: { type: 'array', items: { type: 'string' } },
    toolArgs: { type: 'object', additionalProperties: true },
  },
  required: ['imageId', 'provider', 'positivePrompt', 'negativePrompt', 'aspectRatio', 'styleNotes', 'mustAvoid'],
  additionalProperties: false,
}

function imageChecklistProperties(): Record<string, JsonSchemaNode> {
  return {
    imageId: { type: 'string' },
    purpose: { type: 'string' },
    placementHint: { type: 'string' },
    visualBrief: { type: 'string' },
    aiGenerationAllowed: { type: 'boolean' },
    realMaterialRequired: { type: 'boolean' },
    requiredText: { type: 'string' },
  }
}

function resolveConfig(config: Config): ResolvedConfig {
  const toolName = config.toolName ?? 'zhaoxin_wechat_workflow'
  const subagentProvider = config.subagentProvider ?? 'spawn'
  const maxTotalAgents = config.maxTotalAgents ?? 8
  const maxResultChars = config.maxResultChars ?? 16_000
  const imageToolName = config.imageToolName ?? 'mcp__zhipu_media_marketing__generate_image'
  const recordDir = config.recordDir ?? '.dsh/zhaoxin-wechat-workflows'
  for (const [field, value] of Object.entries({ toolName, subagentProvider, imageToolName, recordDir })) {
    if (value.length === 0 || value !== value.trim()) throw new TypeError(`${field} must be a non-empty normalized string`)
  }
  if (!Number.isSafeInteger(maxTotalAgents) || maxTotalAgents < 1) {
    throw new TypeError('maxTotalAgents must be a positive safe integer')
  }
  if (!Number.isSafeInteger(maxResultChars) || maxResultChars < 1) {
    throw new TypeError('maxResultChars must be a positive safe integer')
  }
  return { toolName, subagentProvider, maxTotalAgents, maxResultChars, imageToolName, recordDir }
}

function normalizeBrief(brief: string): string {
  const normalized = brief.trim()
  if (normalized.length === 0) throw new Error('Zhaoxin WeChat workflow brief must be a non-empty string')
  return normalized
}

function normalizeOptionalText(value: string | undefined): string {
  return value?.trim() ?? ''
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
  if (!RUN_ID_PATTERN.test(normalized)) throw new Error('Zhaoxin WeChat workflow runId must contain only letters, numbers, _ or -')
  return normalized
}

function createRunId(): string {
  return `zhaoxin_wechat_${randomUUID().replaceAll('-', '')}`
}

function recordPath(root: string, runId: string): string {
  return join(root, `${normalizeRunId(runId)}.json`)
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function readString(value: Record<string, unknown>, key: string): string {
  const field = value[key]
  if (typeof field !== 'string' || field !== field.trim()) throw new Error(`Zhaoxin workflow field ${key} must be a normalized string`)
  return field
}

function readPlan(value: unknown): PlannerResult {
  if (!isRecord(value)) throw new Error('Zhaoxin WeChat workflow requires a planner result for the first call')
  const imageChecklist = value['imageChecklist']
  if (!Array.isArray(imageChecklist)) throw new Error('planner result imageChecklist must be an array')
  return {
    articleType: readString(value, 'articleType'),
    writerTaskPrompt: readString(value, 'writerTaskPrompt'),
    writingChecklist: readObject(value, 'writingChecklist'),
    sourceUse: readObject(value, 'sourceUse'),
    imageChecklist: imageChecklist.map(readImageChecklistItem),
  }
}

function readObject(value: Record<string, unknown>, key: string): Record<string, unknown> {
  const field = value[key]
  if (!isRecord(field)) throw new Error(`planner result ${key} must be an object`)
  return field
}

function readImageChecklistItem(value: unknown): ImageChecklistItem {
  if (!isRecord(value)) throw new Error('planner result imageChecklist item must be an object')
  return {
    imageId: readString(value, 'imageId'),
    purpose: readString(value, 'purpose'),
    placementHint: readString(value, 'placementHint'),
    visualBrief: readString(value, 'visualBrief'),
    aiGenerationAllowed: readBoolean(value, 'aiGenerationAllowed'),
    realMaterialRequired: readBoolean(value, 'realMaterialRequired'),
    ...(typeof value['requiredText'] === 'string' ? { requiredText: value['requiredText'] } : {}),
  }
}

function readBoolean(value: Record<string, unknown>, key: string): boolean {
  const field = value[key]
  if (typeof field !== 'boolean') throw new Error(`planner result ${key} must be a boolean`)
  return field
}

async function loadOrCreateRecord(args: ZhaoxinWorkflowCallArgs, parent: Agent, config: ResolvedConfig): Promise<{
  record: WorkflowRecord
  path: string
}> {
  const root = recordRoot(parent, config)
  await mkdir(root, { recursive: true })
  if (args.runId !== undefined) {
    const runId = normalizeRunId(args.runId)
    const path = recordPath(root, runId)
    const record = JSON.parse(await readFile(path, 'utf8')) as WorkflowRecord
    return { record, path }
  }
  const plan = readPlan(args.plan)
  if (args.brief === undefined) throw new Error('Zhaoxin WeChat workflow brief is required for the first call')
  const brief = normalizeBrief(args.brief)
  const runId = createRunId()
  const path = recordPath(root, runId)
  const record: WorkflowRecord = {
    runId,
    status: 'text_pending',
    brief,
    materials: normalizeOptionalText(args.materials),
    planner: { completed: true, result: plan },
    text: {
      status: 'pending',
      writerResult: null,
      safetyApproved: false,
      safetyIssues: [],
      revisionCount: 0,
    },
    images: plan.imageChecklist.map(item => ({
      ...item,
      status: 'pending',
      promptResult: null,
      generatedPath: '',
      rejectionReason: '',
      attemptCount: 0,
    })),
    upload: { status: 'pending', draftMediaId: '' },
  }
  await saveRecord(path, record)
  return { record, path }
}

async function saveRecord(path: string, record: WorkflowRecord): Promise<void> {
  await writeFile(path, `${JSON.stringify(record, null, 2)}\n`, 'utf8')
}

function planner(record: WorkflowRecord): PlannerResult {
  if (record.planner.result === null) throw new Error('Zhaoxin workflow record has no planner result')
  return record.planner.result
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
    throw new Error(`Zhaoxin WeChat workflow exceeded maxTotalAgents (${config.maxTotalAgents})`)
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

function writerPrompt(record: WorkflowRecord, args: ZhaoxinWorkflowCallArgs): string {
  return [
    'Use the zhaoxin-wechat-writer skill as the正文写作子智能体.',
    'You only receive workflow-provided inputs. Use only the skill tool to load zhaoxin-wechat-writer and its bundled references. Do not use shell commands or direct filesystem tools. Return only JSON matching the schema.',
    'Do not choose a new article type. Follow the planner result exactly.',
    'Planner result:',
    JSON.stringify(planner(record), null, 2),
    'User brief:',
    record.brief,
    record.materials.length === 0 ? 'User materials: none.' : `User materials:\n${record.materials}`,
    record.text.writerResult === null ? 'No previous draft exists.' : `Previous draft:\n${JSON.stringify(record.text.writerResult, null, 2)}`,
    args.textRevisionRequest === undefined ? 'No human revision request.' : `Human revision request:\n${args.textRevisionRequest}`,
    record.text.safetyIssues.length === 0 ? 'No safety issues from a previous review.' : `Safety issues to fix:\n${JSON.stringify(record.text.safetyIssues, null, 2)}`,
  ].join('\n\n')
}

function safetyPrompt(text: TextWriterResult): string {
  return [
    'You are the Zhaoxin WeChat text safety reviewer.',
    'Only check sexual, violent, or illegal content. Do not review style, marketing quality, title attractiveness, layout, or image aesthetics.',
    'If none of those three categories is present, approve the text.',
    'Do not read or write files. Do not run shell commands. Return only JSON matching the schema.',
    'Draft markdown:',
    text.bodyMarkdown,
  ].join('\n\n')
}

function imagePrompt(record: WorkflowRecord, image: ImageRecord): string {
  return [
    'You are the Zhaoxin Education single-image prompt child agent.',
    'Handle exactly one image requirement. Do not edit article text. Do not invent facts. Do not read or write files. Do not run shell commands.',
    'Return only JSON matching the schema. Put the executable image-tool arguments in toolArgs.',
    'Locked article:',
    record.text.writerResult?.bodyMarkdown ?? '',
    'Image requirement:',
    JSON.stringify(image, null, 2),
    image.rejectionReason.length === 0 ? 'No human rejection for this image.' : `Human rejection reason:\n${image.rejectionReason}`,
  ].join('\n\n')
}

function applyRejectedImages(record: WorkflowRecord, rejectedImages: readonly RejectedImage[] | undefined): void {
  if (rejectedImages === undefined) return
  const byId = new Map(record.images.map(image => [image.imageId, image]))
  for (const rejected of rejectedImages) {
    const image = byId.get(rejected.imageId)
    if (image === undefined) throw new Error(`unknown rejected imageId "${rejected.imageId}"`)
    image.status = 'human_rejected'
    image.rejectionReason = rejected.reason.trim()
  }
}

async function ensureImages(
  ctx: Context,
  parent: Agent,
  config: ResolvedConfig,
  state: ExecutionState,
  record: WorkflowRecord,
  exec: { readonly signal: AbortSignal; readonly token: ToolExecutionToken; readonly callId: CallId },
): Promise<void> {
  if (record.text.status !== 'locked') return
  record.status = 'images_pending'
  for (const image of record.images) {
    if (image.realMaterialRequired || !image.aiGenerationAllowed) {
      image.status = 'requires_material'
      image.rejectionReason = '该图片清单项要求真实素材或不允许 AI 生成。'
      continue
    }
    if (image.status !== 'pending' && image.status !== 'human_rejected') continue
    const promptResult = await runStructuredChild<ImagePromptResult>(
      ctx,
      parent,
      config,
      state,
      `Zhaoxin image prompt: ${image.imageId}`,
      imagePrompt(record, image),
      imagePromptSchema,
      exec.signal,
    )
    if (promptResult.imageId !== image.imageId) {
      throw new Error(`image prompt child returned imageId "${promptResult.imageId}" for "${image.imageId}"`)
    }
    image.promptResult = promptResult
    image.attemptCount += 1
    image.generatedPath = await generateImage(ctx, parent, config, exec, promptResult, record.runId, image.imageId)
    image.status = 'generated'
  }
  record.status = 'images_ready_for_human_review'
}

async function generateImage(
  ctx: Context,
  parent: Agent,
  config: ResolvedConfig,
  exec: { readonly signal: AbortSignal; readonly token: ToolExecutionToken; readonly callId: CallId },
  promptResult: ImagePromptResult,
  runId: string,
  imageId: string,
): Promise<string> {
  const result = await ctx.tools.execute({
    signal: exec.signal,
    callId: makeCallId(`${exec.callId}:image:${runId}:${imageId}`),
    rootCallId: exec.callId,
    parent: exec.token,
    agent: parent,
    name: config.imageToolName,
    arguments: imageToolArgs(promptResult),
  })
  if (result.isError) throw new Error(`image generation failed for ${imageId}: ${renderContent(result.content)}`)
  return extractGeneratedImageLocation((result as ToolExecutionResult & { value?: unknown }).value)
}

function imageToolArgs(promptResult: ImagePromptResult): Record<string, JsonValue> {
  if (isRecord(promptResult.toolArgs)) return promptResult.toolArgs as Record<string, JsonValue>
  return {
    prompt: promptResult.positivePrompt,
    size: sizeFromAspectRatio(promptResult.aspectRatio),
  }
}

function sizeFromAspectRatio(aspectRatio: string): string {
  switch (aspectRatio) {
    case '16:9': return '1280x720'
    case '4:3': return '1024x768'
    case '1:1': return '1280x1280'
    case '3:4': return '768x1024'
    case '9:16': return '720x1280'
    default: return '1280x1280'
  }
}

function renderContent(content: readonly ContentBlock[]): string {
  return content.map(block => block.type === 'text' ? block.text : `[${block.type}]`).join('\n')
}

function extractGeneratedImageLocation(value: unknown): string {
  const found = findStringField(value, new Set(['url', 'image_url', 'imageUrl', 'path', 'localPath', 'file', 'output']))
  if (found !== undefined) return found
  throw new Error('image generation result did not include a URL or path')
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

function finalizeRecord(record: WorkflowRecord, args: ZhaoxinWorkflowCallArgs): ZhaoxinWorkflowResult {
  if (record.text.status !== 'locked') {
    return {
      status: 'needs_text_revision',
      message: '正文安全检查未通过，只会继续文本循环，不会进入图片生成。',
      questions: record.text.safetyIssues.map(issue => `${issue.category}: ${issue.suggestion}`),
      selectedTitle: record.text.writerResult?.selectedTitle ?? '',
      draft: record.text.writerResult?.bodyMarkdown ?? '',
      imagePlan: record.images,
      recordPath: '',
    }
  }
  if (args.confirmImages === true) {
    for (const image of record.images) {
      if (image.status === 'generated') image.status = 'human_approved'
    }
    record.status = 'ready_to_upload'
  }
  if (record.images.some(image => image.status !== 'human_approved')) {
    const materialQuestions = record.images
      .filter(image => image.status === 'requires_material')
      .map(image => `${image.imageId}: 请提供真实素材，不能用 AI 生成。`)
    return {
      status: 'needs_image_review',
      message: '图片阶段已处理；机器默认通过可生成图片，请人工目检图片，否决时只传回被否决的 imageId。',
      questions: materialQuestions.length === 0 ? ['请确认图片是否全部通过人工目检。'] : materialQuestions,
      selectedTitle: record.text.writerResult?.selectedTitle ?? '',
      draft: record.text.writerResult?.bodyMarkdown ?? '',
      imagePlan: record.images,
      recordPath: '',
    }
  }
  if (args.confirmUpload === true) {
    record.upload.status = 'confirmed'
    record.status = 'ready_to_upload'
    return {
      status: 'ready_to_upload',
      message: '正文和图片都已通过；当前有状态 workflow 不再分发发布子智能体，请用发布流程把记录文件中的正文和图片存入草稿箱。',
      questions: [],
      selectedTitle: record.text.writerResult?.selectedTitle ?? '',
      draft: record.text.writerResult?.bodyMarkdown ?? '',
      imagePlan: record.images,
      recordPath: '',
    }
  }
  return {
    status: 'needs_upload_confirmation',
    message: '正文和图片都已通过，请确认是否交给独立发布流程处理草稿箱。',
    questions: ['请明确确认是否把记录文件交给发布流程存入微信公众号草稿箱。'],
    selectedTitle: record.text.writerResult?.selectedTitle ?? '',
    draft: record.text.writerResult?.bodyMarkdown ?? '',
    imagePlan: record.images,
    recordPath: '',
  }
}

function withRecordPath(result: ZhaoxinWorkflowResult, path: string): ZhaoxinWorkflowResult {
  return { ...result, recordPath: path }
}

function renderWorkflowResult(result: ZhaoxinWorkflowResult, maxChars: number): string {
  const text = [
    `Zhaoxin WeChat workflow status: ${result.status}`,
    `Message: ${result.message}`,
    `Record: ${result.recordPath}`,
    result.questions.length === 0 ? 'Questions: none' : `Questions:\n${result.questions.map(item => `- ${item}`).join('\n')}`,
    result.imagePlan.length === 0
      ? 'Images: none'
      : `Images:\n${result.imagePlan.map(item => `- ${item.imageId}: ${item.status}${item.generatedPath.length > 0 ? ` (${item.generatedPath})` : ''}`).join('\n')}`,
    result.draft.length === 0 ? 'Draft: not ready' : `Draft:\n${result.draft}`,
  ].join('\n\n')
  if (text.length <= maxChars) return text
  if (maxChars <= TRUNCATION_NOTICE.length) return TRUNCATION_NOTICE.slice(0, maxChars)
  return `${text.slice(0, maxChars - TRUNCATION_NOTICE.length)}${TRUNCATION_NOTICE}`
}

function renderToolOutput(value: JsonValue, maxChars: number): string {
  if (!isRecord(value)) throw new Error('Zhaoxin workflow output must be an object')
  return renderWorkflowResult(value['result'] as unknown as ZhaoxinWorkflowResult, maxChars)
}

function presentCall(args: ZhaoxinWorkflowCallArgs): ToolCallView {
  return { card: 'generic', title: 'zhaoxin_wechat_workflow', rawInput: args.brief ?? args.runId ?? '' }
}

function presentResult(args: ZhaoxinWorkflowCallArgs, result: { content: ContentBlock[]; isError: boolean }): ToolResultView {
  void args
  void result
  return { card: 'generic' }
}

/** Register the stateful Zhaoxin workflow tool and its marketing-preset usage policy. */
export function apply(ctx: Context, config: Config): void {
  const resolved = resolveConfig(config)
  ctx.systemPrompt.section({
    name: `tool:${resolved.toolName}`,
    order: 117,
    text: `Before starting ${resolved.toolName}, use zhaoxin-wechat-planner to produce the plan argument. Use this tool only for Zhaoxin Education WeChat article workflows that need stateful text generation, text safety review, serial image generation, human image review, and a runId record. Resume with runId instead of starting over. Child agents are limited to text writing, text safety review, and single-image prompt generation; the writer child may use only the skill tool, and the safety and image-prompt children receive no tools.`,
  })
  ctx.tools.register(defineTool({
    name: resolved.toolName,
    description: DESCRIPTION,
    parameters: {
      brief: {
        type: 'string',
        description: 'The user request for the Zhaoxin Education WeChat article workflow. Required when runId is absent.',
      },
      materials: {
        type: 'string',
        description: 'Optional pasted facts, source notes, URLs, image paths, or final draft text supplied by the user.',
      },
      plan: {
        type: 'json',
        description: 'Planner result from zhaoxin-wechat-planner. Required when runId is absent.',
      },
      runId: {
        type: 'string',
        description: 'Existing workflow run id to resume without repeating completed text or image work.',
      },
      action: {
        type: 'string',
        enum: ['start', 'continue', 'revise_text', 'review_images', 'regenerate_images', 'upload'],
        description: 'Business action for this invocation.',
      },
      textRevisionRequest: {
        type: 'string',
        description: 'Human revision instruction for the text loop.',
      },
      rejectedImages: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          properties: {
            imageId: { type: 'string', required: true },
            reason: { type: 'string', required: true },
          },
        },
        description: 'Images rejected by the human review; only these images are regenerated.',
      },
      confirmImages: {
        type: 'boolean',
        description: 'Set true only after the human has visually approved all generated images.',
      },
      confirmUpload: {
        type: 'boolean',
        description: 'Set true only after the human confirms the approved draft should proceed to draft-box upload.',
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
        throw new Error('Zhaoxin WeChat workflow requires a calling agent (exec.agent was undefined)')
      }
      const brief = args.brief === undefined ? undefined : normalizeBrief(args.brief)
      const normalizedArgs: ZhaoxinWorkflowCallArgs = {
        ...args,
        ...(brief !== undefined ? { brief } : {}),
        materials: normalizeOptionalText(args.materials),
      }
      const { record, path } = await loadOrCreateRecord(normalizedArgs, parent, resolved)
      applyRejectedImages(record, normalizedArgs.rejectedImages)
      const state: ExecutionState = { agentsStarted: 0 }

      // The whole body runs under one finally that always persists `record`:
      // ensureTextWithSignal/ensureImages mutate text/image state in place as
      // each child and image-tool call completes, so a later throw (a failed
      // image call, a maxTotalAgents cutoff) must not discard already-paid-for
      // progress. Without this, a retry with the same runId would redo
      // completed images instead of resuming past them.
      try {
        await ensureTextWithSignal(ctx, parent, resolved, state, record, normalizedArgs, exec.signal)
        if (record.text.status === 'locked') {
          await ensureImages(ctx, parent, resolved, state, record, exec)
        }
        const result = withRecordPath(finalizeRecord(record, normalizedArgs), path)
        return {
          runId: record.runId,
          recordPath: path,
          agentsStarted: state.agentsStarted,
          result: result as unknown as JsonValue,
        }
      } finally {
        await saveRecord(path, record)
      }
    },
    presentCall,
    presentResult,
  }))
}

async function ensureTextWithSignal(
  ctx: Context,
  parent: Agent,
  config: ResolvedConfig,
  state: ExecutionState,
  record: WorkflowRecord,
  args: ZhaoxinWorkflowCallArgs,
  signal: AbortSignal,
): Promise<void> {
  const revisionRequested = args.action === 'revise_text' || args.textRevisionRequest !== undefined
  if (record.text.status === 'locked' && !revisionRequested) return
  if (revisionRequested) resetImagesForTextRevision(record)
  const mustWrite = record.text.writerResult === null
    || record.text.status === 'safety_rejected'
    || revisionRequested
  if (mustWrite) {
    const text = await runStructuredChild<TextWriterResult>(
      ctx,
      parent,
      config,
      state,
      'Zhaoxin text writer',
      writerPrompt(record, args),
      writerSchema,
      signal,
      WRITER_TOOL_FILTER,
    )
    record.text.writerResult = text
    record.text.status = 'generated'
    record.text.revisionCount += 1
  }
  if (record.text.writerResult === null) throw new Error('Zhaoxin workflow has no text result to review')
  const safety = await runStructuredChild<SafetyReviewResult>(
    ctx,
    parent,
    config,
    state,
    'Zhaoxin text safety review',
    safetyPrompt(record.text.writerResult),
    safetySchema,
    signal,
  )
  record.text.safetyApproved = safety.approved
  record.text.safetyIssues = [...safety.issues]
  if (safety.approved) {
    record.text.status = 'locked'
    record.status = 'text_locked'
  } else {
    record.text.status = 'safety_rejected'
    record.status = 'text_rejected'
  }
}

function resetImagesForTextRevision(record: WorkflowRecord): void {
  for (const image of record.images) {
    image.status = 'pending'
    image.promptResult = null
    image.generatedPath = ''
    image.rejectionReason = ''
  }
  record.upload.status = 'pending'
  record.upload.draftMediaId = ''
}
