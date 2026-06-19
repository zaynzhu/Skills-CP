import type { Skill } from '../types/skill'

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
