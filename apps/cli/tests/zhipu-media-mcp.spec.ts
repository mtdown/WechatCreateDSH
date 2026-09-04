import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { once } from 'node:events'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'

const CONFIG_DIR = fileURLToPath(new URL('../config/', import.meta.url))
const SERVER = join(CONFIG_DIR, 'mcp', 'zhipu-media.mjs')

let child: ChildProcessWithoutNullStreams | undefined

afterEach(async () => {
  const running = child
  child = undefined
  if (running === undefined || running.killed) return
  running.kill()
  await Promise.race([
    once(running, 'exit'),
    new Promise(resolve => setTimeout(resolve, 1_000)),
  ])
})

function startServer(): ChildProcessWithoutNullStreams {
  child = spawn(process.execPath, [SERVER], {
    env: { ...process.env, ZHIPUAI_API_KEY: '', ZAI_API_KEY: '' },
    stdio: ['pipe', 'pipe', 'pipe'],
  })
  return child
}

async function request<T>(process: ChildProcessWithoutNullStreams, id: number, method: string, params?: unknown): Promise<T> {
  const pending = new Promise<T>((resolve, reject) => {
    const onData = (chunk: Buffer): void => {
      for (const line of chunk.toString('utf8').split(/\r?\n/)) {
        if (line.trim() === '') continue
        const message = JSON.parse(line) as { id?: number; result?: T; error?: { message?: string } }
        if (message.id !== id) continue
        process.stdout.off('data', onData)
        if (message.error !== undefined) reject(new Error(message.error.message ?? 'MCP request failed'))
        else resolve(message.result as T)
      }
    }
    process.stdout.on('data', onData)
  })
  process.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`)
  return await pending
}

describe('Zhipu media MCP server', () => {
  it('lists the image and video tools exposed to presets', async () => {
    const server = startServer()
    await request(server, 1, 'initialize', {
      protocolVersion: '2024-11-05',
      capabilities: {},
      clientInfo: { name: 'spec', version: '0.0.0' },
    })

    const listed = await request<{ tools: Array<{ name: string }> }>(server, 2, 'tools/list')

    expect(listed.tools.map(tool => tool.name).sort()).toEqual(['generate_image', 'generate_video'])
  })

  it('returns a tool error instead of starting paid generation without credentials', async () => {
    const server = startServer()
    await request(server, 1, 'initialize', {
      protocolVersion: '2024-11-05',
      capabilities: {},
      clientInfo: { name: 'spec', version: '0.0.0' },
    })

    const result = await request<{ content: Array<{ text: string }>; isError?: boolean }>(server, 2, 'tools/call', {
      name: 'generate_image',
      arguments: { prompt: '教育集团公众号封面图' },
    })

    expect(result.isError).toBe(true)
    expect(result.content[0]?.text).toContain('ZHIPUAI_API_KEY')
  })

  it('mounts distinct Zhipu media namespaces in standard and marketing presets', async () => {
    const standard = await readFile(join(CONFIG_DIR, 'agent-presets', 'standard', 'agent.cordis.yml'), 'utf8')
    const marketing = await readFile(join(CONFIG_DIR, 'agent-presets', 'marketing', 'agent.cordis.yml'), 'utf8')

    expect(standard).toContain('serverName: zhipu_media_standard')
    expect(marketing).toContain('serverName: zhipu_media_marketing')
    expect(standard).toContain('zhipu-media.mjs')
    expect(marketing).toContain('zhipu-media.mjs')
  })
})
