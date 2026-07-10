import { createReadStream } from 'node:fs'
import { readdir, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename, dirname, extname, isAbsolute, join, resolve } from 'node:path'
import { createInterface } from 'node:readline'
import type { Skill, SkillUsageStats } from '../../src/types/skill'

const DEFAULT_LOOKBACK_DAYS = 90
const MAX_SESSION_FILES = 1000
const PARSE_CONCURRENCY = 4
const MILLISECONDS_PER_DAY = 24 * 60 * 60 * 1000
const CODEX_READ_FUNCTIONS = new Set(['exec', 'exec_command'])
const READ_COMMAND_PATTERN = /\b(?:cat|bat|less|more|head|tail)\b|\bsed\s+-n\b/

export type UsagePlatform = 'claude' | 'codex'
type UsageEvidence = 'claude-skill-tool' | 'codex-skill-read'

export interface SkillUsageEvent {
  platform: UsagePlatform
  skillName: string
  pluginName?: string
  sourcePath?: string
  sessionId: string
  timestamp: string
  evidence: UsageEvidence
}

interface ScanSkillUsageInput {
  homeDir?: string
  now?: Date
  lookbackDays?: number
}

interface SkillUsageScanResult {
  events: SkillUsageEvent[]
  summary: {
    lookbackDays: number
    scannedFiles: number
    skippedFiles: number
    claudeInvocations: number
    codexInvocations: number
    scannedAt: string
    periodStart: string
  }
}

export interface LogFile {
  path: string
  platform: UsagePlatform
  mtimeMs: number
  size: number
}

interface CachedLogResult {
  mtimeMs: number
  size: number
  events: SkillUsageEvent[]
}

const logCache = new Map<string, CachedLogResult>()

export async function scanSkillUsage(input: ScanSkillUsageInput = {}): Promise<SkillUsageScanResult> {
  const homeDir = input.homeDir ?? homedir()
  const now = input.now ?? new Date()
  const lookbackDays = input.lookbackDays ?? DEFAULT_LOOKBACK_DAYS
  const periodStart = new Date(now.getTime() - lookbackDays * MILLISECONDS_PER_DAY)
  const roots = [
    { path: join(homeDir, '.claude', 'projects'), platform: 'claude' as const },
    { path: join(homeDir, '.codex', 'sessions'), platform: 'codex' as const }
  ]
  const discoveredGroups = await Promise.all(
    roots.map((root) => listRecentLogFiles(root.path, root.platform, periodStart.getTime()))
  )
  const files = discoveredGroups.flatMap((group) => group.files)
  const events = (await mapWithConcurrency(files, parseLogFile)).flat()

  return {
    events,
    summary: {
      lookbackDays,
      scannedFiles: files.length,
      skippedFiles: discoveredGroups.reduce((total, group) => total + group.skippedFiles, 0),
      claudeInvocations: events.filter((event) => event.platform === 'claude').length,
      codexInvocations: events.filter((event) => event.platform === 'codex').length,
      scannedAt: now.toISOString(),
      periodStart: periodStart.toISOString()
    }
  }
}

export function buildSkillUsageStats(
  skills: Skill[],
  events: SkillUsageEvent[]
): Record<string, SkillUsageStats> {
  const accumulators = new Map<string, {
    invocationCount: number
    sessions: Set<string>
    lastUsedAt: string
  }>()

  for (const event of events) {
    const skill = findMatchingSkill(skills, event)

    if (!skill) {
      continue
    }

    const current = accumulators.get(skill.id) ?? {
      invocationCount: 0,
      sessions: new Set<string>(),
      lastUsedAt: event.timestamp
    }
    current.invocationCount += 1
    current.sessions.add(event.sessionId)

    if (event.timestamp > current.lastUsedAt) {
      current.lastUsedAt = event.timestamp
    }

    accumulators.set(skill.id, current)
  }

  return Object.fromEntries([...accumulators.entries()].map(([skillId, value]) => [
    skillId,
    {
      skillId,
      invocationCount: value.invocationCount,
      sessionCount: value.sessions.size,
      lastUsedAt: value.lastUsedAt
    }
  ]))
}

async function listRecentLogFiles(
  rootPath: string,
  platform: UsagePlatform,
  cutoffTime: number
): Promise<{ files: LogFile[], skippedFiles: number }> {
  const allPaths = await listJsonlFiles(rootPath)
  const candidateResults = await Promise.all(allPaths.map(async (path): Promise<LogFile | null> => {
    try {
      const fileStats = await stat(path)
      return {
        path,
        platform,
        mtimeMs: fileStats.mtimeMs,
        size: fileStats.size
      }
    } catch {
      return null
    }
  }))
  const candidates = candidateResults.filter((file): file is LogFile => file !== null)
  const recentFiles = candidates
    .filter((file) => file.mtimeMs >= cutoffTime)
    .sort((left, right) => right.mtimeMs - left.mtimeMs)
  const files = recentFiles.slice(0, MAX_SESSION_FILES)

  return {
    files,
    skippedFiles: allPaths.length - files.length
  }
}

