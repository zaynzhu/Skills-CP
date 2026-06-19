# 自定义 Skill 扫描目录实现计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 从 Skills-CP 页面持久化管理任意本地 skill 扫描目录，并立即接入真实 inventory。

**Architecture:** 新服务将规范化路径原子写入 `~/.skills-cp/config.json`，目录发现服务把这些路径转换为现有 `SkillDirectoryConfig`。前端通过独立 settings API 管理目录，成功后复用 `loadSkillData()` 重新扫描。

**Tech Stack:** Node.js、Express、TypeScript、Vue 3、Vitest、普通 CSS

## Global Constraints

- JavaScript / TypeScript 不使用分号，使用 2 空格缩进。
- 注释和界面文案使用中文，代码标识符使用英文。
- 移除配置绝不删除真实目录或文件。
- 系统与插件管理来源继续保持只读。
- 浏览器验证只使用临时目录并在结束后清理。

---

### Task 1: 自定义目录配置服务

**Files:**
- Create: `server/services/customSkillDirectories.ts`
- Create: `server/services/customSkillDirectories.test.ts`

**Interfaces:**
- Produces: `listCustomSkillDirectories(homeDir?)`
- Produces: `addCustomSkillDirectory({ directoryPath, homeDir?, reservedPaths? })`
- Produces: `removeCustomSkillDirectory({ directoryPath, homeDir? })`
- Produces: `CustomSkillDirectoryError`，包含 `statusCode`

- [x] **Step 1: 写配置读写失败测试**

覆盖添加真实目录后写入 JSON、列表返回规范化路径、移除后配置为空。

- [x] **Step 2: 运行测试确认模块缺失**

Run: `npx vitest run server/services/customSkillDirectories.test.ts`

Expected: FAIL，原因是配置服务尚不存在。

- [x] **Step 3: 写路径护栏测试**

覆盖相对路径 `400`、缺失路径 `404`、文件路径 `400`、重复或保留路径 `409`、符号链接保存真实路径、重复移除 `changed: false`。

- [x] **Step 4: 实现配置服务**

使用 `realpath` 和 `stat` 校验输入，以同目录临时文件加 `rename` 原子写入 `~/.skills-cp/config.json`，输出 `{ path, label, available }`。

- [x] **Step 5: 运行目标测试**

Run: `npx vitest run server/services/customSkillDirectories.test.ts`

Expected: PASS。

### Task 2: Inventory 与 API

**Files:**
- Modify: `server/services/skillInventory.ts`
- Modify: `server/services/skillInventory.test.ts`
- Modify: `server/index.ts`

**Interfaces:**
- Consumes: 已保存的自定义目录。
- Produces: `GET|POST|DELETE /api/settings/skill-directories`。

- [x] **Step 1: 写 inventory 失败测试**

在临时 home 配置自定义目录，断言 `discoverSkillDirectories` 返回 `sourceType: 'custom'`、稳定 `sourceId`、用户级和可编辑属性。

- [x] **Step 2: 运行测试确认尚未接入**

Run: `npx vitest run server/services/skillInventory.test.ts`

Expected: FAIL，目录列表中没有 `custom` 来源。

- [x] **Step 3: 合并自定义目录并添加 API**

添加目录前把当前默认与插件根目录作为 `reservedPaths`；接口映射 `400/404/409`，删除保持幂等。

- [x] **Step 4: 运行后端测试和类型检查**

Run: `npx vitest run server/services/customSkillDirectories.test.ts server/services/skillInventory.test.ts && npx tsc -p tsconfig.server.json --noEmit`

Expected: PASS。

### Task 3: 前端目录管理

**Files:**
- Create: `src/components/CustomDirectoryManager.vue`
- Modify: `src/services/skillsApi.ts`
- Modify: `src/App.vue`
- Modify: `src/style.css`

**Interfaces:**
- Produces: `loadCustomSkillDirectoriesFromApi()`、`addCustomSkillDirectoryFromApi(path)`、`removeCustomSkillDirectoryFromApi(path)`。
- Produces: 左栏目录管理区、添加状态、行内移除确认和 inventory 刷新。

- [x] **Step 1: 增加 settings API client**

读取后端中文错误，统一返回 `CustomSkillDirectory` 和 `changed`。

- [x] **Step 2: 增加紧凑目录管理区**

标题区使用目录图标控制展开；表单接受绝对路径；目录行显示状态和移除图标；确认文案明确不删除文件。

- [x] **Step 3: 接入刷新和并发状态**

添加或移除期间禁用重复操作，成功后并行刷新目录列表和 inventory，切换关闭管理区不丢输入。

- [x] **Step 4: 补充响应式样式**

桌面保持左栏信息密度，`390px` 下表单和确认按钮换行且页面无横向溢出。

### Task 4: 真实验证、文档与提交

**Files:**
- Modify: `README.md`
- Modify: `docs/superpowers/plans/2026-06-20-custom-skill-directories.md`

- [x] **Step 1: API 验证临时目录**

创建临时 skill 根目录，经 POST 添加后确认 `/api/skills` 出现 `custom` 来源，经 DELETE 移除后确认 skill 消失且原文件存在。

- [x] **Step 2: 浏览器验证完整交互**

在 `http://127.0.0.1:22000/` 添加临时目录、筛选 skill、确认移除，并检查桌面和 `390px` 视口。

- [x] **Step 3: 执行完整验证**

Run: `npm test && npm run build && npm audit --audit-level=high && git diff --check`

Expected: 全部命令退出码为 `0`。

- [x] **Step 4: 更新 README 并提交**

Run: `git commit -m "feat: 支持自定义 skill 扫描目录"`
