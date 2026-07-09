import { chmod, mkdir, readFile, readdir, stat, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { mkdtemp } from 'node:fs/promises'
import { describe, expect, it } from 'vitest'
import { writeSkillContent } from './skillWriter'
import { canCreateSymlink } from './symlinkSupport'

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

  // POSIX 文件权限位是 Unix 概念，Windows NTFS 无等价 rwx 位（chmod 后 stat 恒为 0o666），
  // 该断言在 Windows 上不可能成立，仅在 POSIX 平台校验。
  it.skipIf(process.platform === 'win32')('原子替换后保留原文件权限且不残留临时文件', async () => {
    const rootDir = await mkdtemp(join(tmpdir(), 'skills-cp-write-'))
    const skillDir = join(rootDir, 'demo-skill')
    const skillFilePath = join(skillDir, 'SKILL.md')
    await mkdir(skillDir)
    await writeFile(skillFilePath, '旧内容')
    await chmod(skillFilePath, 0o640)

    await writeSkillContent({
      skillPath: skillDir,
      content: '新内容',
      allowedRoots: [rootDir]
    })

    expect((await stat(skillFilePath)).mode & 0o777).toBe(0o640)
    expect((await readdir(skillDir)).some((file) => file.includes('.tmp-'))).toBe(false)
  })

  it.skipIf(!canCreateSymlink)('拒绝写入指向允许目录外的 skill 符号链接', async () => {
    const rootDir = await mkdtemp(join(tmpdir(), 'skills-cp-write-'))
    const outsideRoot = await mkdtemp(join(tmpdir(), 'skills-cp-outside-'))
    const outsideSkillDir = join(outsideRoot, 'outside-skill')
    const linkedSkillDir = join(rootDir, 'linked-skill')
    await mkdir(outsideSkillDir)
    await writeFile(join(outsideSkillDir, 'SKILL.md'), '外部内容')
    await symlink(outsideSkillDir, linkedSkillDir)

    await expect(writeSkillContent({
      skillPath: linkedSkillDir,
      content: '不应写入',
      allowedRoots: [rootDir]
    })).rejects.toThrow('不允许写入该 skill 路径')

    expect(await readFile(join(outsideSkillDir, 'SKILL.md'), 'utf8')).toBe('外部内容')
  })
})
