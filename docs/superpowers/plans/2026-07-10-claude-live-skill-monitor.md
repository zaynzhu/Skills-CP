# Claude 实时 Skill 调用监控 实现计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 在 Skills-CP 面板加一个"实时"视图，通过 SSE 近实时展示本机 Claude Code 会话刚触发的 skill 调用。

**Architecture:** 后端新增 `skillLiveUsage.ts`，周期 stat 轮询 `~/.claude/projects` 下最近 10 分钟活跃的 jsonl，增量 tail 新行并复用 `skillUsage.ts` 的 `extractClaudeUsageEvents` 解析 Skill 工具调用，通过 `GET /api/usage/live` 以 SSE 推送（连接时先回填 snapshot，后续推增量）。前端加视图切换，实时视图用 `EventSource` 接收并渲染列表。

**Tech Stack:** Node.js、Express、TypeScript、Vue 3、Vitest、普通 CSS、EventSource (浏览器原生)

## Global Constraints

- JavaScript / TypeScript 不使用分号，使用 2 空格缩进，变量 camelCase，常量 UPPER_SNAKE_CASE。
- 注释和界面文案使用中文，代码标识符使用英文。
- 后端错误用带 `statusCode` 的自定义 Error 或在路由内联映射 HTTP 状态。
- 跨平台：路径拼接用 `path.join`，分隔符正则用 `[\\/]`，绝对路径判定用 `path.isAbsolute`；不用 `fs.watch` 递归（Windows 不稳），用周期 stat 轮询。
- 后端实时端点不调用 `discoverSkillDirectories` / `scanSkillDirectories`，不触发 skill inventory 扫描。
- 共享类型放 `src/types/skill.ts`，后端可 import。
- 每 task 完成并验证后原子 commit，信息用 `type: 中文描述`。
- `~/.claude/projects` 通过 `os.homedir()` 解析，兼容 Windows 盘符路径。

## 复用契约说明

实时事件复用后端已有的 `SkillUsageEvent`（定义在 `server/services/skillUsage.ts`，字段：`platform / skillName / pluginName? / sourcePath? / sessionId / timestamp / evidence`）。Claude 事件 `platform === 'claude'`、`evidence === 'claude-skill-tool'`。前端用 `LiveSkillEvent` 类型接收（其结构是 `SkillUsageEvent` 的 Claude 子集，多余字段前端忽略）。

---

### Task 1: 导出 skillUsage.ts 的复用入口

**Files:**
- Modify: `server/services/skillUsage.ts`（`extractClaudeUsageEvents`、`LogFile`、`UsagePlatform` 三处加 `export`）

**Interfaces:**
- Produces: `export function extractClaudeUsageEvents(event: unknown, file: LogFile): SkillUsageEvent[]`
- Produces: `export interface LogFile { path: string; platform: UsagePlatform; mtimeMs: number; size: number }`
- Produces: `export type UsagePlatform = 'claude' | 'codex'`

- [ ] **Step 1: 给三处加 export 关键字**

在 `server/services/skillUsage.ts` 中：

第 15 行 `type UsagePlatform = 'claude' | 'codex'` 改为 `export type UsagePlatform = 'claude' | 'codex'`。

第 47-52 行 `interface LogFile { ... }` 改为 `export interface LogFile { ... }`。

第 246 行 `function extractClaudeUsageEvents(event: unknown, file: LogFile): SkillUsageEvent[]` 改为 `export function extractClaudeUsageEvents(event: unknown, file: LogFile): SkillUsageEvent[]`。

不改动任何函数体，只加 `export`。

- [ ] **Step 2: 类型校验**

Run: `npx tsc -p tsconfig.server.json --noEmit`
Expected: PASS（无错误，纯导出改动不影响类型）

- [ ] **Step 3: 回归测试**

Run: `npx vitest run server/services/skillUsage.test.ts`
Expected: PASS（现有行为不变）

- [ ] **Step 4: Commit**

```bash
git add server/services/skillUsage.ts
git commit -m "refactor: 导出 skillUsage 的解析入口供实时监控复用"
```

---

### Task 2: 实时监控服务 — snapshot 读取

