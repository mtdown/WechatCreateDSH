import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const CONFIG_DIR = fileURLToPath(new URL('../config/', import.meta.url))
const WRITER_ROOT = join(CONFIG_DIR, 'agent-presets', 'marketing', 'skills', 'zhaoxin-wechat-writer')
const CLEANED_TYPES = [
  'monthly-brief',
  'event-report',
  'honor-profile',
  'recruitment',
  'policy-resource',
  'festival-poster',
] as const
const REQUIRED_LAYOUT_TOPICS = [
  '标题层级',
  '速览卡片样式',
  '每则动态的段落结构',
  '点击此处，查看详情',
  '图注格式',
  '署名栏格式',
] as const

async function readWriterFile(path: string): Promise<string> {
  return await readFile(join(WRITER_ROOT, path), 'utf8')
}

describe('zhaoxin-wechat-writer skill references', () => {
  it('requires cleaned monthly-brief examples before writing body copy', async () => {
    const skill = await readWriterFile('SKILL.md')
    const articleTypes = await readWriterFile('references/article-types.md')

    expect(skill).toContain('references/cleaned-examples/monthly-brief/style.md')
    expect(skill).toContain('references/cleaned-examples/monthly-brief/2025-06.md')
    expect(skill).toContain('references/cleaned-examples/event-report/style.md')
    expect(skill).toContain('references/cleaned-examples/honor-profile/style.md')
    expect(skill).toContain('references/cleaned-examples/recruitment/style.md')
    expect(skill).toContain('references/cleaned-examples/policy-resource/style.md')
    expect(skill).toContain('references/cleaned-examples/festival-poster/style.md')
    expect(skill).toContain('正文写作范式')
    expect(skill).toContain('配图图注格式')
    for (const type of CLEANED_TYPES) {
      expect(articleTypes).toContain(`Cleaned examples: \`references/cleaned-examples/${type}/\``)
    }
  })

  it('keeps every cleaned article-type reference readable and free of editor metadata', async () => {
    const paths = [
      ...CLEANED_TYPES.map(type => `references/cleaned-examples/${type}/style.md`),
      'references/cleaned-examples/monthly-brief/2025-06.md',
    ]

    for (const path of paths) {
      const cleaned = await readWriterFile(path)
      expect(cleaned).toContain('## 正文写作范式')
      expect(cleaned).toContain('## 语气细节')
      expect(cleaned).toContain('## 配图与图注格式')
      for (const topic of REQUIRED_LAYOUT_TOPICS) {
        expect(cleaned).toContain(topic)
      }
      expect(cleaned).not.toMatch(/data-pm-slice|style=|box-sizing|mmbiz\.qpic|<section|<span|<p[ >]/)
    }
  })
})
