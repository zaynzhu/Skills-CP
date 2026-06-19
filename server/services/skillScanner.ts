import { access, readdir, readFile, stat } from 'node:fs/promises'
import { basename, join, relative, resolve } from 'node:path'
import { parse as parseYaml } from 'yaml'
import type { Skill, SkillType } from '../../src/types/skill'
import type { SkillDirectoryConfig } from '../config/skillDirs'
import { analyzeSkillTokenCost } from './skillTokens'

const SKILL_FILE_NAME = 'SKILL.md'
const MAX_SCAN_DEPTH = 3

interface Frontmatter {
  name?: string
  description?: string
  type?: SkillType
}

interface ScanSkillOptions {
  includeTokenCost?: boolean
}

export async function scanSkillDirectories(
  directories: SkillDirectoryConfig[],
  options: ScanSkillOptions = {}
): Promise<Skill[]> {
  const scannedGroups = await Promise.all(
    directories.map((directory) => scanSkillDirectory(directory, options))
  )
  const skills = scannedGroups.flat()
  const duplicateCounts = skills.reduce<Map<string, number>>((counts, skill) => {
    const normalizedName = skill.name.trim().toLowerCase()
    counts.set(normalizedName, (counts.get(normalizedName) ?? 0) + 1)
    return counts
  }, new Map())

  return skills
    .map((skill) => ({
      ...skill,
      duplicateCount: duplicateCounts.get(skill.name.trim().toLowerCase()) ?? 1
    }))
    .sort((leftSkill, rightSkill) => rightSkill.tokenCount - leftSkill.tokenCount)
}

async function scanSkillDirectory(
  directory: SkillDirectoryConfig,
  options: ScanSkillOptions
): Promise<Skill[]> {
  if (!(await pathExists(directory.path))) {
    return []
  }

  const excludedPaths = new Set((directory.excludedPaths ?? []).map((path) => resolve(path)))
  const skillDirectories = await findSkillDirectories(directory.path, 0, excludedPaths)
  const skills = await Promise.all(
    skillDirectories.map((skillPath) => readSkill(directory, skillPath, options))
  )

  return skills.filter((skill): skill is Skill => Boolean(skill))
}

async function findSkillDirectories(
  rootPath: string,
  depth = 0,
  excludedPaths = new Set<string>()
): Promise<string[]> {
  if (excludedPaths.has(resolve(rootPath))) {
    return []
  }

  if (await pathExists(join(rootPath, SKILL_FILE_NAME))) {
    return [rootPath]
  }

  if (depth >= MAX_SCAN_DEPTH) {
    return []
  }

  const entries = await readdir(rootPath, { withFileTypes: true })
  const childDirectories = entries
    .filter((entry) => entry.isDirectory())
    .map((entry) => join(rootPath, entry.name))
  const nestedResults = await Promise.all(
    childDirectories.map((childPath) => findSkillDirectories(childPath, depth + 1, excludedPaths))
  )

  return nestedResults.flat()
}

async function readSkill(
  directory: SkillDirectoryConfig,
  skillPath: string,
  options: ScanSkillOptions
): Promise<Skill | null> {
  const skillFilePath = join(skillPath, SKILL_FILE_NAME)
  const content = await readFile(skillFilePath, 'utf8')
  const frontmatter = parseFrontmatter(content)
  const skillStats = await stat(skillFilePath)
  const relativeSkillPath = relative(directory.path, skillPath) || basename(skillPath)
  const name = frontmatter.name || basename(skillPath)
  const description = frontmatter.description || ''
  const tokenCost = options.includeTokenCost === false
    ? undefined
    : await analyzeSkillTokenCost({
        skillPath,
        name,
        description,
        content,
        sourceType: directory.sourceType
      })

  return {
    id: `${directory.sourceId ?? directory.sourceType}:${slugify(relativeSkillPath)}`,
    name,
    type: frontmatter.type || 'model',
    description,
    tokenCount: tokenCost?.skillTokenCount ?? 0,
    fileCount: await countFiles(skillPath),
    updatedAt: formatDate(skillStats.mtime),
    enabled: directory.enabled ?? true,
    content,
    sourcePath: skillPath,
    sourceType: directory.sourceType,
    sourceLabel: directory.label,
    editable: directory.editable ?? true,
    managed: directory.managed ?? false,
    pluginId: directory.pluginId,
    pluginVersion: directory.pluginVersion,
    scope: directory.scope,
    projectPath: directory.projectPath,
    tokenCost
  }
}

function parseFrontmatter(content: string): Frontmatter {
  const match = content.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/)

  if (!match) {
    return {}
  }

  const parsed = parseYaml(match[1]) as Record<string, unknown> | null

  if (!parsed) {
    return {}
  }

  return {
    name: typeof parsed.name === 'string' ? parsed.name : undefined,
    description: typeof parsed.description === 'string' ? parsed.description : undefined,
    type: parsed.type === 'model' || parsed.type === 'user' ? parsed.type : undefined
  }
}

async function countFiles(directoryPath: string): Promise<number> {
  const entries = await readdir(directoryPath, { withFileTypes: true })
  const counts = await Promise.all(
    entries.map(async (entry) => {
      const entryPath = join(directoryPath, entry.name)

      if (entry.isDirectory()) {
        return countFiles(entryPath)
      }

      if (entry.name.startsWith(`${SKILL_FILE_NAME}.bak-`)) {
        return 0
      }

      return entry.isFile() ? 1 : 0
    })
  )

  return counts.reduce((total, count) => total + count, 0)
}

function formatDate(date: Date): string {
  return new Intl.DateTimeFormat('zh-CN', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false
  }).format(date).replaceAll('/', '-')
}

function slugify(value: string): string {
  return value.replaceAll('\\', '/').split('/').filter(Boolean).join('--')
}

async function pathExists(path: string): Promise<boolean> {
  try {
    await access(path)
    return true
  } catch {
    return false
  }
}
