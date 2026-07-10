# CLAUDE.md

<!-- TMPI:BEGIN text-model-project-init -->
## 图片输入与视觉任务规则（TMPI）

当前主模型可能不支持图片输入。本项目必须按纯文本主模型约束处理所有视觉任务。

任何截图、验证码、图片、图表、浏览器截图、UI 自动化截图、OCR 任务，都不得直接作为图片内容、base64、image payload、MCP image block 发送给主模型。

尤其禁止以下行为：

1. 使用 Playwright、Chrome DevTools、Superpowers Chrome 等工具后，将截图结果直接返回给主模型。
2. 将本地图片文件直接读取为 image input。
3. 将图片转成 base64 放入上下文。
4. 将工具生成的 screenshot/image artifact 作为视觉消息继续传给主模型。
5. 在当前主模型不支持图片时，尝试让主模型直接“看图”“识图”“读截图”。

遇到视觉任务时，必须使用 model-router skill：

1. 图片、截图、图表必须先保存为本地文件路径，例如 `.model-router/images/xxx.png`。
2. 主模型只能接收图片路径，不能接收图片内容。
3. 使用 model-router 调用支持视觉输入的模型进行识别。
4. 后续只基于视觉模型返回的文本结果继续分析。
5. 如果某个工具只能返回图片内容，不能保存为本地路径，则必须暂停并说明原因，不得继续调用主模型。

建议流程：

```bash
python skills/model-router/scripts/model_router.py prepare
python skills/model-router/scripts/model_router.py route --task has_image_input --image .model-router/images/example.png --prompt "请识别图片内容并返回纯文本结果"
```

如果 model-router skill 不在项目内的 `skills/model-router/` 路径，应先定位已安装的 model-router skill 目录，再按其实际脚本路径执行。

用户以后如果说“看图”“截图”“识别这张图”“分析 UI 截图”，必须先要求提供本地图片路径，或者将截图保存到 `.model-router/images/`，不得直接把图片内容送入主模型。
<!-- TMPI:END text-model-project-init -->

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## 项目定位

Skills-CP 是一个纯本地的开发者工具面板，用于管理 Claude Code / Codex / Agents 的 skills。前端展示真实扫描结果，后端直接读写本机目录与配置文件，**不回退 mock 数据**，读取失败就报错。所有改动面向本机单用户，不涉及多租户或鉴权。

## 常用命令

```bash
npm install          # 安装依赖
npm run dev          # 并发启动前端(22000)+后端(22001)，前端代理 /api 到后端
npm run dev:client   # 仅前端 (Vite, 127.0.0.1:22000)
npm run dev:server   # 仅后端 (tsx watch server/index.ts, 127.0.0.1:22001)
npm run test         # vitest run，跑全部 *.test.ts
npm run build        # vue-tsc -b + tsc -p tsconfig.server.json --noEmit + vite build
```

跑单个测试文件：

```bash
npx vitest run server/services/skillScanner.test.ts
```

注意：`npm run build` 用 `vue-tsc` 做类型检查，类型不过会构建失败。改了 `server/` 或 `src/types/` 后，`tsc -p tsconfig.server.json --noEmit` 是最快的类型校验。

## 架构

### 双进程 + 共享类型

- **后端** `server/index.ts`：单文件 Express 应用，路由全部扁平定义在这里，没有 router 拆分。每个路由的入参校验、错误映射都在路由内联完成，业务逻辑下沉到 `server/services/`。
- **前端** `src/`：Vue 3 + `<script setup>`，`App.vue` 是唯一的页面，几乎承载全部状态与交互逻辑；`src/components/` 目前只有 `CustomDirectoryManager.vue`。
- **共享类型** 在 `src/types/skill.ts`，**后端也 import 它**（见 `tsconfig.server.json` 的 `include: ["server/**/*.ts", "src/types/**/*.ts"]`）。改 `Skill` / `SkillSourceType` 等类型会同时影响前后端，不要在 `server/` 里另起一份类型。

### skill 扫描流水线（核心数据流）

请求 `/api/skills` 的处理链路是理解后端的关键：

1. `discoverSkillDirectories(cwd)` — 汇总所有 skill 来源目录：
   - `getDefaultSkillDirectories` 给出 Claude / Codex / Agents 的全局、项目、系统目录（见 `server/config/skillDirs.ts`，含 `editable`/`managed`/`scope` 等只读边界标记）
   - 再叠加 Codex 插件目录（读 `~/.codex/config.toml`，按插件 manifest 扫 skill）、Claude 插件目录（读 `installed_plugins.json` + `settings.json`，排除其他 Agent 的副本）、用户自定义目录
   - 自定义目录会与系统/内置/插件目录做**父子重叠校验**，重叠就拒绝，避免绕过只读边界
2. `scanSkillDirectories(directories)` — 遍历目录、解析 `SKILL.md` 的 YAML frontmatter、统计文件数与 token 成本
3. 返回的 `Skill[]` 直接喂给前端

`/api/usage/skills` 复用同一扫描链路，额外跑 `scanSkillUsage()` 读最近 90 天本机会话日志，再用 `buildSkillUsageStats` 把日志事件归属回 inventory 里的 skill（无法归属的计入 `unmatchedInvocations`）。

### 路径安全边界（写操作的前提）

