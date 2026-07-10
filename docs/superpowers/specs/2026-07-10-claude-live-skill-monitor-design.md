# Claude 实时 Skill 调用监控 设计

日期：2026-07-10
状态：已批准，待实现

## 目标

在 Skills-CP 面板新增一个"实时"标签页，近实时展示本机 Claude Code 会话刚触发的 skill 调用。先只做 Claude 侧，Codex 侧后续再考虑。

## 范围与限制

- **监控范围**：`~/.claude/projects/**/*.jsonl` 下最近 10 分钟内有写入的所有会话，按 sessionId 区分。
- **"实时"语义**：日志记录的是 `tool_use Skill` 这个瞬时调用事件，不是 skill 在长时间执行。因此展示的是"最近几秒刚触发了哪个 skill"，触发完即过，不是一个长任务一直亮着。
- **不耦合 inventory 扫描**：实时端点不调 `discoverSkillDirectories` / `scanSkillDirectories`，只推原始事件字段；前端用已加载的 skills 列表做可选归属显示。
- **不做**：按会话分组、重连期间事件补发、Codex 侧实时（本轮）。

## 架构

单向事件流，复用现有 Claude jsonl 解析逻辑：

```
~/.claude/projects/**/*.jsonl
        │ (tail 增量 + 周期重扫发现新文件)
        ▼
server/services/skillLiveUsage.ts  ← 复用 skillUsage.ts 的 extractClaudeUsageEvents / parseLogFile
        │ (SSE: snapshot 帧 + skill-event 帧)
        ▼
GET /api/usage/live (server/index.ts 扁平路由)
        │ (vite proxy 透传)
        ▼
EventSource → src/services/skillsApi.ts openLiveUsageStream
        ▼
src/App.vue "实时" 标签页
```

设计原则：后端只推原始事件字段（skillName / pluginName / sessionId / timestamp / evidence），不触发 skill inventory 扫描；前端用已加载 skills 列表做可选归属显示，匹配不到也照常显示 skillName。

## 后端组件

### 对 skillUsage.ts 的小幅改造

导出目前私有的 `extractClaudeUsageEvents`，供实时 tail 解析新行复用。其余私有辅助不导出。`parseLogFile` 及其模块级 `logCache` 已存在，snapshot 复用。

### 新增 server/services/skillLiveUsage.ts

`ClaudeLiveMonitor`（函数式 + 内部状态），核心职责：

- `getRecentSnapshot({ now, windowMinutes=10, lookbackMinutes=10 })`：扫 `~/.claude/projects` 下 mtime 在最近 `lookbackMinutes` 内的 jsonl，复用 `parseLogFile` 拿全部事件，过滤到 `windowMinutes` 内，按时间排序返回。供 SSE 连接初始帧用。
- `start()`：启动 `setInterval` 每 `rescanIntervalMs=5000` tick 一次：
  - 重扫活跃文件集合（mtime 在最近 10 分钟）
  - 新进入文件：记录当前 size 作为 tail 起点，纳入
  - 已退出文件（超 10 分钟无写入）：关闭 handle、移除
  - 对每个活跃文件：stat 新 size，若增长则读 `[lastSize, newSize)` 字节，拼到该文件 line buffer，按 `\n` 切完整行 → `JSON.parse` → `extractClaudeUsageEvents` → 命中即 emit
- `onEvent(callback)`：注册事件回调（SSE 路由用它推帧）
- `stop()`：清 interval、关所有文件 handle、清状态

**行边界处理**：每文件维护 `{ offset, lineBuffer }`，增量字节先拼到 lineBuffer，按 `\n` split，完整行处理，残留留 buffer。文件截断（size < offset）重置 offset=0、清 buffer。

**引用计数**：monitor 为模块级单例，多个 SSE 连接共享同一实例；连接数 0 时 `stop()`，首个连接时 `start()`，避免空转。

### 常量默认值

| 常量 | 值 | 含义 |
|------|----|------|
| `LOOKBACK_MINUTES` | 10 | mtime 在此窗口内的 jsonl 算活跃 |
| `SNAPSHOT_WINDOW_MINUTES` | 10 | snapshot 回填的事件时间窗口 |
| `RESCAN_INTERVAL_MS` | 5000 | 重扫活跃文件 + tail 的 tick 周期 |
| `MAX_EVENTS_FRONTEND` | 100 | 前端列表上限，超出从尾部丢弃 |

## SSE 路由：GET /api/usage/live

在 `server/index.ts` 扁平加一条路由，沿用现有内联风格：

- 客户端连上：
  1. 设置 SSE 头：`Content-Type: text/event-stream`、`Cache-Control: no-cache`、`Connection: keep-alive`、`X-Accel-Buffering: no`
  2. 注册到 monitor（refcount++，必要时 start）
  3. 调 `getRecentSnapshot()` → 推一帧 `event: snapshot\ndata: { events: [...] }\n\n`
  4. 注册 `onEvent` 回调 → 每条新事件推 `event: skill-event\ndata: {...}\n\n`
