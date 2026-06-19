import { randomUUID } from 'node:crypto'
import { copyFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { resolvePathInsideRoots } from '../utils/pathGuard'

const SKILL_FILE_NAME = 'SKILL.md'

export interface WriteSkillContentInput {
  skillPath: string
  content: string
  allowedRoots: string[]
}

export interface WriteSkillContentResult {
  skillFilePath: string
  backupPath: string
  updatedAt: string
}

export async function writeSkillContent(input: WriteSkillContentInput): Promise<WriteSkillContentResult> {
  const normalizedSkillPath = await resolvePathInsideRoots(input.skillPath, input.allowedRoots)

  if (!normalizedSkillPath) {
    throw new Error('不允许写入该 skill 路径')
  }

  const skillFilePath = join(normalizedSkillPath, SKILL_FILE_NAME)
  const reportedSkillFilePath = join(resolve(input.skillPath), SKILL_FILE_NAME)
  const skillStats = await stat(skillFilePath)

  const backupSuffix = `.bak-${formatBackupStamp(new Date())}`
  const backupPath = `${skillFilePath}${backupSuffix}`
  const reportedBackupPath = `${reportedSkillFilePath}${backupSuffix}`
  const temporaryPath = join(normalizedSkillPath, `.${SKILL_FILE_NAME}.tmp-${randomUUID()}`)
  await copyFile(skillFilePath, backupPath)

  try {
    await writeFile(temporaryPath, input.content, {
      encoding: 'utf8',
      mode: skillStats.mode & 0o777
    })
    await rename(temporaryPath, skillFilePath)
  } catch (error) {
    await rm(temporaryPath, { force: true }).catch(() => undefined)
    throw error
  }

  return {
    skillFilePath: reportedSkillFilePath,
    backupPath: reportedBackupPath,
    updatedAt: formatDate(new Date())
  }
}

function formatBackupStamp(date: Date): string {
  return date.toISOString().replaceAll(':', '-').replaceAll('.', '-')
}

function formatDate(date: Date): string {
  return new Intl.DateTimeFormat('zh-CN', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false
  }).format(date).replaceAll('/', '-')
}