async function listJsonlFiles(rootPath: string): Promise<string[]> {
  try {
    const entries = await readdir(rootPath, { withFileTypes: true })
    const nestedPaths = await Promise.all(entries.map(async (entry) => {
      const entryPath = join(rootPath, entry.name)

      if (entry.isDirectory()) {
        return listJsonlFiles(entryPath)
      }

      return entry.isFile() && extname(entry.name) === '.jsonl' ? [entryPath] : []
    }))

    return nestedPaths.flat()
  } catch {
    return []
  }
}

async function mapWithConcurrency<T, R>(
  values: T[],
  mapper: (value: T) => Promise<R>
): Promise<R[]> {
  const results = new Array<R>(values.length)
  let nextIndex = 0
  const workers = Array.from(
    { length: Math.min(PARSE_CONCURRENCY, values.length) },
    async () => {
      while (nextIndex < values.length) {
        const currentIndex = nextIndex
        nextIndex += 1
        results[currentIndex] = await mapper(values[currentIndex])
      }
    }
  )

  await Promise.all(workers)
  return results
}

async function parseLogFile(file: LogFile): Promise<SkillUsageEvent[]> {
  const cached = logCache.get(file.path)

  if (cached && cached.mtimeMs === file.mtimeMs && cached.size === file.size) {
    return cached.events
  }

  const events: SkillUsageEvent[] = []
  const lines = createInterface({
    input: createReadStream(file.path),
    crlfDelay: Infinity
  })

  try {
    for await (const line of lines) {
      let event: unknown

      try {
        event = JSON.parse(line)
      } catch {
        continue
      }

      if (file.platform === 'claude') {
        events.push(...extractClaudeUsageEvents(event, file))
      } else {
        events.push(...extractCodexUsageEvents(event, file))
      }
    }
  } catch {
    return []
  }

  logCache.set(file.path, {
    mtimeMs: file.mtimeMs,
    size: file.size,
    events
  })
  return events
}

export function extractClaudeUsageEvents(event: unknown, file: LogFile): SkillUsageEvent[] {
  if (!isRecord(event) || !isRecord(event.message) || !Array.isArray(event.message.content)) {
    return []
  }

  const sessionId = typeof event.sessionId === 'string'
    ? event.sessionId
    : basename(file.path, '.jsonl')
  const timestamp = getTimestamp(event.timestamp, file.mtimeMs)

  return event.message.content.flatMap((block) => {
    if (
      !isRecord(block) ||
      block.type !== 'tool_use' ||
      block.name !== 'Skill' ||
      !isRecord(block.input) ||
      typeof block.input.skill !== 'string'
    ) {
      return []
    }

    const parsedSkill = parseClaudeSkillName(block.input.skill)

    return [{
      platform: 'claude' as const,
      skillName: parsedSkill.skillName,
      pluginName: parsedSkill.pluginName,
      sessionId,
      timestamp,
      evidence: 'claude-skill-tool' as const
    }]
  })
}

function extractCodexUsageEvents(event: unknown, file: LogFile): SkillUsageEvent[] {
  if (!isRecord(event) || !isRecord(event.payload)) {
    return []
  }

  const payload = event.payload

  if (
    (payload.type !== 'function_call' && payload.type !== 'custom_tool_call') ||
    typeof payload.name !== 'string' ||
    !CODEX_READ_FUNCTIONS.has(payload.name)
  ) {
    return []
  }

  const argumentsValue = parseArguments(payload.arguments ?? payload.input ?? payload.args)
  const skillPaths = extractReadSkillPaths(argumentsValue)
  const timestamp = getTimestamp(event.timestamp, file.mtimeMs)
  const sessionId = basename(file.path, '.jsonl')

  return skillPaths.map((skillFilePath) => {
    const sourcePath = dirname(skillFilePath)
    const pluginName = parseCodexPluginName(skillFilePath)

    return {
      platform: 'codex' as const,
      skillName: basename(sourcePath),
      pluginName,
      sourcePath,
      sessionId,
      timestamp,
      evidence: 'codex-skill-read' as const
    }
  })
}

function parseArguments(value: unknown): unknown {
  if (typeof value !== 'string') {
    return value
  }

  try {
    return JSON.parse(value)
  } catch {
    return value
  }
}

