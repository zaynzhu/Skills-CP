# Skill Save API Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 给 Skills-CP 增加真实 `SKILL.md` 保存能力，并在每次写入前自动备份原文件。

**Architecture:** 后端新增 `server/services/skillWriter.ts`，只允许写入默认扫描目录下的 `SKILL.md`。Express 暴露 `PUT /api/skills/content`，前端保存真实 skill 时调用 API，mock skill 仍保持前端状态保存。

**Tech Stack:** Vue 3、Vite、TypeScript、Monaco Editor、Node.js、Express、Vitest。

## Global Constraints

- 所有解释和注释使用中文。
- JavaScript / TypeScript 不使用分号。
- 使用 2 空格缩进。
- 变量和函数使用 camelCase。
- 常量使用 UPPER_SNAKE_CASE。
- 写入真实文件前必须备份。
- 本阶段不接 SQLite、不做版本列表 UI、不做 tokenizer 或日志解析。

---

## File Structure

- `server/services/skillWriter.ts`：校验写入路径、备份原 `SKILL.md`、写入新内容。
- `server/services/skillWriter.test.ts`：用临时目录验证备份写入和越权路径拒绝。
- `server/index.ts`：新增 `PUT /api/skills/content`。
- `src/services/skillsApi.ts`：新增保存 API client。
- `src/App.vue`：保存真实 skill 时调用后端，显示“已保存并备份”。
- `README.md`：更新真实保存说明。

## Tasks

### Task 1: 写入服务

**Files:**
- Create: `server/services/skillWriter.test.ts`
- Create: `server/services/skillWriter.ts`

**Interfaces:**
- Produces: `writeSkillContent(input: WriteSkillContentInput): Promise<WriteSkillContentResult>`

- [x] 先写失败测试：写入前创建 `SKILL.md.bak-时间戳`。
- [x] 先写失败测试：拒绝写入允许目录之外的路径。
- [x] 实现写入服务，让测试通过。

### Task 2: 保存 API 与前端接入

**Files:**
- Modify: `server/index.ts`
- Modify: `src/services/skillsApi.ts`
- Modify: `src/App.vue`

**Interfaces:**
- Produces: `PUT /api/skills/content`
- Consumes: `{ sourcePath: string, content: string }`

- [x] 后端新增 JSON body 解析。
- [x] 后端只允许写入默认扫描目录下的 skill。
- [x] 前端真实 skill 保存时调用 API。
- [x] mock skill 保存继续留在前端状态。

### Task 3: 验证与提交

- [x] 运行 `npm run test`。
- [x] 运行 `npm run build`。
- [x] 运行 `npm audit --json`。
- [x] 用项目临时 `.codex/skills` skill 验证真实写入与备份。
- [x] 提交 `feat: 添加 SKILL.md 真实保存`。
