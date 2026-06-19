import type { Skill, SkillBackup } from '../types/skill'

interface SkillsApiResponse {
  skills: Skill[]
  scannedAt: string
}

export async function loadSkillsFromApi(): Promise<Skill[]> {
  const response = await fetch('/api/skills')

  if (!response.ok) {
    throw new Error(`读取 skills 失败：${response.status}`)
  }

  const data = await response.json() as SkillsApiResponse

  return data.skills
}

interface SkillBackupsApiResponse {
  backups: SkillBackup[]
}

export async function loadSkillBackupsFromApi(sourcePath: string): Promise<SkillBackup[]> {
  const searchParams = new URLSearchParams({ sourcePath })
  const response = await fetch(`/api/skills/backups?${searchParams.toString()}`)

  if (!response.ok) {
    throw new Error(`读取 skill 备份失败：${response.status}`)
  }

  const data = await response.json() as SkillBackupsApiResponse

  return data.backups
}

export interface SaveSkillContentResult {
  skillFilePath: string
  backupPath: string
  updatedAt: string
}

export async function saveSkillContentToApi(sourcePath: string, content: string): Promise<SaveSkillContentResult> {
  const response = await fetch('/api/skills/content', {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      sourcePath,
      content
    })
  })

  if (!response.ok) {
    throw new Error(`保存 skill 失败：${response.status}`)
  }

  return await response.json() as SaveSkillContentResult
}
