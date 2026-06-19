import type {
  PluginPlatform,
  Skill,
  SkillBackup,
  SkillUsageStats,
  SkillUsageSummary
} from '../types/skill'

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

export interface RestoreSkillBackupResult {
  skillFilePath: string
  backupPath: string
  updatedAt: string
  restoredFrom: string
}

export async function restoreSkillBackupFromApi(
  sourcePath: string,
  backupFileName: string
): Promise<RestoreSkillBackupResult> {
  const response = await fetch('/api/skills/backups/restore', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      sourcePath,
      backupFileName
    })
  })

  if (!response.ok) {
    const data = await response.json().catch(() => null) as { message?: string } | null
    throw new Error(data?.message ?? `恢复 skill 备份失败：${response.status}`)
  }

  return await response.json() as RestoreSkillBackupResult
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

export interface PluginSettingsResult {
  platform: PluginPlatform
  pluginId: string
  enabled: boolean
  changed: boolean
  configPath: string
  backupPath: string | null
}

export async function setPluginEnabledFromApi(
  platform: PluginPlatform,
  pluginId: string,
  enabled: boolean
): Promise<PluginSettingsResult> {
  const response = await fetch('/api/plugins/enabled', {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      platform,
      pluginId,
      enabled
    })
  })

  if (!response.ok) {
    const data = await response.json().catch(() => null) as { message?: string } | null
    throw new Error(data?.message ?? `修改插件状态失败：${response.status}`)
  }

  return await response.json() as PluginSettingsResult
}

interface SkillUsageApiResponse {
  stats: Record<string, SkillUsageStats>
  summary: SkillUsageSummary
}

export async function loadSkillUsageFromApi(): Promise<SkillUsageApiResponse> {
  const response = await fetch('/api/usage/skills')

  if (!response.ok) {
    throw new Error(`读取 skill 使用统计失败：${response.status}`)
  }

  return await response.json() as SkillUsageApiResponse
}
