import { access, readFile, readdir } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { parse as parseToml } from 'smol-toml'
import { getDefaultSkillDirectories, type SkillDirectoryConfig } from '../config/skillDirs'
import { arePathsOverlapping, normalizePathForComparison } from '../utils/pathGuard'
import { listCustomSkillDirectories } from './customSkillDirectories'

interface CodexPluginConfig {
  enabled?: boolean
}

interface CodexConfig {
  plugins?: Record<string, CodexPluginConfig>
}

interface ClaudePluginInstall {
  scope?: 'user' | 'project'
  projectPath?: string
  installPath?: string
  version?: string
}

interface ClaudeInstalledPlugins {
  plugins?: Record<string, ClaudePluginInstall[]>
}

interface ClaudeSettings {
  enabledPlugins?: Record<string, boolean>
}

interface PluginManifest {
  version?: string
  skills?: string | string[]
}

export async function discoverSkillDirectories(
  projectRoot: string,
  homeDir = homedir()
): Promise<SkillDirectoryConfig[]> {
  const directDirectories = getDefaultSkillDirectories(projectRoot, homeDir)
  const [codexPluginDirectories, claudePluginDirectories, customDirectories] = await Promise.all([
    discoverCodexPluginDirectories(homeDir),
    discoverClaudePluginDirectories(projectRoot, homeDir),
    listCustomSkillDirectories(homeDir)
  ])
  const reservedDirectories = [
    ...directDirectories,
    ...codexPluginDirectories,
    ...claudePluginDirectories
  ]
  const normalizedReservedPaths = await Promise.all(
    reservedDirectories.map((directory) => normalizePathForComparison(directory.path))
  )
  const customDirectoryConfigs = await Promise.all(customDirectories.map(async (directory) => {
    const normalizedPath = await normalizePathForComparison(directory.path)
    const overlapsReservedPath = normalizedReservedPaths.some((reservedPath) => {
      return arePathsOverlapping(normalizedPath, reservedPath)
    })

    if (overlapsReservedPath) {
      return null
    }

    return {
      path: normalizedPath,
      sourceType: 'custom' as const,
      sourceId: `custom:${normalizedPath}`,
      label: `自定义 · ${directory.label}`,
      enabled: true,
      editable: true,
      managed: false,
      scope: 'user' as const
    }
  }))
  const activeCustomDirectories = customDirectoryConfigs.filter(
    (directory): directory is NonNullable<typeof directory> => directory !== null
  )

  return [
    ...reservedDirectories,
    ...activeCustomDirectories
  ]
}

export function isSkillPathEditable(
  skillPath: string,
  directories: SkillDirectoryConfig[]
): boolean {
  const resolvedSkillPath = resolve(skillPath)
  const matchingDirectory = directories
    .filter((directory) => isPathInside(resolvedSkillPath, resolve(directory.path)))
    .sort((left, right) => resolve(right.path).length - resolve(left.path).length)[0]

  return Boolean(matchingDirectory && matchingDirectory.editable !== false)
}

async function discoverCodexPluginDirectories(homeDir: string): Promise<SkillDirectoryConfig[]> {
  const configPath = join(homeDir, '.codex', 'config.toml')
  const configContent = await readTextFile(configPath)

  if (!configContent) {
    return []
  }

  const config = parseToml(configContent) as CodexConfig
  const pluginEntries = Object.entries(config.plugins ?? {})
  const directoryGroups = await Promise.all(pluginEntries.map(async (
    [pluginId, pluginConfig]
  ): Promise<SkillDirectoryConfig[]> => {
    const pluginLocation = splitPluginId(pluginId)

    if (!pluginLocation) {
      return []
    }

    const pluginRoot = join(
      homeDir,
      '.codex',
      'plugins',
      'cache',
      pluginLocation.marketplace,
      pluginLocation.name
    )
    const installPath = await findCurrentPluginInstall(pluginRoot)

    if (!installPath) {
      return []
    }

    const { skillRoots, version } = await readPluginMetadata(installPath, 'codex')

    return skillRoots.map((skillRoot) => ({
      path: skillRoot,
      sourceType: 'codex-plugin' as const,
      sourceId: `codex-plugin:${pluginId}`,
      label: `Codex 插件 · ${pluginLocation.name}`,
      enabled: pluginConfig.enabled === true,
      editable: false,
      managed: true,
      pluginId,
      pluginVersion: version,
      scope: 'user' as const
    }))
  }))

  return directoryGroups.flat()
}

