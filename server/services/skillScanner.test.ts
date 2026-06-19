import { mkdtemp, mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { describe, expect, it } from 'vitest'
import { scanSkillDirectories } from './skillScanner'

describe('scanSkillDirectories', () => {
  it('从包含 SKILL.md 的目录读取 skill 元数据和内容', async () => {
    const rootDir = await mkdtemp(join(tmpdir(), 'skills-cp-'))
    const skillDir = join(rootDir, 'pdf-reader')
    await mkdir(skillDir)
    await writeFile(join(skillDir, 'SKILL.md'), `---
name: pdf-reader
description: 当用户分析 PDF 表格时触发。
---

# PDF Reader

读取 PDF 表格和版式。
`)
    await writeFile(join(skillDir, 'reference.md'), '额外说明')
    await writeFile(join(skillDir, 'SKILL.md.bak-history'), '历史备份')

    const skills = await scanSkillDirectories([
      {
        path: rootDir,
        sourceType: 'claude-global',
        label: 'Claude 全局'
      }
    ])

    expect(skills).toHaveLength(1)
    expect(skills[0]).toMatchObject({
      id: 'claude-global:pdf-reader',
      name: 'pdf-reader',
      type: 'model',
      description: '当用户分析 PDF 表格时触发。',
      fileCount: 2,
      enabled: true,
      sourcePath: skillDir,
      sourceType: 'claude-global'
    })
    expect(skills[0].content).toContain('# PDF Reader')
    expect(skills[0].tokenCount).toBeGreaterThan(0)
    expect(skills[0].updatedAt).toMatch(/\d{4}-\d{2}-\d{2}/)
  })

  it('跳过没有 SKILL.md 的目录，扫描根目录缺失时不报错', async () => {
    const rootDir = await mkdtemp(join(tmpdir(), 'skills-cp-'))
    await mkdir(join(rootDir, 'empty-skill'))

    const skills = await scanSkillDirectories([
      {
        path: rootDir,
        sourceType: 'claude-project',
        label: '项目'
      },
      {
        path: join(rootDir, 'missing-root'),
        sourceType: 'codex-global',
        label: '缺失'
      }
    ])

    expect(skills).toEqual([])
  })

  it('清理 frontmatter 字符串外层引号', async () => {
    const rootDir = await mkdtemp(join(tmpdir(), 'skills-cp-'))
    const skillDir = join(rootDir, 'imagegen')
    await mkdir(skillDir)
    await writeFile(join(skillDir, 'SKILL.md'), `---
name: "imagegen"
description: "生成或编辑图片。"
---

# Imagegen
`)

    const skills = await scanSkillDirectories([
      {
        path: rootDir,
        sourceType: 'codex-global',
        label: 'Codex 全局'
      }
    ])

    expect(skills[0]).toMatchObject({
      name: 'imagegen',
      description: '生成或编辑图片。'
    })
  })
})
