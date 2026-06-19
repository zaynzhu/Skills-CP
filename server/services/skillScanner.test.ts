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

  it('使用 YAML 解析多行 description，并保留真实来源状态', async () => {
    const rootDir = await mkdtemp(join(tmpdir(), 'skills-cp-'))
    const skillDir = join(rootDir, 'multiline')
    await mkdir(skillDir)
    await writeFile(join(skillDir, 'SKILL.md'), `---
name: multiline
description: |
  第一行说明
  第二行说明
---

# Multiline
`)

    const skills = await scanSkillDirectories([
      {
        path: rootDir,
        sourceType: 'codex-plugin',
        sourceId: 'codex-plugin:toolbox@test-market',
        label: 'Codex 插件 · toolbox',
        enabled: false,
        editable: false,
        managed: true,
        pluginId: 'toolbox@test-market',
        pluginVersion: '1.2.3',
        scope: 'user'
      }
    ])

    expect(skills[0]).toMatchObject({
      id: 'codex-plugin:toolbox@test-market:multiline',
      description: '第一行说明\n第二行说明\n',
      enabled: false,
      editable: false,
      managed: true,
      sourceLabel: 'Codex 插件 · toolbox',
      pluginId: 'toolbox@test-market',
      pluginVersion: '1.2.3',
      scope: 'user'
    })
  })

  it('为不同来源中的同名 skill 标记重复数量', async () => {
    const firstRoot = await mkdtemp(join(tmpdir(), 'skills-cp-first-'))
    const secondRoot = await mkdtemp(join(tmpdir(), 'skills-cp-second-'))

    await mkdir(join(firstRoot, 'shared'))
    await mkdir(join(secondRoot, 'shared'))
    await writeFile(join(firstRoot, 'shared', 'SKILL.md'), '---\nname: shared\n---\n')
    await writeFile(join(secondRoot, 'shared', 'SKILL.md'), '---\nname: Shared\n---\n')

    const skills = await scanSkillDirectories([
      {
        path: firstRoot,
        sourceType: 'claude-global',
        label: 'Claude 全局'
      },
      {
        path: secondRoot,
        sourceType: 'agents-global',
        label: 'Agents 共享'
      }
    ])

    expect(skills.map((skill) => skill.duplicateCount)).toEqual([2, 2])
  })

  it('轻量扫描跳过 tokenizer 和引用文件分析', async () => {
    const rootDir = await mkdtemp(join(tmpdir(), 'skills-cp-light-scan-'))
    const skillDir = join(rootDir, 'light-skill')
    await mkdir(skillDir)
    await writeFile(join(skillDir, 'SKILL.md'), '---\nname: light-skill\n---\n')

    const skills = await scanSkillDirectories([
      {
        path: rootDir,
        sourceType: 'codex-global',
        label: 'Codex 全局'
      }
    ], { includeTokenCost: false })

    expect(skills[0]).toMatchObject({
      tokenCount: 0,
      tokenCost: undefined
    })
  })
})
