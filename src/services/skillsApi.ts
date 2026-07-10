import type {
  LiveSkillEvent,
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

export interface CustomSkillDirectory {
  path: string
  label: string
  available: boolean
}

export interface CustomSkillDirectoryMutationResult {
  changed: boolean
  directory: CustomSkillDirectory
  configPath: string
}

interface CustomSkillDirectoriesApiResponse {
  directories: CustomSkillDirectory[]
}

export async function loadCustomSkillDirectoriesFromApi(): Promise<CustomSkillDirectory[]> {
  const response = await fetch('/api/settings/skill-directories')

  if (!response.ok) {
    throw new Error(await readCustomDirectoryError(response, '自定义目录读取失败'))
  }

  const data = await response.json() as CustomSkillDirectoriesApiResponse
  return data.directories
}

export async function addCustomSkillDirectoryFromApi(
  path: string
): Promise<CustomSkillDirectoryMutationResult> {
  const response = await fetch('/api/settings/skill-directories', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({ path })
  })

  if (!response.ok) {
    throw new Error(await readCustomDirectoryError(response, '添加目录失败'))
  }

  return await response.json() as CustomSkillDirectoryMutationResult
}

export async function removeCustomSkillDirectoryFromApi(
  path: string
): Promise<CustomSkillDirectoryMutationResult> {
  const response = await fetch('/api/settings/skill-directories', {
    method: 'DELETE',
    headers: {
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({ path })
  })

  if (!response.ok) {
    throw new Error(await readCustomDirectoryError(response, '移除目录失败'))
  }

  return await response.json() as CustomSkillDirectoryMutationResult
}

async function readCustomDirectoryError(response: Response, fallback: string): Promise<string> {
  const data = await response.json().catch(() => null) as { message?: string } | null
  return data?.message ?? `${fallback}：${response.status}`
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

export interface LiveUsageHandlers {
  onSnapshot: (events: LiveSkillEvent[]) => void
  onEvent: (event: LiveSkillEvent) => void
  onError: () => void
}

export function openLiveUsageStream(handlers: LiveUsageHandlers): () => void {
  const source = new EventSource('/api/usage/live')

  source.addEventListener('snapshot', (event: MessageEvent) => {
    try {
      const data = JSON.parse(event.data) as { events: LiveSkillEvent[] }
      handlers.onSnapshot(data.events)
    } catch {
      handlers.onError()
    }
  })

  source.addEventListener('skill-event', (event: MessageEvent) => {
    try {
      handlers.onEvent(JSON.parse(event.data) as LiveSkillEvent)
    } catch {
      handlers.onError()
    }
  })

  source.addEventListener('error', () => {
    handlers.onError()
  })

  return () => source.close()
}
