# 实时 Skill 监控：纳入斜杠命令 实现计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 把用户斜杠命令纳入实时视图，与 AI 主动调用区分（ai-skill / skill-slash / builtin-slash）。

**Architecture:** 实时事件类型从 `SkillUsageEvent` 切到 `LiveSkillEvent`（加 `invocationType`，去 `evidence`）。新增斜杠命令解析，靠内置命令白名单判定 skill/builtin。`extractClaudeLiveEvents` 统一解析 AI 调用 + 斜杠命令，snapshot 与 tail 都改调它。前端按 `invocationType` 显示彩色文字标签。

**Tech Stack:** Node.js、TypeScript、Express、Vue 3、Vitest、普通 CSS

## Global Constraints

- JS/TS 不使用分号，2 空格缩进，变量 camelCase，常量 UPPER_SNAKE_CASE。
- 注释和界面文案使用中文，代码标识符使用英文。
- 实时端点不调用 `discoverSkillDirectories` / `scanSkillDirectories`（保持不耦合 inventory）。
- 共享类型放 `src/types/skill.ts`，后端可 import。
- 不改 `server/services/skillUsage.ts` 的 `SkillUsageEvent` 类型或批处理逻辑（实时与批理解耦）。
- 跨平台：沿用现有 `path.join` / `os.homedir()` 约定。
- 每 task 完成并验证后原子 commit，信息用 `type: 中文描述`。

## 复用契约

`extractClaudeUsageEvents(obj, file)` 返回 `SkillUsageEvent[]`（AI 调用，platform 恒 `'claude'`）。`LiveSkillEvent` 定义在 `src/types/skill.ts`。后端 `skillLiveUsage.ts` 同时 import 两者。

---

### Task 1: 实时事件类型切到 LiveSkillEvent（含 invocationType）

**Files:**
- Modify: `src/types/skill.ts`（`LiveSkillEvent` 加 `invocationType`、去 `evidence`）
- Modify: `server/services/skillLiveUsage.ts`（import `LiveSkillEvent`，类型与解析切到 `LiveSkillEvent`，引入 `extractClaudeLiveEvents` 暂只映射 AI 调用）
- Modify: `server/services/skillLiveUsage.test.ts`（若断言 `evidence` 则调整；当前测试未断言 `evidence`，预期无需改）

**Interfaces:**
- Consumes: `extractClaudeUsageEvents(obj, file: LogFile): SkillUsageEvent[]` from `./skillUsage`
- Produces: `LiveSkillEvent`（`src/types/skill.ts`，含 `invocationType: 'ai-skill' | 'skill-slash' | 'builtin-slash'`）
- Produces: `extractClaudeLiveEvents(obj: unknown, file: LogFile): LiveSkillEvent[]`（导出，本 task 只映射 AI 调用 → `invocationType: 'ai-skill'`）

- [ ] **Step 1: 改 LiveSkillEvent 类型**

在 `src/types/skill.ts` 中，把现有 `LiveSkillEvent`：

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

改为：

```ts
export interface LiveSkillEvent {
  platform: 'claude'
  skillName: string
  pluginName?: string
  sessionId: string
  timestamp: string
  invocationType: 'ai-skill' | 'skill-slash' | 'builtin-slash'
}
```

- [ ] **Step 2: skillLiveUsage.ts 切到 LiveSkillEvent**

修改 `server/services/skillLiveUsage.ts`：

(a) import 行（第 6 行）改为同时引入 `LiveSkillEvent`：

```ts
import { extractClaudeUsageEvents, type LogFile, type SkillUsageEvent } from './skillUsage'
import type { LiveSkillEvent } from '../../src/types/skill'
```

(b) `EventCallback` 类型（第 13 行）改为：

```ts
type EventCallback = (event: LiveSkillEvent) => void
```

(c) `ClaudeLiveMonitor` 接口（第 15-21 行）`getRecentSnapshot` 返回类型改为 `Promise<LiveSkillEvent[]>`：

