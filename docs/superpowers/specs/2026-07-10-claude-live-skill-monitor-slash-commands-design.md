# 实时 Skill 监控：纳入斜杠命令 设计

日期：2026-07-10
状态：已批准，待实现
前置：`Claude 实时 Skill 调用监控`（已合并到 main，commit af83d3d）

## 目标

在已上线的"实时"视图基础上，把用户通过斜杠命令触发的调用也纳入实时记录，并与 AI 主动调用区分。三类事件：

- `ai-skill`：AI 主动调用 Skill 工具（`tool_use name=Skill`），现有。
- `skill-slash`：用户输入的 skill 类斜杠命令（如 `/restart-dev-nohup`），新增。
- `builtin-slash`：用户输入的内置斜杠命令（如 `/fast`、`/clear`），新增。

## 范围与限制

- **记录范围**：所有斜杠命令都记录（含内置），区分 skill / 内置。
- **判定方式**：内置命令白名单。命令名在白名单 → `builtin-slash`，否则 → `skill-slash`。
- **不耦合 inventory**：实时端点仍不调 `discoverSkillDirectories`。
- **不做**：用 skill 注入标记"Base directory for this skill"做校正（本期不做，留作风险兜底）。

## 数据来源（jsonl 结构）

- AI 调用：`type:assistant`，`message.content` 数组含 `{type:'tool_use', name:'Skill', input:{skill}}`。
- 斜杠命令：`type:user`，`message.content` 为字符串或 text-block 数组，含 `<command-name>/xxx</command-name>`（可能伴随 `<command-message>`、`<command-args>`）。
- 需排除：`type:user` 的 tool_result（content 含 `tool_use_id`，或数组元素 `type:'tool_result'`）——其 content 可能也含 `<command-name>` 字串，不可误判。
- timestamp 用消息自身的 `timestamp` 字段。

## 架构

```
~/.claude/projects/**/*.jsonl
  ├─ type:assistant tool_use Skill  → ai-skill      (复用 extractClaudeUsageEvents)
  └─ type:user <command-name>/xxx   → skill-slash / builtin-slash  (新增)
        │
   skillLiveUsage.ts 统一解析 extractClaudeLiveEvents
        │ SSE: snapshot + skill-event (带 invocationType)
        ▼
   前端按 invocationType 显示彩色标签
```

## 后端组件（`server/services/skillLiveUsage.ts`）

### 常量

```ts
const BUILTIN_COMMANDS = new Set([
  'fast', 'clear', 'compact', 'config', 'model', 'help', 'init', 'review',
  'cost', 'doctor', 'status', 'memory', 'agents', 'mcp', 'permissions',
  'hooks', 'output-style', 'terminal-setup', 'vim', 'bug', 'migrate-installer',
  'export', 'resume', 'exit', 'quit', 'login', 'logout', 'add-dir'
])
```

### 新增 `extractClaudeSlashEvents(obj, file)`

- 仅处理 `obj.type === 'user'` 且 `obj.message` 为 record。
- 取 `message.content`：若为字符串直接用；若为数组，只取 `type === 'text'` 的 `text` 拼接；若含 `type === 'tool_result'` 元素则跳过（不误判）。
- 正则 `/<command-name>\s*(\/[^\s<]+)\s*<\/command-name>/` 提取命令名（去前导 `/`）。
- 命令名为空 → 跳过。
- 命令名含 `:` → 按 `parseClaudeSkillName` 同样规则拆 pluginName / skillName；否则 skillName = 命令名。
- `invocationType`：命令名（去 `/`、去 plugin 前缀后的部分？——用完整命令名判定白名单）在 `BUILTIN_COMMANDS` → `builtin-slash`，否则 `skill-slash`。
  - 注：白名单判定用"完整斜杠名"（去前导 `/`，含可能的 plugin 前缀）。内置命令无冒号，直接匹配。
- timestamp/sessionId 复用现有 `getTimestamp` / sessionId 逻辑。

### 统一解析 `extractClaudeLiveEvents(obj, file)`

