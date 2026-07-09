import { mkdir, mkdtemp, readFile, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { restoreSkillBackup } from './skillBackupRestore'
import { canCreateSymlink } from './symlinkSupport'

async function createSkillFixture() {
  const rootDir = await mkdtemp(join(tmpdir(), 'skills-cp-restore-'))
  const skillDir = join(rootDir, 'demo-skill')
  const skillFilePath = join(skillDir, 'SKILL.md')
  const backupFileName = 'SKILL.md.bak-history'
  await mkdir(skillDir)
  await writeFile(skillFilePath, '当前内容')
  await writeFile(join(skillDir, backupFileName), '历史内容')

  return {
    rootDir,
    skillDir,
    skillFilePath,
    backupFileName
  }
}

describe('restoreSkillBackup', () => {
  it('恢复指定备份并保留覆盖前内容', async () => {
    const fixture = await createSkillFixture()

    const result = await restoreSkillBackup({
      skillPath: fixture.skillDir,
      backupFileName: fixture.backupFileName,
      allowedRoots: [fixture.rootDir]
    })

    expect(await readFile(fixture.skillFilePath, 'utf8')).toBe('历史内容')
    expect(await readFile(result.backupPath, 'utf8')).toBe('当前内容')
    expect(result.restoredFrom).toBe(fixture.backupFileName)
  })

  it.each([
    '../SKILL.md.bak-history',
    'SKILL.md',
    'notes.bak-history',
    'SKILL.md.bak-\0outside'
  ])('拒绝非法备份文件名 %s', async (backupFileName) => {
    const fixture = await createSkillFixture()

    await expect(restoreSkillBackup({
      skillPath: fixture.skillDir,
      backupFileName,
      allowedRoots: [fixture.rootDir]
    })).rejects.toMatchObject({
      statusCode: 400
    })
  })

  it('非法文件名不依赖 skill 路径存在', async () => {
    const rootDir = await mkdtemp(join(tmpdir(), 'skills-cp-restore-'))

    await expect(restoreSkillBackup({
      skillPath: join(rootDir, 'missing-skill'),
      backupFileName: '../SKILL.md.bak-history',
      allowedRoots: [rootDir]
    })).rejects.toMatchObject({
      statusCode: 400
    })
  })

  it('不存在的 skill 返回 404', async () => {
    const rootDir = await mkdtemp(join(tmpdir(), 'skills-cp-restore-'))

    await expect(restoreSkillBackup({
      skillPath: join(rootDir, 'missing-skill'),
      backupFileName: 'SKILL.md.bak-history',
      allowedRoots: [rootDir]
    })).rejects.toMatchObject({
      statusCode: 404
    })
  })

  it('不存在的备份返回 404', async () => {
    const fixture = await createSkillFixture()

    await expect(restoreSkillBackup({
      skillPath: fixture.skillDir,
      backupFileName: 'SKILL.md.bak-missing',
      allowedRoots: [fixture.rootDir]
    })).rejects.toMatchObject({
      statusCode: 404
    })
  })

  it.skipIf(!canCreateSymlink)('拒绝把符号链接当作备份文件恢复', async () => {
    const fixture = await createSkillFixture()
    const outsideFile = join(fixture.rootDir, 'outside.md')
    const linkedBackupFileName = 'SKILL.md.bak-linked'
    await writeFile(outsideFile, '目录外内容')
    await symlink(outsideFile, join(fixture.skillDir, linkedBackupFileName))

    await expect(restoreSkillBackup({
      skillPath: fixture.skillDir,
      backupFileName: linkedBackupFileName,
      allowedRoots: [fixture.rootDir]
    })).rejects.toMatchObject({
      statusCode: 404
    })

    expect(await readFile(fixture.skillFilePath, 'utf8')).toBe('当前内容')
  })

  it('拒绝恢复允许目录之外的 skill', async () => {
    const fixture = await createSkillFixture()
    const allowedRoot = await mkdtemp(join(tmpdir(), 'skills-cp-allowed-'))

    await expect(restoreSkillBackup({
      skillPath: fixture.skillDir,
      backupFileName: fixture.backupFileName,
      allowedRoots: [allowedRoot]
    })).rejects.toMatchObject({
      statusCode: 403
    })
  })
})