function extractReadSkillPaths(value: unknown): string[] {
  const paths = new Set<string>()

  for (const text of collectStrings(value)) {
    if (!READ_COMMAND_PATTERN.test(text)) {
      continue
    }

    // 分隔符用 [\\/] 兼容 Windows 反斜杠与 POSIX 正斜杠；
    // 绝对路径判定用 isAbsolute，覆盖 Windows 盘符（C:\）与 POSIX 根（/）。
    const quotedPathPattern = /(['"`])([^'"`\r\n]*?[\\/]SKILL\.md)\1/g
    const absolutePathPattern = /(?:[A-Za-z]:[\\/]|[\\/])(?:[^\s'"`;|&()]+[\\/])*SKILL\.md/g

    for (const match of text.matchAll(quotedPathPattern)) {
      if (isAbsolute(match[2])) {
        paths.add(resolve(match[2]))
      }
    }

    for (const match of text.matchAll(absolutePathPattern)) {
      paths.add(resolve(match[0]))
    }
  }

  return [...paths]
}

function collectStrings(value: unknown): string[] {
  if (typeof value === 'string') {
    return [value]
  }

  if (Array.isArray(value)) {
    return value.flatMap(collectStrings)
  }

  if (isRecord(value)) {
    return Object.values(value).flatMap(collectStrings)
  }

  return []
}

function findMatchingSkill(skills: Skill[], event: SkillUsageEvent): Skill | undefined {
  if (event.sourcePath) {
    const pathMatch = skills.find((skill) => {
      return skill.sourcePath && resolve(skill.sourcePath) === resolve(event.sourcePath ?? '')
    })

    if (pathMatch) {
      return pathMatch
    }
  }

  const platformSource = `${event.platform}-plugin`

  if (event.pluginName) {
    const pluginMatches = skills.filter((skill) => {
      return skill.sourceType === platformSource &&
        skill.name.toLowerCase() === event.skillName.toLowerCase() &&
        skill.pluginId?.split('@')[0].toLowerCase() === event.pluginName?.toLowerCase()
    })

    if (pluginMatches.length > 0) {
      // 同一插件可能在多个 scope/注册点存在（如 project + user，或多个安装来源），
      // 日志里的 plugin:skill 字串只到插件名级别、不带 scope，无法确定实际调用的是
      // 哪份。优先归到当前启用的副本，避免把调用堆到禁用副本上造成"禁用卡有调用、
      // 启用卡无调用"的误导；若没有启用副本（插件当前全禁用），说明是历史启用时调
      // 用的，仍归到第一个匹配项，保留"曾经用过、现已禁用"的信息。
      const enabledMatches = pluginMatches.filter((skill) => skill.enabled)

      return enabledMatches[0] ?? pluginMatches[0]
    }
  }

  const directSourcePriority = event.platform === 'claude'
    ? ['claude-project', 'claude-global', 'agents-project', 'agents-global']
    : ['codex-project', 'codex-global', 'codex-system', 'agents-project', 'agents-global']

  for (const sourceType of directSourcePriority) {
    const directMatch = skills.find((skill) => {
      return skill.sourceType === sourceType &&
        skill.name.toLowerCase() === event.skillName.toLowerCase()
    })

    if (directMatch) {
      return directMatch
    }
  }

  const platformMatches = skills.filter((skill) => {
    return skill.sourceType === platformSource &&
      skill.name.toLowerCase() === event.skillName.toLowerCase()
  })

  return platformMatches.length === 1 ? platformMatches[0] : undefined
}

function parseClaudeSkillName(value: string): { skillName: string, pluginName?: string } {
  const separatorIndex = value.indexOf(':')

  if (separatorIndex <= 0 || separatorIndex === value.length - 1) {
    return { skillName: value }
  }

  return {
    pluginName: value.slice(0, separatorIndex),
    skillName: value.slice(separatorIndex + 1)
  }
}

function parseCodexPluginName(skillFilePath: string): string | undefined {
  // marker 用固定正斜杠，与 normalizedPath（已统一为 /）保持一致；
  // 不能用 join，Windows 下 join 会产出反斜杠导致 indexOf 永远失配。
  const marker = '.codex/plugins/cache/'
  const normalizedPath = skillFilePath.replaceAll('\\', '/')
  const markerIndex = normalizedPath.indexOf(marker)

  if (markerIndex === -1) {
    return undefined
  }

  const segments = normalizedPath.slice(markerIndex + marker.length).split('/')
  return segments[1]
}

function getTimestamp(value: unknown, fallbackMtime: number): string {
  if (typeof value === 'string' && !Number.isNaN(Date.parse(value))) {
    return new Date(value).toISOString()
  }

  return new Date(fallbackMtime).toISOString()
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}
