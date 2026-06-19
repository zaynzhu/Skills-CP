import { homedir } from 'node:os'
import { join } from 'node:path'
import type { SkillSourceType } from '../../src/types/skill'

export interface SkillDirectoryConfig {
  path: string
  sourceType: SkillSourceType
  label: string
}

export function getDefaultSkillDirectories(projectRoot: string, homeDir = homedir()): SkillDirectoryConfig[] {
  return [
    {
      path: join(homeDir, '.claude', 'skills'),
      sourceType: 'claude-global',
      label: 'Claude 全局'
    },
    {
      path: join(projectRoot, '.claude', 'skills'),
      sourceType: 'claude-project',
      label: 'Claude 项目'
    },
    {
      path: join(homeDir, '.codex', 'skills'),
      sourceType: 'codex-global',
      label: 'Codex 全局'
    },
    {
      path: join(projectRoot, '.codex', 'skills'),
      sourceType: 'codex-project',
      label: 'Codex 项目'
    }
  ]
}