**Files:**
- Create: `server/services/skillLiveUsage.ts`
- Create: `server/services/skillLiveUsage.test.ts`

**Interfaces:**
- Consumes: `extractClaudeUsageEvents(event, file: LogFile)` from `./skillUsage`；`SkillUsageEvent` from `./skillUsage`
- Produces: `createClaudeLiveMonitor({ homeDir? }): ClaudeLiveMonitor`
- Produces: `ClaudeLiveMonitor.getRecentSnapshot(): Promise<SkillUsageEvent[]>`（返回最近 `SNAPSHOT_WINDOW_MINUTES` 内、按时间倒序的事件）
- Produces: 常量 `LOOKBACK_MINUTES=10`、`SNAPSHOT_WINDOW_MINUTES=10`、`RESCAN_INTERVAL_MS=5000`

- [ ] **Step 1: 写 snapshot 测试**

`server/services/skillLiveUsage.test.ts`：

```ts
import { mkdtemp, mkdir, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { createClaudeLiveMonitor } from './skillLiveUsage'

function claudeEvent(skill: string, sessionId: string, timestamp: string) {
  return JSON.stringify({
    type: 'assistant',
    message: { content: [{ type: 'tool_use', name: 'Skill', input: { skill } }] },
    sessionId,
    timestamp
  })
}

describe('claude live monitor snapshot', () => {
  it('只返回窗口内事件并按时间倒序', async () => {
    const homeDir = await mkdtemp(join(tmpdir(), 'skills-cp-live-'))
    const sessionDir = join(homeDir, '.claude', 'projects', 'demo')
    await mkdir(sessionDir, { recursive: true })

    const now = Date.now()
    const insideNew = new Date(now - 60_000).toISOString()
    const insideOld = new Date(now - 5 * 60_000).toISOString()
    const outside = new Date(now - 30 * 60_000).toISOString()

    await writeFile(join(sessionDir, 'a.jsonl'), [
      claudeEvent('neat-freak', 's-a', outside),
      claudeEvent('writing-plans', 's-a', insideOld),
      claudeEvent('brainstorming', 's-a', insideNew)
    ].join('\n'))

    const monitor = createClaudeLiveMonitor({ homeDir })
    const events = await monitor.getRecentSnapshot()

    expect(events.map((e) => e.skillName)).toEqual(['brainstorming', 'writing-plans'])
    expect(events.every((e) => e.platform === 'claude')).toBe(true)
  })

  it('目录不存在时返回空数组', async () => {
    const homeDir = await mkdtemp(join(tmpdir(), 'skills-cp-live-'))
    const monitor = createClaudeLiveMonitor({ homeDir })
    const events = await monitor.getRecentSnapshot()
    expect(events).toEqual([])
  })
})
```

- [ ] **Step 2: 运行测试确认失败**

Run: `npx vitest run server/services/skillLiveUsage.test.ts`
Expected: FAIL，`createClaudeLiveMonitor` 未定义。

- [ ] **Step 3: 实现 snapshot**

`server/services/skillLiveUsage.ts`：

```ts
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
```

- [ ] **Step 4: 运行测试确认通过**

Run: `npx vitest run server/services/skillLiveUsage.test.ts`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add server/services/skillLiveUsage.ts server/services/skillLiveUsage.test.ts
git commit -m "feat: 实时监控服务 snapshot 读取"
```

---

### Task 3: 实时监控服务 — tail 增量与事件推送

**Files:**
- Modify: `server/services/skillLiveUsage.ts`
- Modify: `server/services/skillLiveUsage.test.ts`

**Interfaces:**
- Consumes: `extractClaudeUsageEvents`、`SkillUsageEvent`
- Produces: `ClaudeLiveMonitor.start()` — 启动 `setInterval(tick, RESCAN_INTERVAL_MS)`
- Produces: `ClaudeLiveMonitor.stop()` — 清 interval、清追踪状态
- Produces: `ClaudeLiveMonitor.tick()` — 单次重扫 + tail（导出供测试直接调用）
- Produces: `ClaudeLiveMonitor.onEvent(cb): () => void` — 注册回调，返回注销函数

- [ ] **Step 1: 写 tail 增量测试**

追加到 `server/services/skillLiveUsage.test.ts`：

```ts
import { writeFile } from 'node:fs/promises'

