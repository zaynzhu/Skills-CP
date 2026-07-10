import { createReadStream, type Stats } from 'node:fs'
import { readdir, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename, extname, join } from 'node:path'
import { createInterface } from 'node:readline'
import { extractClaudeUsageEvents, type LogFile, type SkillUsageEvent } from './skillUsage'
import type { LiveSkillEvent } from '../../src/types/skill'

export const LOOKBACK_MINUTES = 10
export const SNAPSHOT_WINDOW_MINUTES = 10
export const RESCAN_INTERVAL_MS = 5000
const MILLISECONDS_PER_MINUTE = 60_000

type EventCallback = (event: LiveSkillEvent) => void

export interface ClaudeLiveMonitor {
  getRecentSnapshot: () => Promise<LiveSkillEvent[]>
  start: () => void
  stop: () => void
  tick: () => Promise<void>
  onEvent: (callback: EventCallback) => () => void
}

interface TrackedFile {
  path: string
  offset: number
  buf: Buffer
  mtimeMs: number
}

interface CreateMonitorInput {
  homeDir?: string
}

function toLiveEventFromUsage(event: SkillUsageEvent): LiveSkillEvent {
  return {
    platform: 'claude',
    skillName: event.skillName,
    pluginName: event.pluginName,
    sessionId: event.sessionId,
    timestamp: event.timestamp,
    invocationType: 'ai-skill'
  }
}

// Claude Code 内置斜杠命令白名单；不在此集合的斜杠命令视为 skill
const BUILTIN_COMMANDS = new Set([
  'fast', 'clear', 'compact', 'config', 'model', 'help', 'init', 'review',
  'cost', 'doctor', 'status', 'memory', 'agents', 'mcp', 'permissions',
  'hooks', 'output-style', 'terminal-setup', 'vim', 'bug', 'migrate-installer',
  'export', 'resume', 'exit', 'quit', 'login', 'logout', 'add-dir'
])

const COMMAND_NAME_PATTERN = /<command-name>\s*(\/[^\s<]+)\s*<\/command-name>/g

