export type SkillType = 'model' | 'user'

export interface Skill {
  id: string
  name: string
  type: SkillType
  description: string
  tokenCount: number
  fileCount: number
  updatedAt: string
  enabled: boolean
  content: string
}

export interface TriggerMatch {
  skill: Skill
  score: number
  matchedKeywords: string[]
}
