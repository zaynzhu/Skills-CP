# Skills-CP MVP Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 构建一个纯前端 mock 版 Claude Code / Codex skills 管理面板，跑通列表、编辑、启用开关和试触发交互。

**Architecture:** 第一阶段不接真实文件系统、tokenizer、SQLite 或日志解析。数据放在 `src/data/mockSkills.ts`，触发规则放在 `src/utils/triggerMatcher.ts`，主界面集中在 `src/App.vue`，保持 MVP 边界清晰。

**Tech Stack:** Vue 3、Vite、TypeScript、Monaco Editor、Vitest。

## Global Constraints

- 所有解释和注释使用中文。
- JavaScript / TypeScript 不使用分号。
- 使用 2 空格缩进。
- 变量和函数使用 camelCase。
- 常量使用 UPPER_SNAKE_CASE。
- MVP 阶段只使用 mock 数据，不接真实文件系统、tokenizer、SQLite 或日志解析。

---

## File Structure

- `src/types/skill.ts`：定义 skill 类型、触发结果类型和类型标签。
- `src/data/mockSkills.ts`：保存 5 个 mock skill，默认按 token 成本供 UI 排序。
- `src/utils/triggerMatcher.ts`：负责拆分用户输入、过滤关闭的 skill、计算命中分数并排序。
- `src/utils/triggerMatcher.test.ts`：覆盖命中排序、禁用跳过和无输入空结果。
- `src/App.vue`：实现顶部试触发、左侧列表、右侧详情、Monaco 编辑器、保存提示。
- `src/style.css`：提供干净、克制的开发者工具样式。

## Tasks

### Task 1: 初始化项目与测试入口

**Files:**
- Modify: `package.json`
- Create: `docs/superpowers/plans/2026-06-19-skills-cp-mvp.md`

- [x] 添加 `npm run test`，使用 `vitest run`。
- [x] 记录第一阶段文件结构与约束。

### Task 2: 触发匹配规则

**Files:**
- Create: `src/types/skill.ts`
- Create: `src/utils/triggerMatcher.test.ts`
- Create: `src/utils/triggerMatcher.ts`

**Interfaces:**
- Produces: `findTriggeredSkills(message: string, skills: Skill[]): TriggerMatch[]`

- [x] 先写失败测试：匹配启用 skill，按命中数降序。
- [x] 先写失败测试：关闭 skill 不参与匹配。
- [x] 先写失败测试：空输入返回空结果。
- [x] 实现最小触发规则，让测试通过。

### Task 3: Mock 数据与主界面

**Files:**
- Create: `src/data/mockSkills.ts`
- Modify: `src/App.vue`
- Modify: `src/style.css`

**Interfaces:**
- Consumes: `Skill`、`findTriggeredSkills`
- Produces: 可交互的管理面板页面

- [x] 创建 5 个 mock skill。
- [x] 实现 token 降序列表、选中切换和命中高亮。
- [x] 实现启用 / 禁用开关，关闭后不参与触发。
- [x] 实现保存按钮，仅更新前端状态并显示“保存成功”。

### Task 4: Monaco Editor 与验证

**Files:**
- Modify: `src/App.vue`
- Modify: `src/style.css`

- [x] 接入 `monaco-editor` 显示和编辑 SKILL.md。
- [x] 运行 `npm run test`，预期通过。
- [x] 运行 `npm run build`，预期通过。
- [x] 启动 `npm run dev -- --host 127.0.0.1 --port 19992`，用浏览器验证页面与交互。