返回 `LiveSkillEvent[]`：
- 调 `extractClaudeUsageEvents(obj, file)` → 每个映射 `invocationType: 'ai-skill'`
- 调 `extractClaudeSlashEvents(obj, file)` → `invocationType: 'skill-slash' | 'builtin-slash'`
- 合并返回

`getRecentSnapshot` 的 `readAllEvents` 与 `tailFile` 增量解析都改调 `extractClaudeLiveEvents`（替换原 `extractClaudeUsageEvents`）。

## 共享类型与前端

### `src/types/skill.ts` 改 `LiveSkillEvent`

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

去掉旧的 `evidence` 字段，换 `invocationType`。前端 `skillsApi.ts` / `App.vue` 跟着改。

### SSE 路由

不变（仍 `snapshot` / `skill-event`），payload 多 `invocationType`。

### `src/App.vue` live-item

加彩色文字标签：
```html
<span class="live-tag" :class="event.invocationType">{{ invocationLabel(event) }}</span>
```
label：`ai-skill`→"AI调用"、`skill-slash`→"skill命令"、`builtin-slash`→"内置命令"。

### `src/style.css`

三种标签色：
- `ai-skill`：`--accent`(紫) + `--accent-soft` 背景
- `skill-slash`：`--codex`(绿) + `--codex-soft` 背景
- `builtin-slash`：`--soft`(灰) + `--line` 背景

复用现有 `.live-tag` 风格（参考 `.live-plugin`）。

## 错误处理

| 场景 | 行为 |
|------|------|
| `<command-name>` 提取失败 | 跳过该行 |
| tool_result 含 `<command-name>` | 排除，不误判 |
| 命令名为空 | 跳过 |
| 白名单未覆盖的新内置命令 | 误标 skill-slash（已知局限，记风险） |
| 其余（目录缺失/读失败/截断/窗口退出） | 不变 |

## 测试（`skillLiveUsage.test.ts` 新增）

沿用真实 tmp 文件 + 真实 JSON 风格。

1. **斜杠命令提取**：user 消息含 `<command-name>/restart-dev-nohup</command-name>` → skill-slash；`/fast` → builtin-slash。
2. **不误判 tool_result**：user 消息含 `tool_use_id` + `<command-name>` → 不产生事件。
3. **AI 调用仍为 ai-skill**：assistant tool_use Skill → invocationType='ai-skill'。
4. **snapshot 含三类**：一个 jsonl 含三类事件，snapshot 返回全部、按时间倒序、各自 invocationType 正确。
5. **tail 推送斜杠命令**：追加斜杠命令行，tick 推送，invocationType 正确。

## 风险

- **内置命令白名单不全**：Claude Code 新增内置命令会被误标 skill-slash。可后续用 skill 注入标记"Base directory for this skill"做校正，本期不做。
- **插件 skill 斜杠命令带冒号**（如 `/plugin:skill`）：按冒号拆 pluginName / skillName，与 AI 调用 `parseClaudeSkillName` 一致；白名单判定用完整名（内置命令无冒号，不影响）。
- **snapshot 窗口**：斜杠命令用 user 消息 timestamp，与 AI 调用一样走 10 分钟窗口过滤。

## 运行时验证（2026-07-10 通过）

- 后端 SSE snapshot 含三类事件，`invocationType` 正确：`/restart-dev-nohup`→skill-slash、`/fast`→builtin-slash、AI 调用 `superpowers:brainstorming`→ai-skill（pluginName 拆分正确）；真实会话的 `/TMPI`、`/clear`、`/superpowers:brainstorming` 也按预期归类。
- 前端实时视图渲染三类彩色文字标签（`live-tag` + `skill-slash`/`builtin-slash`/`ai-skill` class），文案"skill命令"/"内置命令"/"AI调用"正确。
- 验证用文本 DOM 求值，未截图（遵守 TMPI）。

## 跨平台兼容

无新增路径逻辑，沿用现有 `path.join` / `os.homedir()` 约定。

## 分支

`feat/live-slash-commands`，基于已合并的 main（af83d3d）。