import { mkdtemp, mkdir, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { analyzeSkillTokenCost, countTextTokens } from './skillTokens'

describe('skill token cost', () => {
  it('使用 o200k tokenizer 分解索引、SKILL.md 和直接引用成本', async () => {
    const skillsRoot = await mkdtemp(join(tmpdir(), 'skills-cp-tokens-'))
    const skillPath = join(skillsRoot, 'example-skill')
    const referencesPath = join(skillPath, 'references')
    const scriptsPath = join(skillPath, 'scripts')
    const content = `---
name: example-skill
description: 用于验证真实 token 成本。
---

# Example

读取 [详细指南](references/guide.md)。
补充内容见 \`references/inline.txt\`。
运行 \`scripts/run.py --check\`。
共享说明见 [shared](../shared.md)。
自身链接 [SKILL.md](SKILL.md) 不应重复计数。
不要读取 \`scripts/mmy_credentials.json\`。
忽略 [外部文档](https://example.com/docs.md)。
禁止读取 [越界文件](../../outside.md)。
`

    await mkdir(referencesPath, { recursive: true })
    await mkdir(scriptsPath, { recursive: true })
    await writeFile(join(skillPath, 'SKILL.md'), content)
    await writeFile(join(referencesPath, 'guide.md'), '详细指南内容。')
    await writeFile(join(referencesPath, 'inline.txt'), '内联引用内容。')
    await writeFile(join(scriptsPath, 'run.py'), 'print("hello")')
    await writeFile(join(scriptsPath, 'mmy_credentials.json'), '{"token":"secret"}')
    await writeFile(join(skillPath, 'unreferenced.md'), '未引用内容不应计数。')
    await writeFile(join(skillsRoot, 'shared.md'), '共享说明内容。')
    await writeFile(join(skillsRoot, '..', 'outside.md'), '目录外内容不应计数。')

    const cost = await analyzeSkillTokenCost({
      skillPath,
      name: 'example-skill',
      description: '用于验证真实 token 成本。',
      content,
      sourceType: 'codex-global'
    })

    expect(countTextTokens('hello world')).toBe(2)
    expect(countTextTokens('你好世界')).toBe(2)
    expect(cost).toMatchObject({
      tokenizer: 'o200k_base',
      tokenizerMode: 'native',
      referencedFileCount: 4,
      skippedReferenceCount: 2
    })
    expect(cost.referenceFiles.map((file) => file.relativePath)).toEqual([
      '../shared.md',
      'references/guide.md',
      'references/inline.txt',
      'scripts/run.py'
    ])
    expect(cost.indexTokenCount).toBeGreaterThan(0)
    expect(cost.skillTokenCount).toBe(countTextTokens(content))
    expect(cost.referenceTokenCount).toBe(
      cost.referenceFiles.reduce((total, file) => total + file.tokenCount, 0)
    )
    expect(cost.potentialTokenCount).toBe(cost.skillTokenCount + cost.referenceTokenCount)
  })

  it('Claude 使用相同 tokenizer 作为统一代理口径', async () => {
    const skillPath = await mkdtemp(join(tmpdir(), 'skills-cp-claude-tokens-'))
    const content = '---\nname: claude-skill\ndescription: Claude skill\n---\n'

    const cost = await analyzeSkillTokenCost({
      skillPath,
      name: 'claude-skill',
      description: 'Claude skill',
      content,
      sourceType: 'claude-global'
    })

    expect(cost.tokenizerMode).toBe('proxy')
  })
})
