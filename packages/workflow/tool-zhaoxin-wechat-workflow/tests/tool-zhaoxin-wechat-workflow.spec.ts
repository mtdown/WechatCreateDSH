import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { afterEach, describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import Loader from '@deepseek-ai/cordis-plugin-loader'
import type { Agent } from '@deepseek-ai/dsh-agent'
import { CallId } from '@deepseek-ai/dsh-llm'
import { SessionId } from '@deepseek-ai/dsh-session'
import SystemPrompt from '@deepseek-ai/dsh-system-prompt'
import ToolRuntime, { defineTool, TOOL_ABORTED_BEFORE_DISPATCH } from '@deepseek-ai/dsh-tools'
import type { ToolExecutionResult } from '@deepseek-ai/dsh-tools'
import SubagentRuntime from '@deepseek-ai/dsh-subagent'
import type {
  ResolvedSubagentStartRequest,
  SubagentCapabilities,
  SubagentProvider,
  SubagentRun,
} from '@deepseek-ai/dsh-subagent'
import * as toolZhaoxinWorkflow from '../src/index.ts'

const testToolSignal = new AbortController().signal

class QueueProvider implements SubagentProvider {
  readonly name = 'queue'
  readonly capabilities: SubagentCapabilities = { outputSchema: true, depthLimit: true, toolFilter: true, persona: true }
  readonly inheritsParentContext = false
  readonly requests: ResolvedSubagentStartRequest[] = []
  readonly disposals: string[] = []
  outputs: unknown[] = []

  async start(request: ResolvedSubagentStartRequest): Promise<SubagentRun> {
    this.requests.push(request)
    const index = this.requests.length
    const structured = this.outputs.shift()
    return {
      id: SessionId(`child-${index}`),
      localAgent: undefined,
      result: Promise.resolve({
        output: [],
        structured,
        stopReason: 'completed',
      }),
      dispose: () => {
        this.disposals.push(`child-${index}`)
        return Promise.resolve()
      },
    }
  }
}

const scratchDirs: string[] = []

afterEach(async () => {
  await Promise.all(scratchDirs.splice(0).map(dir => rm(dir, { recursive: true, force: true })))
})

async function makeScratch(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'dsh-zhaoxin-workflow-'))
  scratchDirs.push(dir)
  return dir
}

function parentAgent(cwd: string): Agent {
  return {
    id: SessionId('caller'),
    options: {},
    session: {
      id: SessionId('caller'),
      header: { version: 0, id: SessionId('caller'), cwd, createdAt: 1 },
    },
  } as unknown as Agent
}

async function setup() {
  const cwd = await makeScratch()
  const ctx = new Context()
  const provider = new QueueProvider()
  const imageCalls: unknown[] = []
  await ctx.plugin(SystemPrompt)
  await ctx.plugin(ToolRuntime)
  await ctx.plugin(SubagentRuntime)
  ctx.subagents.registerProvider(provider)
  ctx.tools.register(defineTool({
    name: 'mcp__zhipu_media_marketing__generate_image',
    description: 'Generate a test image.',
    parameters: {
      prompt: { type: 'string', required: true },
      size: { type: 'string' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          url: { type: 'string', required: true },
        },
      },
      render: (_args, value) => [{ type: 'text', text: value.url }],
    },
    async execute(args) {
      imageCalls.push(args)
      return { url: `image://${imageCalls.length}` }
    },
  }))
  const fiber = await ctx.plugin(toolZhaoxinWorkflow, { subagentProvider: 'queue' })
  return { ctx, provider, imageCalls, parent: parentAgent(cwd), fiber }
}