async function discoverClaudePluginDirectories(
  projectRoot: string,
  homeDir: string
): Promise<SkillDirectoryConfig[]> {
  const pluginsPath = join(homeDir, '.claude', 'plugins', 'installed_plugins.json')
  const settingsPath = join(homeDir, '.claude', 'settings.json')
  const [pluginsContent, settingsContent] = await Promise.all([
    readTextFile(pluginsPath),
    readTextFile(settingsPath)
  ])

  if (!pluginsContent) {
    return []
  }

  const installedPlugins = JSON.parse(pluginsContent) as ClaudeInstalledPlugins
  const settings = settingsContent ? JSON.parse(settingsContent) as ClaudeSettings : {}
  const directories: SkillDirectoryConfig[] = []

  for (const [pluginId, installs] of Object.entries(installedPlugins.plugins ?? {})) {
    const pluginName = splitPluginId(pluginId)?.name ?? pluginId

    for (const install of installs) {
      if (!install.installPath || !(await pathExists(install.installPath))) {
        continue
      }

      const scope = install.scope === 'project' ? 'project' : 'user'
      const appliesToProject = scope === 'user' || resolve(install.projectPath ?? '') === resolve(projectRoot)

      const { skillRoots, version } = await readPluginMetadata(install.installPath, 'claude')

      for (const skillRoot of skillRoots) {
        directories.push({
          path: skillRoot,
          sourceType: 'claude-plugin',
          sourceId: `claude-plugin:${pluginId}:${scope}`,
          label: `Claude 插件 · ${pluginName}`,
          enabled: settings.enabledPlugins?.[pluginId] === true && appliesToProject,
          editable: false,
          managed: true,
          pluginId,
          pluginVersion: version ?? install.version,
          scope,
          projectPath: install.projectPath
        })
      }
    }
  }

  return directories
}

async function findCurrentPluginInstall(pluginRoot: string): Promise<string | null> {
  if (!(await pathExists(pluginRoot))) {
    return null
  }

  const entries = await readdir(pluginRoot, { withFileTypes: true })
  const candidates = entries
    .filter((entry) => entry.isDirectory() || entry.isSymbolicLink())
    .map((entry) => join(pluginRoot, entry.name))
    .sort((left, right) => {
      const leftName = basename(left)
      const rightName = basename(right)

      if (leftName === 'latest' || rightName === 'latest') {
        return leftName === 'latest' ? -1 : 1
      }

      if (leftName === 'local' || rightName === 'local') {
        return leftName === 'local' ? -1 : 1
      }

      return rightName.localeCompare(leftName, undefined, { numeric: true })
    })

  return candidates[0] ?? null
}

async function readPluginMetadata(
  installPath: string,
  platform: 'claude' | 'codex'
): Promise<{ skillRoots: string[], version?: string }> {
  const manifestPaths = platform === 'codex'
    ? [
        join(installPath, '.codex-plugin', 'plugin.json'),
        join(installPath, '.claude-plugin', 'plugin.json'),
        join(installPath, 'package.json')
      ]
    : [
        join(installPath, '.claude-plugin', 'plugin.json'),
        join(installPath, 'package.json')
      ]
  let manifest: PluginManifest = {}

  for (const manifestPath of manifestPaths) {
    const content = await readTextFile(manifestPath)

    if (!content) {
      continue
    }

    manifest = JSON.parse(content) as PluginManifest
    break
  }

  const configuredSkills = manifest.skills
    ? Array.isArray(manifest.skills) ? manifest.skills : [manifest.skills]
    : ['./skills']
  const skillRoots: string[] = []

  for (const configuredSkill of configuredSkills) {
    const skillRoot = resolve(installPath, configuredSkill)

    if (isPathInside(skillRoot, resolve(installPath)) && await pathExists(skillRoot)) {
      skillRoots.push(skillRoot)
    }
  }

  const directoryName = basename(installPath)
  const inferredVersion = directoryName === 'local' || directoryName === 'latest'
    ? undefined
    : directoryName

  return {
    skillRoots,
    version: manifest.version ?? inferredVersion
  }
}

function splitPluginId(pluginId: string): { name: string, marketplace: string } | null {
  const separatorIndex = pluginId.lastIndexOf('@')

  if (separatorIndex <= 0 || separatorIndex === pluginId.length - 1) {
    return null
  }

  return {
    name: pluginId.slice(0, separatorIndex),
    marketplace: pluginId.slice(separatorIndex + 1)
  }
}

async function readTextFile(filePath: string): Promise<string | null> {
  try {
    return await readFile(filePath, 'utf8')
  } catch {
    return null
  }
}

async function pathExists(path: string): Promise<boolean> {
  try {
    await access(path)
    return true
  } catch {
    return false
  }
}

function isPathInside(targetPath: string, rootPath: string): boolean {
  if (targetPath === rootPath) {
    return true
  }

  // 用 relative 判断跨平台归属，避免硬编码分隔符：
  // Windows 下 resolve 返回反斜杠，startsWith(`${root}/`) 会永远失败。
  const relativePath = relative(rootPath, targetPath)

  return relativePath !== '' &&
    relativePath !== '..' &&
    !relativePath.startsWith(`..${sep}`) &&
    !isAbsolute(relativePath)
}
