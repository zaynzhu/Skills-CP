import { createReadStream } from 'node:fs'
import { readdir, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { extname, join } from 'node:path'
import { createInterface } from 'node:readline'
import { extractClaudeUsageEvents, type LogFile, type SkillUsageEvent } from './skillUsage'

export const LOOKBACK_MINUTES = 10
export const SNAPSHOT_WINDOW_MINUTES = 10
export const RESCAN_INTERVAL_MS = 5000
const MILLISECONDS_PER_MINUTE = 60_000

type EventCallback = (event: SkillUsageEvent) => void

export interface ClaudeLiveMonitor {
  getRecentSnapshot: () => Promise<SkillUsageEvent[]>
  start: () => void
  stop: () => void
  tick: () => Promise<void>
  onEvent: (callback: EventCallback) => () => void
}

interface CreateMonitorInput {
  homeDir?: string
}

export function createClaudeLiveMonitor(input: CreateMonitorInput = {}): ClaudeLiveMonitor {
  const homeDir = input.homeDir ?? homedir()
  const rootDir = join(homeDir, '.claude', 'projects')

  async function listRecentClaudeLogFiles(cutoffMs: number): Promise<LogFile[]> {
    const all = await listJsonlFiles(rootDir)
    const results = await Promise.all(all.map(async (path) => {
      try {
        const s = await stat(path)
        return { path, platform: 'claude' as const, mtimeMs: s.mtimeMs, size: s.size }
      } catch {
        return null
      }
    }))
    return results.filter((f): f is LogFile => f !== null && f.mtimeMs >= cutoffMs)
  }

  async function readAllEvents(file: LogFile): Promise<SkillUsageEvent[]> {
    const events: SkillUsageEvent[] = []
    const lines = createInterface({ input: createReadStream(file.path), crlfDelay: Infinity })
    try {
      for await (const line of lines) {
        let parsed: unknown
        try { parsed = JSON.parse(line) } catch { continue }
        events.push(...extractClaudeUsageEvents(parsed, file))
      }
    } catch {
      return []
    }
    return events
  }

  async function getRecentSnapshot(): Promise<SkillUsageEvent[]> {
    const now = Date.now()
    const cutoff = now - LOOKBACK_MINUTES * MILLISECONDS_PER_MINUTE
    const windowCutoff = now - SNAPSHOT_WINDOW_MINUTES * MILLISECONDS_PER_MINUTE
    const files = await listRecentClaudeLogFiles(cutoff)
    const all: SkillUsageEvent[] = []
    for (const file of files) {
      all.push(...await readAllEvents(file))
    }
    return all
      .filter((e) => Date.parse(e.timestamp) >= windowCutoff)
      .sort((a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp))
  }

  // start/stop/tick/onEvent 在 Task 3 实现
  function noop() {}
  return {
    getRecentSnapshot,
    start: noop,
    stop: noop,
    tick: async () => {},
    onEvent: () => noop
  }
}

async function listJsonlFiles(rootPath: string): Promise<string[]> {
  try {
    const entries = await readdir(rootPath, { withFileTypes: true })
    const nested = await Promise.all(entries.map(async (entry) => {
      const entryPath = join(rootPath, entry.name)
      if (entry.isDirectory()) return listJsonlFiles(entryPath)
      return entry.isFile() && extname(entry.name) === '.jsonl' ? [entryPath] : []
    }))
    return nested.flat()
  } catch {
    return []
  }
}