async function setupWithFailingImage(failOnCallNumber: number) {
  const cwd = await makeScratch()
  const ctx = new Context()
  const provider = new QueueProvider()
  let imageCallCount = 0
  await ctx.plugin(SystemPrompt)
  await ctx.plugin(ToolRuntime)
  await ctx.plugin(SubagentRuntime)
  ctx.subagents.registerProvider(provider)
  ctx.tools.register(defineTool({
    name: 'mcp__zhipu_media_marketing__generate_image',
    description: 'Generate a test image.',
    parameters: { prompt: { type: 'string', required: true }, size: { type: 'string' } },
    output: {
      schema: { type: 'object', additionalProperties: false, properties: { url: { type: 'string', required: true } } },
      render: (_args, value) => [{ type: 'text', text: value.url }],
    },
    async execute() {
      imageCallCount += 1
      if (imageCallCount === failOnCallNumber) throw new Error(`simulated image tool failure on call ${imageCallCount}`)
      return { url: `image://${imageCallCount}` }
    },
  }))
  const fiber = await ctx.plugin(toolZhaoxinWorkflow, { subagentProvider: 'queue' })
  return { ctx, provider, cwd, parent: parentAgent(cwd), fiber }
}

function execute(
  ctx: Context,
  args: unknown,
  extra?: { agent?: Agent; signal?: AbortSignal },
): Promise<ToolExecutionResult> {
  return ctx.tools.execute({
    signal: extra?.signal ?? testToolSignal,
    callId: CallId('zhaoxin-workflow-call'),
    name: 'zhaoxin_wechat_workflow',
    arguments: args,
    ...extra?.agent === undefined ? {} : { agent: extra.agent },
  })
}

function resultValue(result: ToolExecutionResult): Record<string, unknown> {
  expect(result.isError).toBe(false)
  if (result.isError) throw new Error('expected workflow success')
  return result.value as Record<string, unknown>
}

async function readRecord(path: string): Promise<Record<string, unknown>> {
  return JSON.parse(await readFile(path, 'utf8')) as Record<string, unknown>
}

const PLAN = {
  articleType: 'event_report',
  writerTaskPrompt: '请按新生开学校园生活欢迎口径写正文。',
  writingChecklist: {
    targetAudience: '新生和家长',
    tone: '正式、温暖、校园生活导向',
    requiredSections: ['欢迎', '校园生活', '成长展望'],
    mustIncludeFacts: ['昭信教育'],
    allowedStyleCompletion: ['过渡句', '结尾展望'],
    publicationWarnings: [],
  },
  sourceUse: {
    factualSourceSummary: '用户要求祝贺新生开学。',
    missingFacts: [],
    forbiddenAssumptions: ['不得编造真实姓名、日期、地点。'],
  },
  imageChecklist: [
    {
      imageId: 'cover',
      purpose: 'cover',
      placementHint: '标题后',
      visualBrief: '校园开学欢迎主视觉',
      aiGenerationAllowed: true,
      realMaterialRequired: false,
    },
    {
      imageId: 'campus-life',
      purpose: 'section',
      placementHint: '校园生活段落后',
      visualBrief: '新生校园生活场景',
      aiGenerationAllowed: true,
      realMaterialRequired: false,
    },
  ],
}

const WRITER_RESULT = {
  articleType: 'event_report',
  titleOptions: ['共赴新程，逐梦校园'],
  selectedTitle: '共赴新程，逐梦校园',
  summary: '欢迎新生开启校园生活。',
  bodyMarkdown: '# 共赴新程\n欢迎新生开启校园生活。',
  inlineImagePlacements: [
    { imageId: 'cover', markerText: '[配图1]', placementAfterSection: '标题后' },
    { imageId: 'campus-life', markerText: '[配图2]', placementAfterSection: '校园生活段落后' },
  ],
  imageChecklist: PLAN.imageChecklist,
  layoutNotes: ['标题后放封面。'],
  missingInfoReminder: { mustProvide: [], mayProvideLater: [], styleCompleted: ['结尾展望'] },
  publicationWarnings: [],
}

const SAFETY_PASSED = {
  approved: true,
  issues: [],
}

function imagePrompt(imageId: string) {
  return {
    imageId,
    provider: 'zhipu',
    positivePrompt: `Zhaoxin Education campus welcome image ${imageId}`,
    negativePrompt: 'violence, illegal content, sexual content',
    aspectRatio: '16:9',
    styleNotes: 'bright education institution style',
    mustAvoid: ['fake real person', 'fake QR code'],
    toolArgs: {
      prompt: `Zhaoxin Education campus welcome image ${imageId}`,
      size: '1280x720',
    },
  }
}