- `request.on('close')`：注销回调、refcount--，归 0 则 `monitor.stop()`
- 错误兜底：monitor 内部文件/解析错误自己吞，不中断连接；路由层 try/catch 包裹 snapshot，失败推 `event: error`

不依赖 inventory 扫描，路由不调 `discoverSkillDirectories`。

## 前端组件

### src/types/skill.ts 加类型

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

### src/services/skillsApi.ts 加 openLiveUsageStream

封装 `EventSource('/api/usage/live')`，回调 `{ onSnapshot(events: LiveSkillEvent[]), onEvent(event: LiveSkillEvent), onError() }`，返回 `close()`。监听 `snapshot` / `skill-event` / `error` 三个具名事件。

### src/App.vue 加"实时"标签页

- 导航增加"实时"项，与现有 usage 筛选（全部/90天已用/90天未见）分作独立一组，避免和 usage 筛选混淆。
- 切到实时 tab：调 `openLiveUsageStream`，`onSnapshot` 替换 `liveEvents` 列表，`onEvent` 顶部插入、超 100 条丢尾部。
- 切走：`close()`。
- 渲染：每条 `时间 · skill名 · 插件名(可选) · 会话短ID`，尝试用已加载 `skills` 匹配出 sourceLabel/启用态显示；匹配不到也显示 skillName。
- 状态行：无活跃会话显示"暂无活跃 Claude 会话"，断开/重连显示提示。

## 错误处理

| 场景 | 行为 |
|------|------|
| `~/.claude/projects` 不存在 | snapshot 返回空，monitor 空转，前端显示"暂无活跃会话" |
| 单个 jsonl 读失败 | 跳过该文件，不中断 |
| JSON.parse 失败 | 跳过该行 |
| 文件截断 | 重置 offset=0、清 buffer |
| 客户端断开 | 注销、refcount--，归 0 stop |
| EventSource 重连 | 后端重发 snapshot，前端用 snapshot 替换列表（重连期间秒级事件丢失可接受，显示"已重连"） |
| vite proxy 缓冲 | 标 `X-Accel-Buffering: no` + 实测验证 |

## 测试：server/services/skillLiveUsage.test.ts

沿用现有 tmp 目录 + 平台 skip 约定，测 monitor 服务（路由层薄，SSE 长连接不单测）。用 `vi.useFakeTimers` 控制 tick，避免真等 5 秒。

1. **snapshot 收集**：构造 jsonl 含 Skill tool_use 事件 + 更早事件，断言只返回窗口内事件且按时间排序。
2. **tail 增量**：写入文件后 start，追加新 Skill 事件行，推进 tick，断言 onEvent 收到。
3. **行边界**：追加半行 → tick 无事件；补全 → tick 出事件。
4. **活跃窗口退出**：文件 mtime 超 10 分钟，tick 后被移出、不再 tail。
5. **新文件发现**：start 后新建活跃 jsonl，tick 后被纳入。
6. **文件截断**：size 变小，offset 重置不崩。
7. **多连接 refcount**：两个回调注册 → stop 不触发；都注销 → stop 触发（spy 验证 interval 清理）。

## 风险与未验证项

- **vite proxy 对 SSE 的缓冲（已验证）**：2026-07-10 运行时验证通过——SSE 帧经 vite 代理（22000）与直连后端（22001）均能秒级到达；snapshot 回填、增量 `skill-event` 推送、前端渲染、状态切换均正常。`X-Accel-Buffering: no` 头已生效。
- **dev 代理在后端重启时的静默停滞（已验证，已知局限）**：vite dev 代理在后端进程退出时不会及时关闭已建立的 SSE 客户端连接，导致前端 `EventSource` 不触发 `error`、状态卡在"已连接"，且后端重启后旧连接既不推新事件也不报错，需切换视图或刷新页面重开 `EventSource` 才恢复。这是 vite dev 代理对长连接的行为，非监控代码缺陷；生产环境直连后端或经 nginx 转发时 TCP 关闭会正常传播、原生重连可自动恢复。本项目是本地 dev 面板，此局限影响实际体验，后续可考虑加心跳（后端周期性发 `: ping` 注释 + 前端看门狗超时强制重连）改善，超出本期范围。
- **重连期间事件丢失**：接受秒级丢失，不补发缓冲（简单优先，可后续加）。
- **多窗口事件混合**：按 sessionId 标注区分，前端列表每条带会话短 ID；不做按会话分组（YAGNI）。

## 跨平台兼容

- 路径拼接用 `path.join`，路径分隔符正则用 `[\\/]`，绝对路径判定用 `path.isAbsolute`——与项目现有约定一致。
- 不用 `fs.watch` 递归（Windows 不稳），改用周期 stat 轮询 + 增量读。
- `~/.claude/projects` 通过 `os.homedir()` 解析，兼容 Windows 的 `C:\Users\...`。