```ts
export interface ClaudeLiveMonitor {
  getRecentSnapshot: () => Promise<LiveSkillEvent[]>
  start: () => void
  stop: () => void
  tick: () => Promise<void>
  onEvent: (callback: EventCallback) => void
}
```

(d) 在 `createClaudeLiveMonitor` 之前（`CreateMonitorInput` 接口之后），新增导出的统一解析函数与映射助手：

```ts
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

// 统一解析 Claude 会话行：AI 调用 + 斜杠命令。Task 2 扩展斜杠部分。
export function extractClaudeLiveEvents(obj: unknown, file: LogFile): LiveSkillEvent[] {
  return extractClaudeUsageEvents(obj, file).map(toLiveEventFromUsage)
}
```

(e) `readAllEvents`（第 57-70 行）返回类型与解析改：

```ts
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
```

(f) `getRecentSnapshot`（第 72-86 行）内 `all` 类型改 `LiveSkillEvent[]`（其余不变）：

```ts
  async function getRecentSnapshot(): Promise<LiveSkillEvent[]> {
    const now = Date.now()
    const cutoff = now - LOOKBACK_MINUTES * MILLISECONDS_PER_MINUTE
    const windowCutoff = now - SNAPSHOT_WINDOW_MINUTES * MILLISECONDS_PER_MINUTE
    const files = await listRecentClaudeLogFiles(cutoff)
    const all: LiveSkillEvent[] = []
    for (const file of files) {
      all.push(...await readAllEvents(file))
      tracked.set(file.path, { path: file.path, offset: file.size, buf: Buffer.alloc(0), mtimeMs: file.mtimeMs })
    }
    return all
      .filter((e) => Date.parse(e.timestamp) >= windowCutoff)
      .sort((a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp))
  }
```

(g) `emit`（第 88-92 行）参数类型改 `LiveSkillEvent`：

```ts
  function emit(event: LiveSkillEvent) {
    for (const cb of callbacks) {
      try { cb(event) } catch { /* 单个回调出错不影响其他 */ }
    }
  }
```

(h) `tailFile` 内（第 144 行）解析改调 `extractClaudeLiveEvents`：

```ts
      for (const e of extractClaudeLiveEvents(parsed, file)) emit(e)
```

- [ ] **Step 3: 类型校验**

Run: `npx tsc -p tsconfig.server.json --noEmit`
Expected: PASS（0 错误）。若报前端引用 `evidence` 的错误，定位并修复（当前 `App.vue` / `skillsApi.ts` 未引用 `evidence`，预期无需改；若 `skillsApi.ts` 的 `LiveUsageHandlers` 用到 `LiveSkillEvent`，去掉 `evidence` 不影响其结构）。

- [ ] **Step 4: 前端类型校验**

Run: `npx vue-tsc -b --noEmit`
Expected: PASS（0 错误）

- [ ] **Step 5: 全量测试回归**

Run: `npm run test`
Expected: PASS（49 passed | 6 skipped；现有测试断言 `skillName`/`platform`，不含 `evidence`，类型迁移后行为不变）

- [ ] **Step 6: Commit**

```bash
git add src/types/skill.ts server/services/skillLiveUsage.ts
git commit -m "refactor: 实时事件类型切到 LiveSkillEvent 并引入统一解析"
```

---

### Task 2: 斜杠命令解析（白名单判定 skill/builtin）

**Files:**
- Modify: `server/services/skillLiveUsage.ts`（新增 `BUILTIN_COMMANDS` 常量、`extractClaudeSlashEvents`、扩展 `extractClaudeLiveEvents`）
- Modify: `server/services/skillLiveUsage.test.ts`（新增解析测试）

**Interfaces:**
- Consumes: `extractClaudeLiveEvents`（Task 1 导出）、`LiveSkillEvent`
- Produces: `extractClaudeSlashEvents(obj, file: LogFile): LiveSkillEvent[]`（导出，供测试）
- Produces: `extractClaudeLiveEvents` 现合并 AI 调用 + 斜杠命令

