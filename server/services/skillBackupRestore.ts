import { lstat, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { resolvePathInsideRoots } from '../utils/pathGuard'
import { writeSkillContent, type WriteSkillContentResult } from './skillWriter'

const BACKUP_FILE_PATTERN = /^SKILL\.md\.bak-[^/\\\0]+$/

export interface RestoreSkillBackupInput {
  skillPath: string
  backupFileName: string
  allowedRoots: string[]
}

export interface RestoreSkillBackupResult extends WriteSkillContentResult {
  restoredFrom: string
}

export class SkillBackupRestoreError extends Error {
  readonly statusCode: number

  constructor(message: string, statusCode: number) {
    super(message)
    this.name = 'SkillBackupRestoreError'
    this.statusCode = statusCode
  }
}

export async function restoreSkillBackup(
  input: RestoreSkillBackupInput
): Promise<RestoreSkillBackupResult> {
  if (!BACKUP_FILE_PATTERN.test(input.backupFileName)) {
    throw new SkillBackupRestoreError('备份文件名无效', 400)
  }

  let normalizedSkillPath: string | null

  try {
    normalizedSkillPath = await resolvePathInsideRoots(input.skillPath, input.allowedRoots)
  } catch (error) {
    if (isFileNotFoundError(error)) {
      throw new SkillBackupRestoreError('skill 路径不存在', 404)
    }

    throw error
  }

  if (!normalizedSkillPath) {
    throw new SkillBackupRestoreError('不允许恢复该 skill 路径', 403)
  }

  const backupPath = join(normalizedSkillPath, input.backupFileName)

  try {
    const backupStats = await lstat(backupPath)

    if (!backupStats.isFile()) {
      throw new SkillBackupRestoreError('备份文件不存在', 404)
    }
  } catch (error) {
    if (error instanceof SkillBackupRestoreError) {
      throw error
    }

    if (isFileNotFoundError(error)) {
      throw new SkillBackupRestoreError('备份文件不存在', 404)
    }

    throw error
  }

  const content = await readFile(backupPath, 'utf8')
  const result = await writeSkillContent({
    skillPath: normalizedSkillPath,
    content,
    allowedRoots: input.allowedRoots
  })

  return {
    ...result,
    restoredFrom: input.backupFileName
  }
}

function isFileNotFoundError(error: unknown): error is NodeJS.ErrnoException {
  return error instanceof Error && 'code' in error && error.code === 'ENOENT'
}