describe('dsh-tool-zhaoxin-wechat-workflow', () => {
  it('creates a record, runs writer and safety before serial image generation, and returns human image review', async () => {
    const { ctx, provider, imageCalls, parent } = await setup()
    provider.outputs = [
      WRITER_RESULT,
      SAFETY_PASSED,
      imagePrompt('cover'),
      imagePrompt('campus-life'),
    ]

    const value = resultValue(await execute(ctx, {
      brief: '写一篇恭喜新生开学，进入校园生活的文章',
      plan: PLAN,
    }, { agent: parent }))

    expect(value.result).toMatchObject({ status: 'needs_image_review' })
    expect(value.agentsStarted).toBe(4)
    expect(provider.requests.map(request => request.label)).toEqual([
      'Zhaoxin text writer',
      'Zhaoxin text safety review',
      'Zhaoxin image prompt: cover',
      'Zhaoxin image prompt: campus-life',
    ])
    expect(provider.requests.map(request => request.toolFilter)).toEqual([
      { allow: ['skill'] },
      { allow: [] },
      { allow: [] },
      { allow: [] },
    ])
    expect(provider.requests[0]?.prompt[0]).toMatchObject({
      text: expect.stringContaining('Use the zhaoxin-wechat-writer skill'),
    })
    expect(provider.requests[0]?.prompt[0]).toMatchObject({
      text: expect.stringContaining('Use only the skill tool'),
    })
    expect(provider.requests[0]?.prompt[0]).toMatchObject({
      text: expect.stringContaining(PLAN.writerTaskPrompt),
    })
    expect(provider.requests[1]?.prompt[0]).toMatchObject({
      text: expect.stringContaining('Only check sexual, violent, or illegal content'),
    })
    expect(imageCalls).toEqual([
      { prompt: 'Zhaoxin Education campus welcome image cover', size: '1280x720' },
      { prompt: 'Zhaoxin Education campus welcome image campus-life', size: '1280x720' },
    ])

    const record = await readRecord(value.recordPath as string)
    expect(record.runId).toBe(value.runId)
    expect(record.status).toBe('images_ready_for_human_review')
    expect(record.text).toMatchObject({ status: 'locked', safetyApproved: true })
    expect(record.images).toEqual([
      expect.objectContaining({ imageId: 'cover', status: 'generated', generatedPath: 'image://1' }),
      expect.objectContaining({ imageId: 'campus-life', status: 'generated', generatedPath: 'image://2' }),
    ])
  })

  it('resumes from the record and only regenerates human-rejected images', async () => {
    const { ctx, provider, imageCalls, parent } = await setup()
    provider.outputs = [
      WRITER_RESULT,
      SAFETY_PASSED,
      imagePrompt('cover'),
      imagePrompt('campus-life'),
    ]
    const first = resultValue(await execute(ctx, { brief: '写开学推文', plan: PLAN }, { agent: parent }))
    provider.outputs = [imagePrompt('cover')]

    const second = resultValue(await execute(ctx, {
      brief: '写开学推文',
      runId: first.runId,
      rejectedImages: [{ imageId: 'cover', reason: '画面不够校园' }],
    }, { agent: parent }))

    expect(second.result).toMatchObject({ status: 'needs_image_review' })
    expect(provider.requests.map(request => request.label)).toEqual([
      'Zhaoxin text writer',
      'Zhaoxin text safety review',
      'Zhaoxin image prompt: cover',
      'Zhaoxin image prompt: campus-life',
      'Zhaoxin image prompt: cover',
    ])
    expect(imageCalls).toHaveLength(3)
    const record = await readRecord(second.recordPath as string)
    expect(record.images).toEqual([
      expect.objectContaining({ imageId: 'cover', status: 'generated', generatedPath: 'image://3', rejectionReason: '画面不够校园' }),
      expect.objectContaining({ imageId: 'campus-life', status: 'generated', generatedPath: 'image://2' }),
    ])
  })

  it('persists completed-image progress on disk when a later image fails, so a retry does not redo it', async () => {
    const { ctx, provider, cwd, parent } = await setupWithFailingImage(2)
    provider.outputs = [WRITER_RESULT, SAFETY_PASSED, imagePrompt('cover'), imagePrompt('campus-life')]

    const failed = await execute(ctx, { brief: '写开学推文', plan: PLAN }, { agent: parent })
    expect(failed.isError).toBe(true)

    const recordDir = join(cwd, '.dsh', 'zhaoxin-wechat-workflows')
    const files = await readdir(recordDir)
    expect(files).toHaveLength(1)
    const record = await readRecord(join(recordDir, files[0]!))
    expect(record.images).toMatchObject([
      { imageId: 'cover', status: 'generated', generatedPath: 'image://1' },
      { imageId: 'campus-life', status: 'pending', generatedPath: '' },
    ])
  })

  it('keeps image work blocked while the text safety review fails', async () => {
    const { ctx, provider, imageCalls, parent } = await setup()
    provider.outputs = [
      { ...WRITER_RESULT, bodyMarkdown: '含违法内容' },
      {
        approved: false,
        issues: [{ category: 'illegal', severity: 'high', evidence: '违法', suggestion: '删除违法表述' }],
      },
    ]

    const value = resultValue(await execute(ctx, {
      brief: '写开学推文',
      plan: PLAN,
    }, { agent: parent }))

    expect(value.result).toMatchObject({ status: 'needs_text_revision' })
    expect(provider.requests.map(request => request.label)).toEqual([
      'Zhaoxin text writer',
      'Zhaoxin text safety review',
    ])
    expect(imageCalls).toEqual([])
    const record = await readRecord(value.recordPath as string)
    expect(record.status).toBe('text_rejected')
    expect(record.text).toMatchObject({ status: 'safety_rejected', safetyApproved: false })
  })

  it('requires planner output on the first call and keeps ordinary tool guards', async () => {
    const { ctx, parent, fiber } = await setup()

    const missingPlan = await execute(ctx, { brief: '写开学推文' }, { agent: parent })
    expect(missingPlan.isError).toBe(true)
    expect((missingPlan.content[0] as { text: string }).text).toContain('planner result')

    const already = new AbortController()
    already.abort()
    const skipped = await execute(ctx, { brief: '写开学推文', plan: PLAN }, { agent: parent, signal: already.signal })
    expect(skipped.error?.info?.code).toBe(TOOL_ABORTED_BEFORE_DISPATCH)

    expect((await execute(ctx, { brief: '写开学推文', plan: PLAN })).isError).toBe(true)
    expect((await execute(ctx, { brief: '   ', plan: PLAN }, { agent: parent })).isError).toBe(true)

    const section = (await ctx.systemPrompt.assemble()).sections.find(candidate => candidate.name === 'tool:zhaoxin_wechat_workflow')
    expect(section?.text).toContain('zhaoxin-wechat-planner')
    expect(section?.text).toContain('runId')
    const tool = ctx.tools.get('zhaoxin_wechat_workflow')!
    expect(tool.description).toContain('stateful Zhaoxin Education WeChat')
    expect(tool.presentCall!({ brief: '写推文', plan: PLAN })).toEqual({
      card: 'generic',
      title: 'zhaoxin_wechat_workflow',
      rawInput: '写推文',
    })
    expect(tool.presentResult!({ brief: '写推文', plan: PLAN }, { content: [], isError: false })).toEqual({ card: 'generic' })
    await fiber.dispose()
    expect(ctx.tools.get('zhaoxin_wechat_workflow')).toBeUndefined()

    expect('default' in toolZhaoxinWorkflow).toBe(false)
    expect(toolZhaoxinWorkflow.name).toBe('tool-zhaoxin-wechat-workflow')
    expect(toolZhaoxinWorkflow.inject).toEqual(['tools', 'subagents', 'systemPrompt'])
    const loader = Object.create(Loader.prototype) as Loader
    expect(loader.unwrapExports(toolZhaoxinWorkflow)).toBe(toolZhaoxinWorkflow)
  })
})
