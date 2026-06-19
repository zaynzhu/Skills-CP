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
