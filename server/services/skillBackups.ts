import { readdir, stat } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import type { SkillBackup } from '../../src/types/skill'
import { isPathInsideRoots } from '../utils/pathGuard'

const SKILL_FILE_NAME = 'SKILL.md'
const BACKUP_FILE_PREFIX = `${SKILL_FILE_NAME}.bak-`

export interface ListSkillBackupsInput {
  skillPath: string
  allowedRoots: string[]
}

interface SkillBackupWithTimestamp extends SkillBackup {
  modifiedAtMs: number
}

export async function listSkillBackups(input: ListSkillBackupsInput): Promise<SkillBackup[]> {
  const normalizedSkillPath = resolve(input.skillPath)

  if (!isPathInsideRoots(normalizedSkillPath, input.allowedRoots)) {
    throw new Error('不允许读取该 skill 路径')
  }

  await stat(join(normalizedSkillPath, SKILL_FILE_NAME))

  const entries = await readdir(normalizedSkillPath, { withFileTypes: true })
  const backupEntries = entries.filter((entry) => {
    return entry.isFile() && entry.name.startsWith(BACKUP_FILE_PREFIX)
  })
  const backups = await Promise.all(
    backupEntries.map(async (entry): Promise<SkillBackupWithTimestamp> => {
      const backupStats = await stat(join(normalizedSkillPath, entry.name))

      return {
        fileName: entry.name,
        size: backupStats.size,
        createdAt: formatDate(backupStats.mtime),
        modifiedAtMs: backupStats.mtimeMs
      }
    })
  )

  return backups
    .sort((leftBackup, rightBackup) => rightBackup.modifiedAtMs - leftBackup.modifiedAtMs)
    .map(({ modifiedAtMs: _modifiedAtMs, ...backup }) => backup)
}

function formatDate(date: Date): string {
  return new Intl.DateTimeFormat('zh-CN', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false
  }).format(date).replaceAll('/', '-')
}
