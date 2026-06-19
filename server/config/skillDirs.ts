import { homedir } from 'node:os'
import { join } from 'node:path'
import type { SkillScope, SkillSourceType } from '../../src/types/skill'

export interface SkillDirectoryConfig {
  path: string
  sourceType: SkillSourceType
  sourceId?: string
  label: string
  enabled?: boolean
  editable?: boolean
  managed?: boolean
  pluginId?: string
  pluginVersion?: string
  scope?: SkillScope
  projectPath?: string
  excludedPaths?: string[]
}

export function getDefaultSkillDirectories(projectRoot: string, homeDir = homedir()): SkillDirectoryConfig[] {
  return [
    {
      path: join(homeDir, '.claude', 'skills'),
      sourceType: 'claude-global',
      label: 'Claude 全局',
      enabled: true,
      editable: true,
      managed: false,
      scope: 'user'
    },
    {
      path: join(projectRoot, '.claude', 'skills'),
      sourceType: 'claude-project',
      label: 'Claude 项目',
      enabled: true,
      editable: true,
      managed: false,
      scope: 'project',
      projectPath: projectRoot
    },
    {
      path: join(homeDir, '.codex', 'skills'),
      sourceType: 'codex-global',
      label: 'Codex 全局',
      enabled: true,
      editable: true,
      managed: false,
      scope: 'user',
      excludedPaths: [join(homeDir, '.codex', 'skills', '.system')]
    },
    {
      path: join(homeDir, '.codex', 'skills', '.system'),
      sourceType: 'codex-system',
      label: 'Codex 系统',
      enabled: true,
      editable: false,
      managed: true,
      scope: 'system'
    },
    {
      path: join(projectRoot, '.codex', 'skills'),
      sourceType: 'codex-project',
      label: 'Codex 项目',
      enabled: true,
      editable: true,
      managed: false,
      scope: 'project',
      projectPath: projectRoot
    },
    {
      path: join(homeDir, '.agents', 'skills'),
      sourceType: 'agents-global',
      label: 'Agents 共享',
      enabled: true,
      editable: true,
      managed: false,
      scope: 'user'
    },
    {
      path: join(projectRoot, '.agents', 'skills'),
      sourceType: 'agents-project',
      label: 'Agents 项目',
      enabled: true,
      editable: true,
      managed: false,
      scope: 'project',
      projectPath: projectRoot
    }
  ]
}
