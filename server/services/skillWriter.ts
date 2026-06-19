import { copyFile, stat, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { isPathInsideRoots } from '../utils/pathGuard'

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
  const normalizedSkillPath = resolve(input.skillPath)

  if (!isPathInsideRoots(normalizedSkillPath, input.allowedRoots)) {
    throw new Error('不允许写入该 skill 路径')
  }

  const skillFilePath = join(normalizedSkillPath, SKILL_FILE_NAME)
  await stat(skillFilePath)

  const backupPath = `${skillFilePath}.bak-${formatBackupStamp(new Date())}`
  await copyFile(skillFilePath, backupPath)
  await writeFile(skillFilePath, input.content, 'utf8')

  return {
    skillFilePath,
    backupPath,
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
