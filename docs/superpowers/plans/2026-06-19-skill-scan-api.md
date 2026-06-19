# Skill Scan API Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 给 Skills-CP 增加只读本地 skills 扫描 API，并让前端优先读取真实扫描结果，API 不可用时回退 mock 数据。

**Architecture:** 新增 `server/` 作为 Express + TypeScript 后端，只负责只读扫描和返回 JSON。扫描逻辑放在 `server/services/skillScanner.ts` 并用 Vitest 覆盖，前端通过 `src/services/skillsApi.ts` 加载 `/api/skills`，保留现有 mock 作为兜底。

**Tech Stack:** Vue 3、Vite、TypeScript、Monaco Editor、Node.js、Express、Vitest。

## Global Constraints

- 所有解释和注释使用中文。
- JavaScript / TypeScript 不使用分号。
- 使用 2 空格缩进。
- 变量和函数使用 camelCase。
- 常量使用 UPPER_SNAKE_CASE。
- 外部 API 调用必须限频；本阶段只访问本地文件系统，不调用外部 API。
- 本阶段只做只读扫描，不做真实写入、SQLite、tokenizer 或日志解析。

---

## File Structure

- `server/index.ts`：Express 入口，提供 `/api/health` 和 `/api/skills`。
- `server/config/skillDirs.ts`：集中生成默认扫描目录。
- `server/services/skillScanner.ts`：扫描目录、解析 `SKILL.md`、估算 token 和文件数。
- `server/services/skillScanner.test.ts`：用临时目录覆盖扫描器行为。
- `src/services/skillsApi.ts`：前端读取 API，失败时抛出错误由页面回退 mock。
- `src/types/skill.ts`：补充真实来源字段。
- `vite.config.ts`：开发期代理 `/api` 到后端。

## Tasks

### Task 1: 只读扫描器

**Files:**
- Create: `server/services/skillScanner.test.ts`
- Create: `server/services/skillScanner.ts`
- Create: `server/config/skillDirs.ts`
- Modify: `src/types/skill.ts`

**Interfaces:**
- Produces: `scanSkillDirectories(directories: SkillDirectoryConfig[]): Promise<Skill[]>`
- Produces: `getDefaultSkillDirectories(projectRoot: string, homeDir?: string): SkillDirectoryConfig[]`

- [x] 先写失败测试：从包含 `SKILL.md` 的目录读取 name、description、content、fileCount 和 sourcePath。
- [x] 先写失败测试：跳过没有 `SKILL.md` 的目录，缺失扫描根目录不报错。
- [x] 实现扫描器，让测试通过。

### Task 2: Express API

**Files:**
- Create: `server/index.ts`
- Modify: `package.json`
- Modify: `vite.config.ts`

**Interfaces:**
- Produces: `GET /api/health`
- Produces: `GET /api/skills`

- [x] 新增 `dev:server`、`dev:client`、`dev` 脚本。
- [x] Express 监听 `127.0.0.1:19993`。
- [x] Vite 监听 `127.0.0.1:19992` 并代理 `/api`。

### Task 3: 前端 API 优先加载

**Files:**
- Create: `src/services/skillsApi.ts`
- Modify: `src/App.vue`
- Modify: `src/style.css`
- Modify: `README.md`

**Interfaces:**
- Consumes: `GET /api/skills`
- Produces: 页面数据源状态：真实扫描 / mock fallback / 加载失败提示

- [x] 前端挂载时请求 API。
- [x] API 返回非空数组时使用真实数据。
- [x] API 不可用或空数组时保留 mock 数据并展示状态。
- [x] 更新 README 运行与验证说明。

### Task 4: 验证与提交

- [x] 运行 `npm run test`。
- [x] 运行 `npm run build`。
- [x] 运行 `npm audit --json`。
- [x] 启动 `npm run dev`，验证 `/api/health`、`/api/skills` 和页面加载。
- [x] 提交 `feat: 添加本地 skills 扫描 API`。
