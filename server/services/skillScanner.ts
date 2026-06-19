import { access, readdir, readFile, stat } from 'node:fs/promises'
import { basename, join, relative } from 'node:path'
import type { Skill, SkillType } from '../../src/types/skill'
import type { SkillDirectoryConfig } from '../config/skillDirs'

const SKILL_FILE_NAME = 'SKILL.md'
const MAX_SCAN_DEPTH = 3

interface Frontmatter {
  name?: string
  description?: string
  type?: SkillType
}

export async function scanSkillDirectories(directories: SkillDirectoryConfig[]): Promise<Skill[]> {
  const scannedGroups = await Promise.all(directories.map((directory) => scanSkillDirectory(directory)))

  return scannedGroups
    .flat()
    .sort((leftSkill, rightSkill) => rightSkill.tokenCount - leftSkill.tokenCount)
}

async function scanSkillDirectory(directory: SkillDirectoryConfig): Promise<Skill[]> {
  if (!(await pathExists(directory.path))) {
    return []
  }

  const skillDirectories = await findSkillDirectories(directory.path)
  const skills = await Promise.all(
    skillDirectories.map((skillPath) => readSkill(directory, skillPath))
  )

  return skills.filter((skill): skill is Skill => Boolean(skill))
}

async function findSkillDirectories(rootPath: string, depth = 0): Promise<string[]> {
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
    childDirectories.map((childPath) => findSkillDirectories(childPath, depth + 1))
  )

  return nestedResults.flat()
}

async function readSkill(directory: SkillDirectoryConfig, skillPath: string): Promise<Skill | null> {
  const skillFilePath = join(skillPath, SKILL_FILE_NAME)
  const content = await readFile(skillFilePath, 'utf8')
  const frontmatter = parseFrontmatter(content)
  const skillStats = await stat(skillFilePath)
  const relativeSkillPath = relative(directory.path, skillPath) || basename(skillPath)
  const name = frontmatter.name || basename(skillPath)

  return {
    id: `${directory.sourceType}:${slugify(relativeSkillPath)}`,
    name,
    type: frontmatter.type || 'model',
    description: frontmatter.description || '',
    tokenCount: estimateTokenCount(content),
    fileCount: await countFiles(skillPath),
    updatedAt: formatDate(skillStats.mtime),
    enabled: true,
    content,
    sourcePath: skillPath,
    sourceType: directory.sourceType
  }
}

function parseFrontmatter(content: string): Frontmatter {
  const match = content.match(/^---\n([\s\S]*?)\n---/)

  if (!match) {
    return {}
  }

  return match[1].split('\n').reduce<Frontmatter>((frontmatter, line) => {
    const separatorIndex = line.indexOf(':')

    if (separatorIndex === -1) {
      return frontmatter
    }

    const key = line.slice(0, separatorIndex).trim()
    const value = normalizeFrontmatterValue(line.slice(separatorIndex + 1).trim())

    if (key === 'name') {
      frontmatter.name = value
    }

    if (key === 'description') {
      frontmatter.description = value
    }

    if (key === 'type' && (value === 'model' || value === 'user')) {
      frontmatter.type = value
    }

    return frontmatter
  }, {})
}

function normalizeFrontmatterValue(value: string): string {
  if (
    (value.startsWith('"') && value.endsWith('"')) ||
    (value.startsWith("'") && value.endsWith("'"))
  ) {
    return value.slice(1, -1)
  }

  return value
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

function estimateTokenCount(content: string): number {
  return Math.max(1, Math.ceil(content.length / 4))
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
