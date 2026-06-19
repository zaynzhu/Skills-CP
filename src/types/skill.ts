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
  sourceLabel?: string
  editable?: boolean
  managed?: boolean
  pluginId?: string
  pluginVersion?: string
  scope?: SkillScope
  projectPath?: string
  duplicateCount?: number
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

export interface SkillUsageStats {
  skillId: string
  invocationCount: number
  sessionCount: number
  lastUsedAt: string
}

export interface SkillUsageSummary {
  lookbackDays: number
  scannedFiles: number
  skippedFiles: number
  claudeInvocations: number
  codexInvocations: number
  matchedInvocations: number
  unmatchedInvocations: number
  scannedAt: string
  periodStart: string
}

export type SkillScope = 'user' | 'project' | 'system'

export type PluginPlatform = 'claude' | 'codex'

export type SkillSourceType =
  | 'mock'
  | 'claude-global'
  | 'claude-project'
  | 'codex-global'
  | 'codex-project'
  | 'codex-system'
  | 'agents-global'
  | 'agents-project'
  | 'codex-plugin'
  | 'claude-plugin'
  | 'custom'