describe('claude live monitor tail', () => {
  it('追加新 Skill 事件后 tick 推送回调', async () => {
    const homeDir = await mkdtemp(join(tmpdir(), 'skills-cp-live-'))
    const sessionDir = join(homeDir, '.claude', 'projects', 'demo')
    await mkdir(sessionDir, { recursive: true })
    const filePath = join(sessionDir, 'a.jsonl')
    await writeFile(filePath, claudeEvent('neat-freak', 's-a', new Date().toISOString()))

    const monitor = createClaudeLiveMonitor({ homeDir })
    await monitor.getRecentSnapshot() // 建立 tail 起点

    const received: string[] = []
    monitor.onEvent((e) => received.push(e.skillName))

    await writeFile(filePath, claudeEvent('brainstorming', 's-a', new Date().toISOString()), { flag: 'a' })
    await monitor.tick()

    expect(received).toEqual(['brainstorming'])
  })

  it('跨 tick 的半行不丢', async () => {
    const homeDir = await mkdtemp(join(tmpdir(), 'skills-cp-live-'))
    const sessionDir = join(homeDir, '.claude', 'projects', 'demo')
    await mkdir(sessionDir, { recursive: true })
    const filePath = join(sessionDir, 'a.jsonl')
    await writeFile(filePath, claudeEvent('neat-freak', 's-a', new Date().toISOString()))

    const monitor = createClaudeLiveMonitor({ homeDir })
    await monitor.getRecentSnapshot()
    const received: string[] = []
    monitor.onEvent((e) => received.push(e.skillName))

    const full = claudeEvent('writing-plans', 's-a', new Date().toISOString())
    await writeFile(filePath, full.slice(0, 20), { flag: 'a' })
    await monitor.tick()
    expect(received).toEqual([])
    await writeFile(filePath, full.slice(20) + '\n', { flag: 'a' })
    await monitor.tick()
    expect(received).toEqual(['writing-plans'])
  })

  it('新出现的活跃文件 tick 后被纳入', async () => {
    const homeDir = await mkdtemp(join(tmpdir(), 'skills-cp-live-'))
    const sessionDir = join(homeDir, '.claude', 'projects', 'demo')
    await mkdir(sessionDir, { recursive: true })

    const monitor = createClaudeLiveMonitor({ homeDir })
    await monitor.getRecentSnapshot()
    const received: string[] = []
    monitor.onEvent((e) => received.push(e.skillName))

    await writeFile(join(sessionDir, 'b.jsonl'), claudeEvent('grilling', 's-b', new Date().toISOString()))
    await monitor.tick()
    expect(received).toEqual(['grilling'])
  })
})
```

注意：snapshot 建立起点时记录的 offset 是当前文件 size，因此 snapshot 已读的历史不会在 tail 中重复推送。

- [ ] **Step 2: 运行测试确认失败**

Run: `npx vitest run server/services/skillLiveUsage.test.ts`
Expected: FAIL（start/tick/onEvent 仍是 noop）

- [ ] **Step 3: 实现 tail/tick/onEvent**

替换 `server/services/skillLiveUsage.ts` 中 `createClaudeLiveMonitor` 的实现，补上追踪状态与真实 start/stop/tick/onEvent。完整文件如下（覆盖 Task 2 的占位实现）：

```ts
import { createReadStream, type Stats } from 'node:fs'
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

interface TrackedFile {
  path: string
  offset: number
  buf: Buffer
  mtimeMs: number
}

interface CreateMonitorInput {
  homeDir?: string
}

