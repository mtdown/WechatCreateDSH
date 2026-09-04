import { mkdtemp, readFile, rm } from 'node:fs/promises'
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
import * as toolZhaoxinVideoWorkflow from '../src/index.ts'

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
  const dir = await mkdtemp(join(tmpdir(), 'dsh-zhaoxin-video-'))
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
  const videoCalls: unknown[] = []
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
        properties: { url: { type: 'string', required: true } },
      },
      render: (_args, value) => [{ type: 'text', text: value.url }],
    },
    async execute(args) {
      imageCalls.push(args)
      return { url: `image://${imageCalls.length}` }
    },
  }))
  ctx.tools.register(defineTool({
    name: 'mcp__zhipu_media_marketing__generate_video',
    description: 'Generate a test video.',
    parameters: {
      prompt: { type: 'string' },
      image_url: { type: 'string' },
      duration: { type: 'integer' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: { video_url: { type: 'string', required: true } },
      },
      render: (_args, value) => [{ type: 'text', text: value.video_url }],
    },
    async execute(args) {
      videoCalls.push(args)
      return { video_url: `file:///tmp/clip-${videoCalls.length}.mp4` }
    },
  }))
  const fiber = await ctx.plugin(toolZhaoxinVideoWorkflow, {
    subagentProvider: 'queue',
    imageToolName: 'mcp__zhipu_media_marketing__generate_image',
    videoToolName: 'mcp__zhipu_media_marketing__generate_video',
  })
  return { ctx, provider, imageCalls, videoCalls, parent: parentAgent(cwd), fiber }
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
  ctx.tools.register(defineTool({
    name: 'mcp__zhipu_media_marketing__generate_video',
    description: 'Generate a test video.',
    parameters: { prompt: { type: 'string' }, image_url: { type: 'string' }, duration: { type: 'integer' } },
    output: {
      schema: { type: 'object', additionalProperties: false, properties: { video_url: { type: 'string', required: true } } },
      render: (_args, value) => [{ type: 'text', text: value.video_url }],
    },
    async execute() {
      return { video_url: 'file:///tmp/clip.mp4' }
    },
  }))
  const fiber = await ctx.plugin(toolZhaoxinVideoWorkflow, {
    subagentProvider: 'queue',
    imageToolName: 'mcp__zhipu_media_marketing__generate_image',
    videoToolName: 'mcp__zhipu_media_marketing__generate_video',
  })
  return { ctx, provider, parent: parentAgent(cwd), fiber }
}

