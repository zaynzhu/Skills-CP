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
  sourcePath?: string
  sourceType?: SkillSourceType
}

export interface TriggerMatch {
  skill: Skill
  score: number
  matchedKeywords: string[]
}

export interface SkillBackup {
  fileName: string
  size: number
  createdAt: string
}

export type SkillSourceType = 'mock' | 'claude-global' | 'claude-project' | 'codex-global' | 'codex-project' | 'custom'