- [ ] **Step 1: 写斜杠解析测试**

追加到 `server/services/skillLiveUsage.test.ts`。需要 import `extractClaudeLiveEvents` 与 `type LogFile`。在文件顶部 import 块追加：

```ts
import { extractClaudeLiveEvents } from './skillLiveUsage'
import type { LogFile } from './skillUsage'
```

（`extractClaudeLiveEvents` 与 `createClaudeLiveMonitor` 同模块，合并到现有 `from './skillLiveUsage'` import。`LogFile` 从现有 `from './skillUsage'` import 追加。）

新增辅助与测试：

```ts
function makeFile(path: string): LogFile {
  return { path, platform: 'claude', mtimeMs: Date.now(), size: 0 }
}

function userTextMessage(text: string, sessionId: string, timestamp: string) {
  return JSON.stringify({ type: 'user', message: { role: 'user', content: text }, sessionId, timestamp })
}

function assistantSkillMessage(skill: string, sessionId: string, timestamp: string) {
  return JSON.stringify({
    type: 'assistant',
    message: { role: 'assistant', content: [{ type: 'tool_use', name: 'Skill', input: { skill } }] },
    sessionId,
    timestamp
  })
}

describe('claude live events 解析（AI 调用 + 斜杠命令）', () => {
  const file = makeFile('session.jsonl')

  it('AI 调用 Skill 工具为 ai-skill', () => {
    const obj = JSON.parse(assistantSkillMessage('superpowers:writing-plans', 's-a', new Date().toISOString()))
    const events = extractClaudeLiveEvents(obj, file)
    expect(events).toHaveLength(1)
    expect(events[0].invocationType).toBe('ai-skill')
    expect(events[0].skillName).toBe('writing-plans')
    expect(events[0].pluginName).toBe('superpowers')
  })

  it('skill 类斜杠命令为 skill-slash', () => {
    const text = '<command-name>/restart-dev-nohup</command-name>\n<command-message>restart-dev-nohup</command-message>'
    const obj = JSON.parse(userTextMessage(text, 's-a', new Date().toISOString()))
    const events = extractClaudeLiveEvents(obj, file)
    expect(events).toHaveLength(1)
    expect(events[0].invocationType).toBe('skill-slash')
    expect(events[0].skillName).toBe('restart-dev-nohup')
  })

  it('内置斜杠命令为 builtin-slash', () => {
    const text = '<command-name>/fast</command-name>\n<command-message>fast</command-message>'
    const obj = JSON.parse(userTextMessage(text, 's-a', new Date().toISOString()))
    const events = extractClaudeLiveEvents(obj, file)
    expect(events).toHaveLength(1)
    expect(events[0].invocationType).toBe('builtin-slash')
    expect(events[0].skillName).toBe('fast')
  })

  it('tool_result 内含 command-name 不误判', () => {
    const obj = {
      type: 'user',
      message: {
        role: 'user',
        content: [{ type: 'tool_result', tool_use_id: 'call_x', content: '<command-name>/fast</command-name>' }]
      },
      sessionId: 's-a',
      timestamp: new Date().toISOString()
    }
    expect(extractClaudeLiveEvents(obj, file)).toEqual([])
  })

  it('插件 skill 斜杠命令带冒号时拆分 pluginName/skillName', () => {
    const text = '<command-name>/superpowers:brainstorming</command-name>'
    const obj = JSON.parse(userTextMessage(text, 's-a', new Date().toISOString()))
    const events = extractClaudeLiveEvents(obj, file)
    expect(events).toHaveLength(1)
    expect(events[0].invocationType).toBe('skill-slash')
    expect(events[0].pluginName).toBe('superpowers')
    expect(events[0].skillName).toBe('brainstorming')
  })
})
```

