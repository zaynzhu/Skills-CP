import { copyFile, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { parse as parseToml } from 'smol-toml'
import type { PluginPlatform } from '../../src/types/skill'

interface SetPluginEnabledInput {
  platform: PluginPlatform
  pluginId: string
  enabled: boolean
  homeDir?: string
}

export interface PluginSettingsResult {
  platform: PluginPlatform
  pluginId: string
  enabled: boolean
  changed: boolean
  configPath: string
  backupPath: string | null
}

interface CodexConfig {
  plugins?: Record<string, { enabled?: boolean }>
}

interface ClaudeInstalledPlugins {
  plugins?: Record<string, unknown[]>
}

interface ClaudeSettings {
  enabledPlugins?: Record<string, boolean>
  [key: string]: unknown
}

export class PluginSettingsError extends Error {
  readonly statusCode: number

  constructor(message: string, statusCode: number) {
    super(message)
    this.statusCode = statusCode
  }
}

let settingsWriteQueue: Promise<void> = Promise.resolve()

export function setPluginEnabled(input: SetPluginEnabledInput): Promise<PluginSettingsResult> {
  const operation = settingsWriteQueue.then(() => updatePluginSetting(input))
  settingsWriteQueue = operation.then(() => undefined, () => undefined)
  return operation
}

async function updatePluginSetting(input: SetPluginEnabledInput): Promise<PluginSettingsResult> {
  const homeDir = input.homeDir ?? homedir()

  if (input.platform === 'codex') {
    return updateCodexPluginSetting(input, homeDir)
  }

  return updateClaudePluginSetting(input, homeDir)
}

async function updateCodexPluginSetting(
  input: SetPluginEnabledInput,
  homeDir: string
): Promise<PluginSettingsResult> {
  const configPath = join(homeDir, '.codex', 'config.toml')
  const originalContent = await readRequiredFile(configPath, 'Codex 配置不存在')
  const config = parseToml(originalContent) as CodexConfig
  const pluginConfig = config.plugins?.[input.pluginId]

  if (!pluginConfig) {
    throw new PluginSettingsError('插件未在 Codex 配置中注册', 404)
  }

  if (pluginConfig.enabled === input.enabled) {
    return createUnchangedResult(input, configPath)
  }

  const updatedContent = updateCodexEnabledLine(originalContent, input.pluginId, input.enabled)
  const updatedConfig = parseToml(updatedContent) as CodexConfig

  if (updatedConfig.plugins?.[input.pluginId]?.enabled !== input.enabled) {
    throw new PluginSettingsError('Codex 插件配置校验失败', 500)
  }

  const backupPath = await backupAndReplace(configPath, updatedContent)

  return {
    platform: input.platform,
    pluginId: input.pluginId,
    enabled: input.enabled,
    changed: true,
    configPath,
    backupPath
  }
}

async function updateClaudePluginSetting(
  input: SetPluginEnabledInput,
  homeDir: string
): Promise<PluginSettingsResult> {
  const installedPluginsPath = join(homeDir, '.claude', 'plugins', 'installed_plugins.json')
  const settingsPath = join(homeDir, '.claude', 'settings.json')
  const installedContent = await readRequiredFile(installedPluginsPath, 'Claude 插件安装记录不存在')
  const installedPlugins = JSON.parse(installedContent) as ClaudeInstalledPlugins

  if (!installedPlugins.plugins?.[input.pluginId]) {
    throw new PluginSettingsError('插件未在 Claude 安装记录中注册', 404)
  }

  const originalContent = await readRequiredFile(settingsPath, 'Claude settings.json 不存在')
  const settings = JSON.parse(originalContent) as ClaudeSettings
  const currentEnabled = settings.enabledPlugins?.[input.pluginId] === true

  if (currentEnabled === input.enabled) {
    return createUnchangedResult(input, settingsPath)
  }

  settings.enabledPlugins = {
    ...settings.enabledPlugins,
    [input.pluginId]: input.enabled
  }
  const updatedContent = `${JSON.stringify(settings, null, 2)}\n`
  const backupPath = await backupAndReplace(settingsPath, updatedContent)

  return {
    platform: input.platform,
    pluginId: input.pluginId,
    enabled: input.enabled,
    changed: true,
    configPath: settingsPath,
    backupPath
  }
}

function updateCodexEnabledLine(content: string, pluginId: string, enabled: boolean): string {
  const lineEnding = content.includes('\r\n') ? '\r\n' : '\n'
  const lines = content.split(/\r?\n/)
  const sectionHeader = `[plugins.${JSON.stringify(pluginId)}]`
  const sectionIndex = lines.findIndex((line) => line.trim() === sectionHeader)

  if (sectionIndex === -1) {
    throw new PluginSettingsError('无法定位 Codex 插件配置段', 500)
  }

  const nextSectionIndex = lines.findIndex((line, index) => {
    return index > sectionIndex && line.trim().startsWith('[')
  })
  const sectionEnd = nextSectionIndex === -1 ? lines.length : nextSectionIndex
  const enabledIndex = lines.findIndex((line, index) => {
    return index > sectionIndex && index < sectionEnd && /^\s*enabled\s*=/.test(line)
  })

  if (enabledIndex === -1) {
    lines.splice(sectionIndex + 1, 0, `enabled = ${enabled}`)
  } else {
    const enabledLine = lines[enabledIndex]
    const match = enabledLine.match(/^(\s*)enabled\s*=\s*(?:true|false)(\s*(?:#.*)?)$/)

    if (!match) {
      throw new PluginSettingsError('Codex 插件 enabled 配置格式不支持', 500)
    }

    lines[enabledIndex] = `${match[1]}enabled = ${enabled}${match[2]}`
  }

  return lines.join(lineEnding)
}

async function backupAndReplace(
  configPath: string,
  updatedContent: string
): Promise<string> {
  const fileStats = await stat(configPath)
  const timestamp = new Date().toISOString().replaceAll(':', '-').replaceAll('.', '-')
  const backupPath = `${configPath}.skills-cp.bak-${timestamp}`
  const temporaryPath = `${configPath}.skills-cp.tmp-${randomUUID()}`

  await copyFile(configPath, backupPath)

  try {
    await writeFile(temporaryPath, updatedContent, { mode: fileStats.mode })
    await rename(temporaryPath, configPath)
  } catch (error) {
    await rm(temporaryPath, { force: true })
    throw error
  }

  return backupPath
}

async function readRequiredFile(filePath: string, message: string): Promise<string> {
  try {
    return await readFile(filePath, 'utf8')
  } catch {
    throw new PluginSettingsError(message, 404)
  }
}

function createUnchangedResult(
  input: SetPluginEnabledInput,
  configPath: string
): PluginSettingsResult {
  return {
    platform: input.platform,
    pluginId: input.pluginId,
    enabled: input.enabled,
    changed: false,
    configPath,
    backupPath: null
  }
}
