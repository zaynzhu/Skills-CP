import { mkdir, mkdtemp, symlink, utimes, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { listSkillBackups } from './skillBackups'
import { canCreateSymlink } from './symlinkSupport'

describe('listSkillBackups', () => {
  it('按修改时间倒序返回 SKILL.md 备份', async () => {
    const rootDir = await mkdtemp(join(tmpdir(), 'skills-cp-backups-'))
    const skillDir = join(rootDir, 'demo-skill')
    const olderBackupPath = join(skillDir, 'SKILL.md.bak-older')
    const newerBackupPath = join(skillDir, 'SKILL.md.bak-newer')
    await mkdir(skillDir)
    await writeFile(join(skillDir, 'SKILL.md'), '当前内容')
    await writeFile(olderBackupPath, '旧版本')
    await writeFile(newerBackupPath, '较新的版本')
    await writeFile(join(skillDir, 'reference.md'), '普通引用文件')
    await utimes(olderBackupPath, new Date('2026-06-18T10:00:00Z'), new Date('2026-06-18T10:00:00Z'))
    await utimes(newerBackupPath, new Date('2026-06-19T10:00:00Z'), new Date('2026-06-19T10:00:00Z'))

    const backups = await listSkillBackups({
      skillPath: skillDir,
      allowedRoots: [rootDir]
    })

    expect(backups).toHaveLength(2)
    expect(backups.map((backup) => backup.fileName)).toEqual([
      'SKILL.md.bak-newer',
      'SKILL.md.bak-older'
    ])
    expect(backups[0]).toMatchObject({
      size: Buffer.byteLength('较新的版本')
    })
    expect(backups[0].createdAt).toMatch(/\d{4}-\d{2}-\d{2}/)
  })

  it('拒绝读取允许目录之外的备份', async () => {
    const rootDir = await mkdtemp(join(tmpdir(), 'skills-cp-backups-'))
    const outsideDir = await mkdtemp(join(tmpdir(), 'skills-cp-outside-'))
    await writeFile(join(outsideDir, 'SKILL.md'), '外部内容')

    await expect(listSkillBackups({
      skillPath: outsideDir,
      allowedRoots: [rootDir]
    })).rejects.toThrow('不允许读取该 skill 路径')
  })

  it.skipIf(!canCreateSymlink)('拒绝读取指向允许目录外的 skill 符号链接', async () => {
    const rootDir = await mkdtemp(join(tmpdir(), 'skills-cp-backups-'))
    const outsideDir = await mkdtemp(join(tmpdir(), 'skills-cp-outside-'))
    const linkedSkillDir = join(rootDir, 'linked-skill')
    await writeFile(join(outsideDir, 'SKILL.md'), '外部内容')
    await writeFile(join(outsideDir, 'SKILL.md.bak-history'), '外部备份')
    await symlink(outsideDir, linkedSkillDir)

    await expect(listSkillBackups({
      skillPath: linkedSkillDir,
      allowedRoots: [rootDir]
    })).rejects.toThrow('不允许读取该 skill 路径')
  })
})