export function createClaudeLiveMonitor(input: CreateMonitorInput = {}): ClaudeLiveMonitor {
  const homeDir = input.homeDir ?? homedir()
  const rootDir = join(homeDir, '.claude', 'projects')
  const callbacks = new Set<EventCallback>()
  const tracked = new Map<string, TrackedFile>()
  let timer: ReturnType<typeof setInterval> | null = null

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
      // snapshot 读到的当前 size 作为 tail 起点，避免重复推送历史
      tracked.set(file.path, { path: file.path, offset: file.size, buf: Buffer.alloc(0), mtimeMs: file.mtimeMs })
    }
    return all
      .filter((e) => Date.parse(e.timestamp) >= windowCutoff)
      .sort((a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp))
  }

  function emit(event: SkillUsageEvent) {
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
    await new Promise<void>((resolve, reject) => {
      const stream = createReadStream(trackedFile.path, { start: trackedFile.offset, end: s.size - 1 })
      const chunks: Buffer[] = []
      stream.on('data', (c: Buffer) => chunks.push(c))
      stream.on('end', () => resolve())
      stream.on('error', reject)
    }).catch(() => {
      // 读取失败：本次跳过，不更新 offset，下个 tick 重试
    }).then(() => {})

    const combined = Buffer.concat([trackedFile.buf, Buffer.concat(chunks)])
    const lastNewline = combined.lastIndexOf(0x0a)
    if (lastNewline === -1) {
      trackedFile.buf = combined
      return
    }
    const completeBytes = combined.subarray(0, lastNewline + 1)
    trackedFile.buf = combined.subarray(lastNewline + 1)
    trackedFile.offset = s.size
    trackedFile.mtimeMs = s.mtimeMs

    const file: LogFile = { path: trackedFile.path, platform: 'claude', mtimeMs: s.mtimeMs, size: s.size }
    for (const line of completeBytes.toString('utf8').split('\n')) {
      const trimmed = line.replace(/\r$/, '')
      if (!trimmed) continue
      let parsed: unknown
      try { parsed = JSON.parse(trimmed) } catch { continue }
      for (const e of extractClaudeUsageEvents(parsed, file)) emit(e)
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
```

注意：`chunks` 在 Promise 链外声明会闭包捕获——上面 `tailFile` 的 Promise 写法存在作用域问题，`chunks` 定义在 Promise 内部才正确。修正 `tailFile` 的读取段为：

```ts
  async function tailFile(trackedFile: TrackedFile): Promise<void> {
    let s: Stats
    try { s = await stat(trackedFile.path) } catch { return }
    if (s.size < trackedFile.offset) {
      trackedFile.offset = 0
      trackedFile.buf = Buffer.alloc(0)
    }
    if (s.size <= trackedFile.offset) return

    const chunks: Buffer[] = []
    try {
      await new Promise<void>((resolve, reject) => {
        const stream = createReadStream(trackedFile.path, { start: trackedFile.offset, end: s.size - 1 })
        stream.on('data', (c: Buffer) => chunks.push(c))
        stream.on('end', () => resolve())
        stream.on('error', reject)
      })
    } catch {
      return // 读取失败跳过本次，下个 tick 重试
    }

    const combined = Buffer.concat([trackedFile.buf, Buffer.concat(chunks)])
    const lastNewline = combined.lastIndexOf(0x0a)
    if (lastNewline === -1) {
      trackedFile.buf = combined
      return
    }
    const completeBytes = combined.subarray(0, lastNewline + 1)
    trackedFile.buf = combined.subarray(lastNewline + 1)
    trackedFile.offset = s.size
    trackedFile.mtimeMs = s.mtimeMs

    const file: LogFile = { path: trackedFile.path, platform: 'claude', mtimeMs: s.mtimeMs, size: s.size }
    for (const line of completeBytes.toString('utf8').split('\n')) {
      const trimmed = line.replace(/\r$/, '')
      if (!trimmed) continue
      let parsed: unknown
      try { parsed = JSON.parse(trimmed) } catch { continue }
      for (const e of extractClaudeUsageEvents(parsed, file)) emit(e)
    }
  }
```

实现时以这段修正版为准（Task 2 文件中的 tailFile 同样用此版）。

- [ ] **Step 4: 运行测试确认通过**

Run: `npx vitest run server/services/skillLiveUsage.test.ts`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add server/services/skillLiveUsage.ts server/services/skillLiveUsage.test.ts
git commit -m "feat: 实时监控增量 tail 与事件推送"
```

---

### Task 4: 模块单例与引用计数

**Files:**
- Modify: `server/services/skillLiveUsage.ts`
- Modify: `server/services/skillLiveUsage.test.ts`

**Interfaces:**
- Produces: `acquireLiveMonitor(): ClaudeLiveMonitor` — refcount++，首个连接 start，返回单例
- Produces: `releaseLiveMonitor(): void` — refcount--，归 0 则 stop

- [ ] **Step 1: 写 refcount 测试**

追加到 `server/services/skillLiveUsage.test.ts`：

```ts
import { acquireLiveMonitor, releaseLiveMonitor, __resetLiveMonitorSingletonForTest } from './skillLiveUsage'

describe('claude live monitor singleton refcount', () => {
  it('首个 acquire 启动，最后一个 release 停止', async () => {
    __resetLiveMonitorSingletonForTest()
    const homeDir = await mkdtemp(join(tmpdir(), 'skills-cp-live-'))
    // 单例默认用真实 homedir，这里仅验证 acquire/release 不抛错且可重复调用
    const m1 = acquireLiveMonitor()
    const m2 = acquireLiveMonitor()
    expect(m1).toBe(m2)
    releaseLiveMonitor()
    releaseLiveMonitor()
    expect(() => releaseLiveMonitor()).not.toThrow() // 不会负数
  })
})
```

说明：单例使用真实 `~/.claude/projects`，测试只验证单例与 refcount 语义，不依赖具体目录内容。`__resetLiveMonitorSingletonForTest` 仅供测试重置模块级单例状态。

- [ ] **Step 2: 运行测试确认失败**

Run: `npx vitest run server/services/skillLiveUsage.test.ts`
Expected: FAIL（acquireLiveMonitor 未定义）

- [ ] **Step 3: 实现单例**

在 `server/services/skillLiveUsage.ts` 末尾追加：

```ts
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
```

- [ ] **Step 4: 运行测试确认通过**

Run: `npx vitest run server/services/skillLiveUsage.test.ts`
Expected: PASS

- [ ] **Step 5: 全量回归**

Run: `npm run test`
Expected: PASS（所有后端测试）

- [ ] **Step 6: Commit**

```bash
git add server/services/skillLiveUsage.ts server/services/skillLiveUsage.test.ts
git commit -m "feat: 实时监控单例与引用计数"
```

---

### Task 5: SSE 路由 GET /api/usage/live

**Files:**
- Modify: `server/index.ts`（在 `app.listen` 之前插入路由）
- Modify: `server/index.ts` 顶部 import 块新增 `acquireLiveMonitor, releaseLiveMonitor`

**Interfaces:**
- Consumes: `acquireLiveMonitor()` / `releaseLiveMonitor()` from `./services/skillLiveUsage`
- Produces: `GET /api/usage/live` — SSE 流，`snapshot` 帧后接 `skill-event` 帧

- [ ] **Step 1: 加 import**

在 `server/index.ts` 第 13 行 `import { buildSkillUsageStats, scanSkillUsage } from './services/skillUsage'` 之后新增一行：

```ts
import { acquireLiveMonitor, releaseLiveMonitor } from './services/skillLiveUsage'
```

- [ ] **Step 2: 加路由**

在 `app.listen(PORT, HOST, ...)` 之前插入：

```ts
app.get('/api/usage/live', async (request, response) => {
  response.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no'
  })
  response.write(': connected\n\n')

  const monitor = acquireLiveMonitor()
  let unsubscribe = () => {}

  try {
    const snapshot = await monitor.getRecentSnapshot()
    response.write(`event: snapshot\ndata: ${JSON.stringify({ events: snapshot })}\n\n`)
  } catch (error) {
    console.error('实时 skill snapshot 失败', error)
    response.write(`event: error\ndata: ${JSON.stringify({ message: 'snapshot 失败' })}\n\n`)
  }

  unsubscribe = monitor.onEvent((event) => {
    response.write(`event: skill-event\ndata: ${JSON.stringify(event)}\n\n`)
  })

  request.on('close', () => {
    unsubscribe()
    releaseLiveMonitor()
  })
})
```

- [ ] **Step 3: 类型校验**

Run: `npx tsc -p tsconfig.server.json --noEmit`
Expected: PASS

- [ ] **Step 4: 全量回归**

Run: `npm run test`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add server/index.ts
git commit -m "feat: 添加实时 skill 调用 SSE 端点"
```

---

### Task 6: 前端类型与 EventSource 封装

**Files:**
- Modify: `src/types/skill.ts`（新增 `LiveSkillEvent`）
- Modify: `src/services/skillsApi.ts`（新增 `openLiveUsageStream`）

**Interfaces:**
- Produces: `LiveSkillEvent`（前端接收契约，Claude 子集）
- Produces: `openLiveUsageStream(handlers): () => void` — 打开 EventSource，返回 close 函数

- [ ] **Step 1: 加类型**

在 `src/types/skill.ts` 的 `SkillUsageSummary` 接口之后新增：

```ts
export interface LiveSkillEvent {
  platform: 'claude'
  skillName: string
  pluginName?: string
  sessionId: string
  timestamp: string
  evidence: 'claude-skill-tool'
}
```

- [ ] **Step 2: 加 EventSource 封装**

在 `src/services/skillsApi.ts` 末尾追加（文件顶部 import 区已 import `SkillUsageSummary`，这里需补 `LiveSkillEvent`）：

先在文件顶部 import 块中，把 `SkillUsageSummary` 那行扩展为同时 import `LiveSkillEvent`（若已 import 类型，追加即可）：

```ts
import type {
  // ...existing...
  LiveSkillEvent
} from '../types/skill'
```

实际：找到现有 `import type { SkillUsageStats, SkillUsageSummary } from '../types/skill'`（第 5-6 行附近），改为：

```ts
import type { LiveSkillEvent, SkillUsageStats, SkillUsageSummary } from '../types/skill'
```

在文件末尾追加：

```ts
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
```

- [ ] **Step 3: 类型校验（全量）**

Run: `npx vue-tsc -b --noEmit`
Expected: PASS

- [ ] **Step 4: Commit**

```bash
git add src/types/skill.ts src/services/skillsApi.ts
git commit -m "feat: 前端实时事件类型与 EventSource 封装"
```

---

### Task 7: 前端实时视图与视图切换

**Files:**
- Modify: `src/App.vue`（script setup 加状态与逻辑、template 加视图切换与实时面板）
- Modify: `src/style.css`（加实时面板样式）

**Interfaces:**
- Consumes: `openLiveUsageStream` from `./services/skillsApi`
- Consumes: `LiveSkillEvent` from `./types/skill`
- Produces: 顶层视图切换（"管理" / "实时"），实时视图打开 EventSource、管理视图关闭

- [ ] **Step 1: 加 script 状态与逻辑**

在 `src/App.vue` `<script setup>` 中：

(a) 顶部 import 区，`./services/skillsApi` 的 import 块追加 `openLiveUsageStream`；`./types/skill` 的 import 块追加 `LiveSkillEvent`。

(b) 在 `usageRequestId` 变量声明（约第 54 行）之后新增：

```ts
const activeView = ref<'manage' | 'live'>('manage')
const liveEvents = ref<LiveSkillEvent[]>([])
const liveState = ref<'idle' | 'connecting' | 'connected' | 'error'>('idle')
let liveClose: (() => void) | null = null

const MAX_LIVE_EVENTS = 100

function formatLiveTime(timestamp: string): string {
  const date = new Date(timestamp)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
}

function shortSessionId(sessionId: string): string {
  return sessionId.length > 8 ? sessionId.slice(-8) : sessionId
}

function startLiveStream() {
  if (liveClose) return
  liveState.value = 'connecting'
  liveClose = openLiveUsageStream({
    onSnapshot: (events) => {
      liveEvents.value = events.slice(0, MAX_LIVE_EVENTS)
      liveState.value = 'connected'
    },
    onEvent: (event) => {
      liveEvents.value = [event, ...liveEvents.value].slice(0, MAX_LIVE_EVENTS)
      liveState.value = 'connected'
    },
    onError: () => {
      liveState.value = 'error'
    }
  })
}

function stopLiveStream() {
  if (liveClose) {
    liveClose()
    liveClose = null
  }
  liveState.value = 'idle'
}

watch(activeView, (view) => {
  if (view === 'live') startLiveStream()
  else stopLiveStream()
})
```

(c) 在 `onBeforeUnmount` 回调中追加 `stopLiveStream()`：

```ts
onBeforeUnmount(() => {
  window.clearTimeout(saveNoticeTimer)
  editorInstance.value?.dispose()
  stopLiveStream()
})
```

- [ ] **Step 2: 加视图切换与实时面板 template**

在 `src/App.vue` template 中，`<header class="topbar">` 的 `<section class="brand">` 之后、`<form class="trigger-box">` 之前插入视图切换：

```html
<nav class="view-switch" aria-label="主视图切换">
  <button
    type="button"
    :class="{ active: activeView === 'manage' }"
    @click="activeView = 'manage'"
  >
    管理
  </button>
  <button
    type="button"
    :class="{ active: activeView === 'live' }"
    @click="activeView = 'live'"
  >
    实时
  </button>
</nav>
```

把现有 `<section class="workspace">`（约第 543 行）整个用 `v-if="activeView === 'manage'"` 包裹：

```html
<section v-if="activeView === 'manage'" class="workspace">
  ...现有内容不变...
</section>
```

在 `</section>`（workspace 结束）之后追加实时视图：

```html
<section v-if="activeView === 'live'" class="live-view">
  <div class="panel-heading">
    <div>
      <p class="eyebrow">实时 · 最近 10 分钟活跃会话</p>
      <h2>实时 Skill 调用</h2>
    </div>
    <span class="live-status" :class="liveState">{{ liveStatusLabel }}</span>
  </div>

  <p v-if="liveEvents.length === 0" class="inventory-empty">
    {{ liveState === 'connected' ? '暂无活跃 Claude 会话的 Skill 调用' : '正在连接实时流…' }}
  </p>

  <ul v-else class="live-list">
    <li v-for="(event, index) in liveEvents" :key="`${event.sessionId}-${event.timestamp}-${index}`" class="live-item">
      <span class="live-time">{{ formatLiveTime(event.timestamp) }}</span>
      <span class="live-skill">{{ event.skillName }}</span>
      <span v-if="event.pluginName" class="live-plugin">{{ event.pluginName }}</span>
      <span class="live-session">{{ shortSessionId(event.sessionId) }}</span>
    </li>
  </ul>
</section>
```

在 script setup 中补 `liveStatusLabel` computed（放在上面 watch 之前或之后均可）：

```ts
const liveStatusLabel = computed(() => {
  switch (liveState.value) {
    case 'connecting': return '连接中'
    case 'connected': return '已连接'
    case 'error': return '连接异常，重试中'
    default: return '未连接'
  }
})
```

- [ ] **Step 3: 加 CSS**

在 `src/style.css` 末尾追加：

```css
.view-switch {
  display: inline-flex;
  gap: 4px;
  padding: 4px;
  background: var(--surface);
  border: 1px solid var(--line);
  border-radius: 10px;
}

.view-switch button {
  padding: 6px 14px;
  border: none;
  border-radius: 7px;
  background: transparent;
  color: var(--muted);
  font: inherit;
}

.view-switch button.active {
  background: var(--accent-soft);
  color: var(--accent-strong);
}

.live-view {
  padding: 20px 24px;
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.live-view .panel-heading {
  display: flex;
  justify-content: space-between;
  align-items: center;
}

.live-status {
  font-size: 13px;
  color: var(--muted);
  padding: 4px 10px;
  border-radius: 999px;
  border: 1px solid var(--line);
}

.live-status.connected { color: var(--codex); border-color: var(--codex-soft); }
.live-status.error { color: var(--danger); border-color: var(--danger-soft); }

.live-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.live-item {
  display: grid;
  grid-template-columns: 70px 1fr auto auto;
  gap: 12px;
  align-items: center;
  padding: 10px 14px;
  background: var(--surface);
  border: 1px solid var(--line);
  border-radius: 10px;
  font-size: 14px;
}

.live-time {
  font-family: var(--mono);
  color: var(--soft);
  font-size: 12px;
}

.live-skill {
  color: var(--ink);
  font-weight: 600;
}

.live-plugin {
  font-size: 12px;
  color: var(--accent-strong);
  background: var(--accent-soft);
  padding: 2px 8px;
  border-radius: 6px;
}

.live-session {
  font-family: var(--mono);
  font-size: 12px;
  color: var(--muted);
}
```

- [ ] **Step 4: 类型校验**

Run: `npx vue-tsc -b --noEmit`
Expected: PASS

- [ ] **Step 5: 构建校验**

Run: `npm run build`
Expected: PASS（vue-tsc + vite build 通过）

- [ ] **Step 6: Commit**

```bash
git add src/App.vue src/style.css
git commit -m "feat: 前端实时 Skill 调用视图与视图切换"
```

---

### Task 8: 运行时验证 SSE 透传

**Files:** 无（仅运行时验证，不产代码）

**Interfaces:** 无

- [ ] **Step 1: 重启前后端**

用 `/restart-dev-nohup` 重启前后端开发服务器，确认 22000 / 22001 监听。

- [ ] **Step 2: 浏览器连接实时视图**

打开 http://127.0.0.1:22000 ，切换到"实时"视图，确认状态变为"已连接"且不报错。

- [ ] **Step 3: 触发一次真实 Skill 调用**

在另一个 Claude Code 会话里触发任意 Skill（例如 `/restart-dev` 或其他 skill 调用），回到浏览器实时视图，确认秒级出现对应事件条目（时间·skill 名·会话短 ID）。

- [ ] **Step 4: 验证 snapshot 回填**

刷新实时视图，确认打开瞬间显示最近 10 分钟内已发生的 Skill 调用历史。

- [ ] **Step 5: 验证重连**

停掉后端再重启，确认前端状态短暂"连接异常"后自动重连回"已连接"（EventSource 原生重连）。

- [ ] **Step 6: 记录结果**

在 spec 文件 `docs/superpowers/specs/2026-07-10-claude-live-skill-monitor-design.md` 的"风险与未验证项"一节，把"vite proxy 缓冲"这条标注为已验证（或若仍有问题，记录现象并调整 proxy 配置）。Commit：

```bash
git add docs/superpowers/specs/2026-07-10-claude-live-skill-monitor-design.md
git commit -m "docs: 标注实时 SSE 透传已验证"
```

---

## Self-Review

**1. Spec 覆盖：**
- 监控范围（所有近期活动会话）→ Task 2/3 `listRecentClaudeLogFiles` + `tick` 重扫 ✓
- 独立标签页 → Task 7 `activeView` 视图切换 ✓
- 回填近期历史再续推 → Task 5 snapshot 帧 + skill-event 帧 ✓
- SSE 传输 → Task 5 ✓
- 行边界 → Task 3 半行测试 + buf 机制 ✓
- 活跃窗口退出 → Task 3 `tick` 移出逻辑（测试覆盖由 Task 3 的"新文件发现"间接验证；窗口退出在 tick 实现 `t.mtimeMs < cutoff` 移除）
- 多连接 refcount → Task 4 ✓
- 错误处理（目录不存在/读失败/截断/断开/重连）→ Task 2/3/5 ✓
- 测试 7 项 → Task 2/3/4 ✓
- 跨平台 → Global Constraints + 实现（path.join、无 fs.watch）✓
- 运行时验证 → Task 8 ✓

**2. 占位符扫描：** 无 TBD/TODO；Task 3 的 tailFile 给了完整修正版代码并明确"以此为准"。

**3. 类型一致性：** `ClaudeLiveMonitor` 接口（getRecentSnapshot/start/stop/tick/onEvent）在 Task 2/3/4 引用一致；`LiveSkillEvent` 在 Task 6/7 一致；`openLiveUsageStream` 签名 Task 6 定义、Task 7 调用一致。

---

## Execution Handoff

Plan complete and saved to `docs/superpowers/plans/2026-07-10-claude-live-skill-monitor.md`. Two execution options:

**1. Subagent-Driven (recommended)** - 每个 task 派发新 subagent，task 间评审，迭代快
**2. Inline Execution** - 在本会话用 executing-plans 批量执行，带检查点评审

Which approach?