- [ ] **Step 2: 运行测试确认失败**

Run: `npx vitest run server/services/skillLiveUsage.test.ts`
Expected: FAIL（斜杠命令尚未解析，skill-slash / builtin-slash 测试失败；ai-skill 测试通过）

- [ ] **Step 3: 实现 BUILTIN_COMMANDS 与 extractClaudeSlashEvents**

在 `server/services/skillLiveUsage.ts`，`extractClaudeLiveEvents` 之前新增常量与解析函数：

```ts
// Claude Code 内置斜杠命令白名单；不在此集合的斜杠命令视为 skill
const BUILTIN_COMMANDS = new Set([
  'fast', 'clear', 'compact', 'config', 'model', 'help', 'init', 'review',
  'cost', 'doctor', 'status', 'memory', 'agents', 'mcp', 'permissions',
  'hooks', 'output-style', 'terminal-setup', 'vim', 'bug', 'migrate-installer',
  'export', 'resume', 'exit', 'quit', 'login', 'logout', 'add-dir'
])

const COMMAND_NAME_PATTERN = /<command-name>\s*(\/[^\s<]+)\s*<\/command-name>/

function splitPluginSkill(raw: string): { skillName: string, pluginName?: string } {
  const idx = raw.indexOf(':')
  if (idx <= 0 || idx === raw.length - 1) return { skillName: raw }
  return { pluginName: raw.slice(0, idx), skillName: raw.slice(idx + 1) }
}

function extractClaudeSlashEvents(obj: unknown, file: LogFile): LiveSkillEvent[] {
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
```

扩展 `extractClaudeLiveEvents` 合并斜杠：

```ts
export function extractClaudeLiveEvents(obj: unknown, file: LogFile): LiveSkillEvent[] {
  return [
    ...extractClaudeUsageEvents(obj, file).map(toLiveEventFromUsage),
    ...extractClaudeSlashEvents(obj, file)
  ]
}
```

需要 `basename`：在 `node:path` import 中已有 `extname, join`，追加 `basename`：

```ts
import { basename, extname, join } from 'node:path'
```

需要 `isRecord` 与 `getLiveTimestamp`：`skillUsage.ts` 有私有 `isRecord` / `getTimestamp`，但未导出。在 `skillLiveUsage.ts` 内新增本地实现（与 skillUsage 一致，保持解耦）：

```ts
function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function getLiveTimestamp(value: unknown, fallbackMtime: number): string {
  if (typeof value === 'string' && !Number.isNaN(Date.parse(value))) {
    return new Date(value).toISOString()
  }
  return new Date(fallbackMtime).toISOString()
}
```

- [ ] **Step 4: 运行测试确认通过**

Run: `npx vitest run server/services/skillLiveUsage.test.ts`
Expected: PASS（现有 9 个 + 新增 5 个 = 14 个全过）

- [ ] **Step 5: 类型校验**

Run: `npx tsc -p tsconfig.server.json --noEmit`
Expected: PASS（0 错误）

- [ ] **Step 6: 全量回归**

Run: `npm run test`
Expected: PASS

- [ ] **Step 7: Commit**

```bash
git add server/services/skillLiveUsage.ts server/services/skillLiveUsage.test.ts
git commit -m "feat: 实时监控纳入斜杠命令并按白名单区分 skill/内置"
```

---

### Task 3: 前端彩色标签区分三类事件

**Files:**
- Modify: `src/App.vue`（live-item 加彩色文字标签 + invocationLabel）
- Modify: `src/style.css`（三种标签色）

**Interfaces:**
- Consumes: `LiveSkillEvent.invocationType`（Task 1）
- Produces: live-item 显示 `AI调用` / `skill命令` / `内置命令` 标签

- [ ] **Step 1: 加 invocationLabel 与模板标签**

在 `src/App.vue` `<script setup>` 中，`shortSessionId` 之后新增：