`server/utils/pathGuard.ts` 是所有写操作的安全核心。任何修改/恢复 skill 的接口都先调 `discoverSkillDirectories` 拿到 `allowedRoots`，再用 `resolvePathInsideRoots` 校验目标路径解析后仍在某个 root 内，**拒绝符号链接绕过**（用 `realpath`，并对不存在路径逐级向上 resolve）。

`isSkillPathEditable` 在路由层做只读判定：系统级（`codex-system`）和插件管理的 skill 前后端共同限制为只读，写接口直接返回 403。

### skill 写入与备份

`skillWriter`（保存）和 `skillBackupRestore`（恢复）共用同一模式：
- 用同目录临时文件 + 原子替换（`rename`）落盘
- 保存前自动生成 `SKILL.md.bak-时间戳`；恢复前先把当前版本再备份一次
- `skillBackups.listSkillBackups` 列出历史备份，备份文件**不计入** skill 文件数

### 实时 skill 调用监控

`skillLiveUsage` 周期 stat 轮询 `~/.claude/projects` 下最近 10 分钟活跃的会话 jsonl，增量 tail 解析 `Skill` 工具调用与斜杠命令，通过 `GET /api/usage/live` 以 SSE 推送（连接先回填 snapshot，后续推增量）。前端"实时"视图按 `LiveSkillEvent.invocationType`（`ai-skill` / `skill-slash` / `builtin-slash`）显示彩色标签。
- 不触发 skill inventory 扫描，与批处理 `skillUsage` 解耦；实时事件类型是 `LiveSkillEvent`，批处理仍是 `SkillUsageEvent`
- 斜杠命令靠内置命令白名单 `BUILTIN_COMMANDS` 判定 skill / 内置；`tool_result` 内的 `<command-name>` 不误判
- 已知局限：vite dev 代理在后端重启时不会及时关闭 SSE 连接，实时流会静默停滞，需切换视图或刷新恢复（生产直连 / nginx 不受影响）

### 服务层文件与测试一一对应

`server/services/` 下每个业务文件都有同名 `.test.ts`（`skillScanner`↔`skillScanner.test.ts` 等），共 10 个服务 + 1 个前端 `triggerMatcher.test.ts`。改某个服务时，对应测试就是行为契约，优先看测试再动手。

### 配置文件位置

- 自定义扫描目录配置：`~/.skills-cp/config.json`（原子写入）
- Codex 插件启用状态：`~/.codex/config.toml`
- Claude 插件状态：`installed_plugins.json` + `settings.json`
- 修改插件状态前会自动备份对应配置文件

## 设计文档

`docs/superpowers/plans/` 与 `docs/superpowers/specs/` 按日期记录了每个功能的实现计划与设计（如 `2026-06-20-custom-skill-directories-design.md`）。新增同类功能前，先看是否已有相关 plan/spec，保持设计连续性。

## 编码约定

- JS/TS 不写分号，2 空格缩进，变量 camelCase，常量 UPPER_SNAKE_CASE，注释中文
- 后端错误用自定义 Error 类（`CustomSkillDirectoryError`、`SkillBackupRestoreError`、`PluginSettingsError`）带 `statusCode`，路由里据此映射 HTTP 状态
- 不引入 mock 回退：数据缺失时显式进入 error 态并在界面标注，而不是塞假数据

## 跨平台兼容（Windows + macOS/Linux）

**所有代码必须同时兼容 Windows 和 macOS**（Linux 同理）。本项目在 Windows 上踩过一系列路径分隔符 bug，新增/改动路径相关逻辑时务必遵守：

- **路径归属判断用 `path.relative` + `sep` + `isAbsolute`，不要硬编码 `startsWith(`${root}/`)`**。Windows 下 `path.resolve` 返回反斜杠路径，正斜杠前缀永远匹配不上，会把所有子路径误判为越界。`server/utils/pathGuard.ts` 是正确范例；`skillTokens.ts` 和 `skillInventory.ts` 各有一份本地 `isPathInside`，改时保持同步。
- **正则匹配路径分隔符用 `[\\/]`，不要只写 `\\/`**；绝对路径判定用 `path.isAbsolute`，不要 `startsWith('/')`（Windows 是 `C:\` 开头）。见 `skillUsage.ts` 的 `extractReadSkillPaths`。
- **拼接路径用 `path.join`，不要手写字符串分隔符**。但若路径随后被 `replaceAll('\\','/')` 统一成正斜杠再做 `indexOf` 匹配（如 `parseCodexPluginName`），marker 也必须用正斜杠字面量，不能用 `join`（Windows 下 `join` 会产出反斜杠导致失配）。
- **统计 token 用 `encoder.encode_ordinary(text)`，不要 `encoder.encode(text)`**。`encode` 默认 `disallowed_special='all'`，遇到含特殊 token 字面量（`<|...|>` 等）的 `SKILL.md` 会抛 "The text contains a special token that is not allowed"，导致整次 skill 扫描 500。
- **测试中的符号链接与 POSIX 权限位需按平台能力 skip**：Windows 默认无开发者模式时 `fs.symlink` 抛 EPERM，依赖符号链接的测试用 `it.skipIf(!canCreateSymlink)`（探测器在 `server/services/symlinkSupport.ts`）；POSIX 文件权限位断言用 `it.skipIf(process.platform === 'win32')`（NTFS 无等价 rwx 位）。在适用平台断言保持严格，不弱化。