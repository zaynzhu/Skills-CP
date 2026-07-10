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
  tokenCost?: SkillTokenCost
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

export interface LiveSkillEvent {
  platform: 'claude'
  skillName: string
  pluginName?: string
  sessionId: string
  timestamp: string
  invocationType: 'ai-skill' | 'skill-slash' | 'builtin-slash'
}

export interface SkillReferenceTokenCost {
  relativePath: string
  tokenCount: number
}

export interface SkillTokenCost {
  tokenizer: 'o200k_base'
  tokenizerMode: 'native' | 'proxy'
  indexTokenCount: number
  skillTokenCount: number
  referenceTokenCount: number
  potentialTokenCount: number
  referencedFileCount: number
  skippedReferenceCount: number
  referenceFiles: SkillReferenceTokenCost[]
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