```ts
function invocationLabel(event: LiveSkillEvent): string {
  switch (event.invocationType) {
    case 'ai-skill': return 'AI调用'
    case 'skill-slash': return 'skill命令'
    case 'builtin-slash': return '内置命令'
  }
}
```

在 template 的 `live-item` 内（`<span class="live-skill">` 之后、`<span v-if="event.pluginName" class="live-plugin">` 之前）插入标签：

```html
<span class="live-tag" :class="event.invocationType">{{ invocationLabel(event) }}</span>
```

- [ ] **Step 2: 加 CSS**

在 `src/style.css` 末尾（`.live-plugin` 样式附近）追加：

```css
.live-tag {
  font-size: 12px;
  padding: 2px 8px;
  border-radius: 6px;
  white-space: nowrap;
}

.live-tag.ai-skill {
  color: var(--accent-strong);
  background: var(--accent-soft);
}

.live-tag.skill-slash {
  color: var(--codex);
  background: var(--codex-soft);
}

.live-tag.builtin-slash {
  color: var(--soft);
  background: var(--line);
}
```

- [ ] **Step 3: 类型校验 + 构建**

Run: `npx vue-tsc -b --noEmit`
Expected: PASS（0 错误）

Run: `npm run build`
Expected: PASS（vue-tsc + tsc server + vite build）

- [ ] **Step 4: Commit**

```bash
git add src/App.vue src/style.css
git commit -m "feat: 实时视图用彩色标签区分 AI 调用与斜杠命令"
```

---

### Task 4: 运行时验证

**Files:** 无（仅运行时验证）

- [ ] **Step 1: 重启 dev 服务**

用 `/restart-dev-nohup` 重启，确认 22000 / 22001 监听。

- [ ] **Step 2: 验证 snapshot 含斜杠命令**

向真实 `~/.claude/projects/<encoded-cwd>/` 写一个带当前时间戳的合成会话 jsonl，含一条斜杠命令（`/restart-dev-nohup`）与一条 `/fast`，curl `http://127.0.0.1:22001/api/usage/live`，确认 snapshot 返回两条事件、`invocationType` 分别为 `skill-slash` / `builtin-slash`。验证后删除合成文件。

- [ ] **Step 3: 验证前端标签**

用浏览器文本 DOM 求值（不截图，遵守 TMPI）打开 http://127.0.0.1:22000 实时视图，确认 `.live-tag` 元素存在且三类标签文案/ class 正确。

- [ ] **Step 4: 记录结果**

在 `docs/superpowers/specs/2026-07-10-claude-live-skill-monitor-slash-commands-design.md` 风险节标注运行时验证通过。Commit：

```bash
git add docs/superpowers/specs/2026-07-10-claude-live-skill-monitor-slash-commands-design.md
git commit -m "docs: 标注斜杠命令实时监控运行时验证通过"
```

---

## Self-Review

**1. Spec 覆盖：**
- 三类事件（ai-skill/skill-slash/builtin-slash）→ Task 1（类型+AI 映射）+ Task 2（斜杠解析+白名单）✓
- 彩色文字标签 → Task 3 ✓
- 内置白名单判定 → Task 2 `BUILTIN_COMMANDS` ✓
- 不耦合 inventory → Global Constraints + 实现不改 discoverSkillDirectories ✓
- tool_result 不误判 → Task 2 测试 + `tool_result` 排除逻辑 ✓
- snapshot 三类 + tail 推送 → Task 2 `extractClaudeLiveEvents` 统一用于 readAllEvents/tailFile ✓
- 测试 5 项 → Task 2 ✓
- 运行时验证 → Task 4 ✓

**2. 占位符扫描：** 无 TBD/TODO；代码块完整。

**3. 类型一致性：** `LiveSkillEvent`（invocationType 三态）在 Task 1 定义，Task 2/3 引用一致；`extractClaudeLiveEvents` 签名 Task 1/2 一致；`invocationLabel` 覆盖三态。