function splitPluginSkill(raw: string): { skillName: string, pluginName?: string } {
  const idx = raw.indexOf(':')
  if (idx <= 0 || idx === raw.length - 1) return { skillName: raw }
  return { pluginName: raw.slice(0, idx), skillName: raw.slice(idx + 1) }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function getLiveTimestamp(value: unknown, fallbackMtime: number): string {
  if (typeof value === 'string' && !Number.isNaN(Date.parse(value))) {
    return new Date(value).toISOString()
  }
  return new Date(fallbackMtime).toISOString()
}

export function extractClaudeSlashEvents(obj: unknown, file: LogFile): LiveSkillEvent[] {
  if (!isRecord(obj) || obj.type !== 'user' || !isRecord(obj.message)) return []
  const content = obj.message.content
  let text: string | null = null
  if (typeof content === 'string') {
    text = content
  } else if (Array.isArray(content)) {
    // 含 tool_result 的 user 消息不解析（避免把 tool_result 里的 command-name 误判为斜杠命令）
    if (content.some((b) => isRecord(b) && b.type === 'tool_result')) return []
    text = content
      .filter((b): b is { type: string, text: string } => isRecord(b) && b.type === 'text' && typeof b.text === 'string')
      .map((b) => b.text)
      .join('')
  }
  if (!text) return []

  const events: LiveSkillEvent[] = []
  const sessionId = typeof obj.sessionId === 'string' ? obj.sessionId : basename(file.path, '.jsonl')
  const timestamp = getLiveTimestamp(obj.timestamp, file.mtimeMs)
  for (const match of text.matchAll(COMMAND_NAME_PATTERN)) {
    const rawName = match[1].slice(1) // 去掉前导 /
    if (!rawName) continue
    const { skillName, pluginName } = splitPluginSkill(rawName)
    const invocationType = BUILTIN_COMMANDS.has(rawName) ? 'builtin-slash' : 'skill-slash'
    events.push({ platform: 'claude', skillName, pluginName, sessionId, timestamp, invocationType })
  }
  return events
}

// 统一解析 Claude 会话行：AI 调用 + 斜杠命令。Task 2 扩展斜杠部分。
export function extractClaudeLiveEvents(obj: unknown, file: LogFile): LiveSkillEvent[] {
  return [
    ...extractClaudeUsageEvents(obj, file).map(toLiveEventFromUsage),
    ...extractClaudeSlashEvents(obj, file)
  ]
}

export function createClaudeLiveMonitor(input: CreateMonitorInput = {}): ClaudeLiveMonitor {
  const homeDir = input.homeDir ?? homedir()
  const rootDir = join(homeDir, '.claude', 'projects')
  const callbacks = new Set<EventCallback>()
  const tracked = new Map<string, TrackedFile>()
  let timer: ReturnType<typeof setInterval> | null = null

  async function listRecentClaudeLogFiles(cutoffMs: number): Promise<LogFile[]> {
    const all = await listJsonlFiles(rootDir)
    const files: LogFile[] = []
    for (const path of all) {
      try {
        const s = await stat(path)
        if (s.mtimeMs >= cutoffMs) {
          files.push({ path, platform: 'claude', mtimeMs: s.mtimeMs, size: s.size })
        }
      } catch {
        // stat 失败跳过
      }
    }
    return files
  }

  async function readAllEvents(file: LogFile): Promise<LiveSkillEvent[]> {
    const events: LiveSkillEvent[] = []
    const lines = createInterface({ input: createReadStream(file.path), crlfDelay: Infinity })
    try {
      for await (const line of lines) {
        let parsed: unknown
        try { parsed = JSON.parse(line) } catch { continue }
        events.push(...extractClaudeLiveEvents(parsed, file))
      }
    } catch {
      return []
    }
    return events
  }

  async function getRecentSnapshot(): Promise<LiveSkillEvent[]> {
    const now = Date.now()
    const cutoff = now - LOOKBACK_MINUTES * MILLISECONDS_PER_MINUTE
    const windowCutoff = now - SNAPSHOT_WINDOW_MINUTES * MILLISECONDS_PER_MINUTE
    const files = await listRecentClaudeLogFiles(cutoff)
    const all: LiveSkillEvent[] = []
    for (const file of files) {
      all.push(...await readAllEvents(file))
      // snapshot 读到的当前 size 作为 tail 起点，避免重复推送历史
      tracked.set(file.path, { path: file.path, offset: file.size, buf: Buffer.alloc(0), mtimeMs: file.mtimeMs })
    }
    return all
      .filter((e) => Date.parse(e.timestamp) >= windowCutoff)
      .sort((a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp))
  }

  function emit(event: LiveSkillEvent) {
    for (const cb of callbacks) {
      try { cb(event) } catch { /* 单个回调出错不影响其他 */ }
    }
  }

  async function tailFile(trackedFile: TrackedFile): Promise<void> {
    let s: Stats
    try { s = await stat(trackedFile.path) } catch { return }
    if (s.size < trackedFile.offset) {
      // 文件被截断，重置起点
      trackedFile.offset = 0
      trackedFile.buf = Buffer.alloc(0)
    }
    if (s.size <= trackedFile.offset) return

    // chunks 在 Promise 外声明，data 回调通过闭包推入
    const chunks: Buffer[] = []
    try {
      await new Promise<void>((resolve, reject) => {
        const stream = createReadStream(trackedFile.path, { start: trackedFile.offset, end: s.size - 1 })
        stream.on('data', (c) => { chunks.push(c as Buffer) })
        stream.on('end', () => resolve())
        stream.on('error', reject)
      })
    } catch {
      // 读取失败跳过本次，不更新 offset，下个 tick 重试
      return
    }

    const combined = Buffer.concat([trackedFile.buf, Buffer.concat(chunks)])
    const lastNewline = combined.lastIndexOf(0x0a)
    let completeBytes: Buffer
    if (lastNewline === -1) {
      // 无换行符：尝试把 combined 当作一条完整事件解析，失败则保留为半行等待后续追加
      try { JSON.parse(combined.toString('utf8')) } catch {
        // 半行保留在 buf，但 offset 仍推进到 s.size，避免下个 tick 重复读取
        trackedFile.buf = combined
        trackedFile.offset = s.size
        return
      }
      completeBytes = combined
      trackedFile.buf = Buffer.alloc(0)
    } else {
      completeBytes = combined.subarray(0, lastNewline + 1)
      trackedFile.buf = combined.subarray(lastNewline + 1)
    }
    trackedFile.offset = s.size
    trackedFile.mtimeMs = s.mtimeMs

    const file: LogFile = { path: trackedFile.path, platform: 'claude', mtimeMs: s.mtimeMs, size: s.size }
    for (const line of completeBytes.toString('utf8').split('\n')) {
      const trimmed = line.replace(/\r$/, '')
      if (!trimmed) continue
      let parsed: unknown
      try { parsed = JSON.parse(trimmed) } catch { continue }
      for (const e of extractClaudeLiveEvents(parsed, file)) emit(e)
    }
  }

  async function tick(): Promise<void> {
    const now = Date.now()
    const cutoff = now - LOOKBACK_MINUTES * MILLISECONDS_PER_MINUTE
    const files = await listRecentClaudeLogFiles(cutoff)
    const seen = new Set<string>()
    for (const file of files) {
      seen.add(file.path)
      let t = tracked.get(file.path)
      if (!t) {
        // 新文件未被 snapshot 读过：以当前 size 为 tail 起点，只跟踪后续新增写入（避免回灌历史）
        t = { path: file.path, offset: file.size, buf: Buffer.alloc(0), mtimeMs: file.mtimeMs }
        tracked.set(file.path, t)
      } else {
        t.mtimeMs = file.mtimeMs
      }
      await tailFile(t)
    }
    for (const [path, t] of tracked) {
      if (!seen.has(path) || t.mtimeMs < cutoff) tracked.delete(path)
    }
  }

  function start(): void {
    if (timer) return
    timer = setInterval(() => { void tick() }, RESCAN_INTERVAL_MS)
  }

  function stop(): void {
    if (timer) { clearInterval(timer); timer = null }
    tracked.clear()
  }

  function onEvent(callback: EventCallback): () => void {
    callbacks.add(callback)
    return () => { callbacks.delete(callback) }
  }

  return { getRecentSnapshot, start, stop, tick, onEvent }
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

let singleton: ClaudeLiveMonitor | null = null
let refCount = 0

export function acquireLiveMonitor(): ClaudeLiveMonitor {
  if (!singleton) {
    singleton = createClaudeLiveMonitor()
    singleton.start()
  }
  refCount += 1
  return singleton
}

export function releaseLiveMonitor(): void {
  if (refCount > 0) refCount -= 1
  if (refCount === 0 && singleton) {
    singleton.stop()
    singleton = null
  }
}

export function __resetLiveMonitorSingletonForTest(): void {
  if (singleton) singleton.stop()
  singleton = null
  refCount = 0
}