function execute(
  ctx: Context,
  args: unknown,
  extra?: { agent?: Agent; signal?: AbortSignal },
): Promise<ToolExecutionResult> {
  return ctx.tools.execute({
    signal: extra?.signal ?? testToolSignal,
    callId: CallId('zhaoxin-video-workflow-call'),
    name: 'zhaoxin_video_workflow',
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

const STORYBOARD_SPLIT = {
  status: 'ready',
  storyboard: [
    {
      sceneId: 'scene-1',
      caption: '开场',
      visualBrief: '明亮教育科技插画，蓝白色系；学生站在校门口',
      videoPrompt: '镜头从校门口缓缓推近',
      duration: 5,
    },
  ],
}

const IMAGE_PROMPT = {
  sceneId: 'scene-1',
  positivePrompt: '明亮教育科技插画，蓝白色系；学生站在校门口',
  negativePrompt: 'violence, sexual content',
  size: '1280x720',
  toolArgs: { prompt: '明亮教育科技插画，蓝白色系；学生站在校门口', size: '1280x720' },
}

const CLIP_PROMPT = {
  sceneId: 'scene-1',
  imageUrl: 'image://1',
  prompt: '镜头从校门口缓缓推近，学生翻开笔记本',
  duration: 5,
  toolArgs: { prompt: '镜头从校门口缓缓推近，学生翻开笔记本', image_url: 'image://1', duration: 5 },
}

describe('dsh-tool-zhaoxin-video-workflow', () => {
  it('splits the source into a style-locked storyboard and stops for human confirmation', async () => {
    const { ctx, provider, parent } = await setup()
    provider.outputs = [STORYBOARD_SPLIT]

    const value = resultValue(await execute(ctx, { copy: '昭信教育开学推文' }, { agent: parent }))

    expect(value.result).toMatchObject({ status: 'needs_storyboard_confirmation' })
    expect(value.agentsStarted).toBe(1)
    expect(provider.requests.map(request => request.label)).toEqual(['Zhaoxin video storyboard split'])
    const splitPrompt = provider.requests[0]?.prompt[0]
    expect(splitPrompt !== undefined && splitPrompt.type === 'text' && splitPrompt.text.includes('Use the zhaoxin-video-storyboard skill')).toBe(true)
    expect(provider.requests[0]?.toolFilter).toEqual({ allow: ['web_fetch'] })
    const record = await readRecord(value.recordPath as string)
    expect(record.storyboard).toEqual([
      expect.objectContaining({ sceneId: 'scene-1', status: 'storyboard_ready' }),
    ])
  })

  it('resumes from the record and generates image, clip, then concatenates to video_ready', async () => {
    const { ctx, provider, imageCalls, videoCalls, parent } = await setup()
    provider.outputs = [STORYBOARD_SPLIT]
    const first = resultValue(await execute(ctx, { copy: '昭信教育开学推文' }, { agent: parent }))

    provider.outputs = [IMAGE_PROMPT, CLIP_PROMPT]
    const second = resultValue(await execute(ctx, {
      runId: first.runId,
      confirmedStoryboard: true,
    }, { agent: parent }))

    expect(second.result).toMatchObject({ status: 'video_ready' })
    expect(second.agentsStarted).toBe(2)
    expect(provider.requests.map(request => request.label)).toEqual([
      'Zhaoxin video storyboard split',
      'Zhaoxin image prompt: scene-1',
      'Zhaoxin clip prompt: scene-1',
    ])
    expect(imageCalls).toEqual([{ prompt: '明亮教育科技插画，蓝白色系；学生站在校门口', size: '1280x720' }])
    expect(videoCalls).toEqual([{ prompt: '镜头从校门口缓缓推近，学生翻开笔记本', image_url: 'image://1', duration: 5 }])
    expect((second.result as Record<string, unknown>).videoPath).toBe('file:///tmp/clip-1.mp4')
    expect((second.result as Record<string, unknown>).recordPath).toBe(second.recordPath)
  })

  it('uses positivePrompt when the image child returns empty toolArgs', async () => {
    const { ctx, provider, imageCalls, parent } = await setup()
    provider.outputs = [STORYBOARD_SPLIT]
    const first = resultValue(await execute(ctx, { copy: '昭信教育开学推文' }, { agent: parent }))

    provider.outputs = [
      {
        sceneId: 'scene-1',
        positivePrompt: '明亮教育科技插画，蓝白色系；学生站在校门口',
        negativePrompt: 'violence, sexual content',
        size: '1280x720',
        toolArgs: {},
      },
      CLIP_PROMPT,
    ]
    const second = resultValue(await execute(ctx, { runId: first.runId, confirmedStoryboard: true }, { agent: parent }))

    expect(second.result).toMatchObject({ status: 'video_ready' })
    expect(imageCalls).toEqual([{ prompt: '明亮教育科技插画，蓝白色系；学生站在校门口', size: '1280x720' }])
  })

  it('rejects an empty image prompt before calling the image tool', async () => {
    const { ctx, provider, imageCalls, parent } = await setup()
    provider.outputs = [STORYBOARD_SPLIT]
    const first = resultValue(await execute(ctx, { copy: '昭信教育开学推文' }, { agent: parent }))

    provider.outputs = [{
      sceneId: 'scene-1',
      positivePrompt: '   ',
      negativePrompt: 'violence, sexual content',
      size: '1280x720',
    }]
    const second = await execute(ctx, { runId: first.runId, confirmedStoryboard: true }, { agent: parent })

    expect(second.isError).toBe(true)
    expect(second.content).toEqual([{
      type: 'text',
      text: 'Error: image prompt child returned an empty prompt for scene-1',
    }])
    expect(imageCalls).toEqual([])
  })

  it('persists completed-scene progress on disk when a later scene fails, so a retry does not redo it', async () => {
    const { ctx, provider, parent } = await setupWithFailingImage(2)
    provider.outputs = [{
      status: 'ready',
      storyboard: [
        { sceneId: 'scene-1', caption: '开场', visualBrief: '风格锁定画面一', videoPrompt: '镜头推近', duration: 5 },
        { sceneId: 'scene-2', caption: '过渡', visualBrief: '风格锁定画面二', videoPrompt: '镜头拉远', duration: 5 },
      ],
    }]
    const first = resultValue(await execute(ctx, { copy: '昭信教育开学推文' }, { agent: parent }))

    provider.outputs = [
      { sceneId: 'scene-1', positivePrompt: 'p1', negativePrompt: 'n1', size: '1280x720' },
      { sceneId: 'scene-1', imageUrl: 'image://1', prompt: 'clip1', duration: 5 },
      { sceneId: 'scene-2', positivePrompt: 'p2', negativePrompt: 'n2', size: '1280x720' },
    ]
    const second = await execute(ctx, { runId: first.runId, confirmedStoryboard: true }, { agent: parent })
    expect(second.isError).toBe(true)

    const record = await readRecord(first.recordPath as string)
    expect(record.storyboard).toMatchObject([
      { sceneId: 'scene-1', status: 'clip_generated', imagePath: 'image://1', clipPath: 'file:///tmp/clip.mp4' },
      { sceneId: 'scene-2', status: 'storyboard_ready', imagePath: '' },
    ])
  })

  it('requires a source or runId and keeps ordinary tool guards', async () => {
    const { ctx, parent, fiber } = await setup()

    expect((await execute(ctx, {}, { agent: parent })).isError).toBe(true)
    expect((await execute(ctx, { copy: '   ' }, { agent: parent })).isError).toBe(true)

    const already = new AbortController()
    already.abort()
    const skipped = await execute(ctx, { copy: '正文' }, { agent: parent, signal: already.signal })
    expect(skipped.error?.info?.code).toBe(TOOL_ABORTED_BEFORE_DISPATCH)

    const section = (await ctx.systemPrompt.assemble()).sections.find(candidate => candidate.name === 'tool:zhaoxin_video_workflow')
    expect(section?.text).toContain('Zhaoxin Education WeChat promotional-video')
    const tool = ctx.tools.get('zhaoxin_video_workflow')!
    expect(tool.presentCall!({ copy: '推文' })).toEqual({
      card: 'generic',
      title: 'zhaoxin_video_workflow',
      rawInput: '推文',
    })
    expect(tool.presentResult!({ copy: '推文' }, { content: [], isError: false })).toEqual({ card: 'generic' })
    await fiber.dispose()
    expect(ctx.tools.get('zhaoxin_video_workflow')).toBeUndefined()

    expect('default' in toolZhaoxinVideoWorkflow).toBe(false)
    expect(toolZhaoxinVideoWorkflow.name).toBe('tool-zhaoxin-video-workflow')
    expect(toolZhaoxinVideoWorkflow.inject).toEqual(['tools', 'subagents', 'systemPrompt'])
    const loader = Object.create(Loader.prototype) as Loader
    expect(loader.unwrapExports(toolZhaoxinVideoWorkflow)).toBe(toolZhaoxinVideoWorkflow)
  })
})
