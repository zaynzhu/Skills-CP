import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { mkdtemp } from 'node:fs/promises'
import { describe, expect, it } from 'vitest'
import { writeSkillContent } from './skillWriter'

describe('writeSkillContent', () => {
  it('写入 SKILL.md 前创建备份', async () => {
    const rootDir = await mkdtemp(join(tmpdir(), 'skills-cp-write-'))
    const skillDir = join(rootDir, 'demo-skill')
    const skillFilePath = join(skillDir, 'SKILL.md')
    await mkdir(skillDir)
    await writeFile(skillFilePath, '旧内容')

    const result = await writeSkillContent({
      skillPath: skillDir,
      content: '新内容',
      allowedRoots: [rootDir]
    })

    expect(await readFile(skillFilePath, 'utf8')).toBe('新内容')
    expect(await readFile(result.backupPath, 'utf8')).toBe('旧内容')
    expect(result.skillFilePath).toBe(skillFilePath)

    const files = await readdir(skillDir)
    expect(files.some((file) => file.startsWith('SKILL.md.bak-'))).toBe(true)
  })

  it('拒绝写入允许目录之外的路径', async () => {
    const rootDir = await mkdtemp(join(tmpdir(), 'skills-cp-write-'))
    const outsideDir = await mkdtemp(join(tmpdir(), 'skills-cp-outside-'))
    await writeFile(join(outsideDir, 'SKILL.md'), '外部内容')

    await expect(writeSkillContent({
      skillPath: outsideDir,
      content: '不应写入',
      allowedRoots: [resolve(rootDir)]
    })).rejects.toThrow('不允许写入该 skill 路径')
  })
})
