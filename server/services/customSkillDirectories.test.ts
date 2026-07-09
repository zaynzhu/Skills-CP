import { mkdir, mkdtemp, readFile, realpath, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  addCustomSkillDirectory,
  listCustomSkillDirectories,
  removeCustomSkillDirectory
} from './customSkillDirectories'
import { canCreateSymlink } from './symlinkSupport'

describe('customSkillDirectories', () => {
  it('添加目录后原子写入配置并返回可用目录', async () => {
    const homeDir = await mkdtemp(join(tmpdir(), 'skills-cp-home-'))
    const directoryPath = join(homeDir, 'my-skills')
    await mkdir(directoryPath)

    const result = await addCustomSkillDirectory({
      directoryPath,
      homeDir
    })
    const normalizedDirectoryPath = await realpath(directoryPath)
    const directories = await listCustomSkillDirectories(homeDir)
    const config = JSON.parse(await readFile(
      join(homeDir, '.skills-cp', 'config.json'),
      'utf8'
    )) as { customSkillDirectories: string[] }

    expect(result).toMatchObject({
      changed: true,
      directory: {
        path: normalizedDirectoryPath,
        label: 'my-skills',
        available: true
      }
    })
    expect(directories).toEqual([result.directory])
    expect(config.customSkillDirectories).toEqual([normalizedDirectoryPath])
  })

  it.each([
    ['relative/path', 400],
    ['/missing/skills-cp-directory', 404]
  ])('拒绝无效路径 %s', async (directoryPath, statusCode) => {
    const homeDir = await mkdtemp(join(tmpdir(), 'skills-cp-home-'))

    await expect(addCustomSkillDirectory({
      directoryPath,
      homeDir
    })).rejects.toMatchObject({ statusCode })
  })

  it('拒绝把文件作为扫描目录', async () => {
    const homeDir = await mkdtemp(join(tmpdir(), 'skills-cp-home-'))
    const filePath = join(homeDir, 'SKILL.md')
    await writeFile(filePath, '文件')

    await expect(addCustomSkillDirectory({
      directoryPath: filePath,
      homeDir
    })).rejects.toMatchObject({ statusCode: 400 })
  })

  it('拒绝重复目录和保留目录', async () => {
    const homeDir = await mkdtemp(join(tmpdir(), 'skills-cp-home-'))
    const directoryPath = join(homeDir, 'my-skills')
    const reservedPath = join(homeDir, 'reserved-skills')
    await mkdir(directoryPath)
    await mkdir(reservedPath)
    await addCustomSkillDirectory({ directoryPath, homeDir })

    await expect(addCustomSkillDirectory({
      directoryPath,
      homeDir
    })).rejects.toMatchObject({ statusCode: 409 })
    await expect(addCustomSkillDirectory({
      directoryPath: reservedPath,
      homeDir,
      reservedPaths: [reservedPath]
    })).rejects.toMatchObject({ statusCode: 409 })
  })

  it('拒绝保留目录的父目录或子目录', async () => {
    const homeDir = await mkdtemp(join(tmpdir(), 'skills-cp-home-'))
    const parentPath = join(homeDir, 'plugin-area')
    const reservedPath = join(parentPath, 'managed-skills')
    const childPath = join(reservedPath, 'nested')
    await mkdir(childPath, { recursive: true })

    await expect(addCustomSkillDirectory({
      directoryPath: parentPath,
      homeDir,
      reservedPaths: [reservedPath]
    })).rejects.toMatchObject({ statusCode: 409 })
    await expect(addCustomSkillDirectory({
      directoryPath: childPath,
      homeDir,
      reservedPaths: [reservedPath]
    })).rejects.toMatchObject({ statusCode: 409 })
  })

  it.skipIf(!canCreateSymlink)('符号链接按真实路径保存', async () => {
    const homeDir = await mkdtemp(join(tmpdir(), 'skills-cp-home-'))
    const directoryPath = join(homeDir, 'real-skills')
    const linkedPath = join(homeDir, 'linked-skills')
    await mkdir(directoryPath)
    await symlink(directoryPath, linkedPath)

    const result = await addCustomSkillDirectory({
      directoryPath: linkedPath,
      homeDir
    })

    expect(result.directory.path).toBe(await realpath(directoryPath))
  })

  it.skipIf(!canCreateSymlink)('手工配置的符号链接路径仍可去重和移除', async () => {
    const homeDir = await mkdtemp(join(tmpdir(), 'skills-cp-home-'))
    const directoryPath = join(homeDir, 'real-skills')
    const linkedPath = join(homeDir, 'linked-skills')
    await mkdir(join(homeDir, '.skills-cp'), { recursive: true })
    await mkdir(directoryPath)
    await symlink(directoryPath, linkedPath)
    await writeFile(
      join(homeDir, '.skills-cp', 'config.json'),
      JSON.stringify({ customSkillDirectories: [linkedPath] })
    )

    await expect(addCustomSkillDirectory({
      directoryPath,
      homeDir
    })).rejects.toMatchObject({ statusCode: 409 })

    const result = await removeCustomSkillDirectory({
      directoryPath: linkedPath,
      homeDir
    })

    expect(result.changed).toBe(true)
    expect(await listCustomSkillDirectories(homeDir)).toEqual([])
  })

  it('移除配置保持幂等且不删除真实目录', async () => {
    const homeDir = await mkdtemp(join(tmpdir(), 'skills-cp-home-'))
    const directoryPath = join(homeDir, 'my-skills')
    const skillFilePath = join(directoryPath, 'demo', 'SKILL.md')
    await mkdir(join(directoryPath, 'demo'), { recursive: true })
    await writeFile(skillFilePath, '真实 skill')
    await addCustomSkillDirectory({ directoryPath, homeDir })

    const firstResult = await removeCustomSkillDirectory({ directoryPath, homeDir })
    const secondResult = await removeCustomSkillDirectory({ directoryPath, homeDir })

    expect(firstResult.changed).toBe(true)
    expect(secondResult.changed).toBe(false)
    expect(await readFile(skillFilePath, 'utf8')).toBe('真实 skill')
    expect(await listCustomSkillDirectories(homeDir)).toEqual([])
  })
})
