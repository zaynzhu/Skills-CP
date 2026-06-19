# Skill 备份恢复实现计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 允许用户从真实 `SKILL.md.bak-*` 恢复可编辑 skill，同时在覆盖前备份当前内容。

**Architecture:** 后端新增独立恢复服务，负责校验 skill 根目录、限制备份文件名并复用安全写入服务完成恢复。前端在版本列表中提供行内确认，成功后重新扫描 inventory 和备份列表，确保编辑器、token 成本和更新时间都来自真实文件。

**Tech Stack:** Node.js、Express、TypeScript、Vue 3、Vitest、Monaco Editor

## Global Constraints

- JavaScript / TypeScript 不使用分号，使用 2 空格缩进。
- 注释和界面文案使用中文，代码标识符使用英文。
- 系统与插件管理的 skill 保持只读。
- 浏览器验证只使用临时项目级 skill，不修改真实用户 skill。

---

### Task 1: 安全恢复服务

**Files:**
- Create: `server/services/skillBackupRestore.ts`
- Create: `server/services/skillBackupRestore.test.ts`
- Modify: `server/services/skillWriter.ts`
- Modify: `server/services/skillWriter.test.ts`

**Interfaces:**
- Consumes: `writeSkillContent({ skillPath, content, allowedRoots })`
- Produces: `restoreSkillBackup({ skillPath, backupFileName, allowedRoots })`

- [ ] **Step 1: 写恢复成功与安全备份测试**

创建临时 skill，断言目标备份覆盖 `SKILL.md`，同时新生成的备份保留覆盖前内容。

- [ ] **Step 2: 运行测试并确认功能缺失导致失败**

Run: `npx vitest run server/services/skillBackupRestore.test.ts`

Expected: FAIL，原因是恢复服务尚不存在。

- [ ] **Step 3: 写路径和文件名护栏测试**

断言 `../SKILL.md.bak-*`、非备份文件名、允许根目录外路径和不存在的备份均被拒绝。

- [ ] **Step 4: 实现最小恢复服务和原子写入**

恢复服务只读取 skill 目录直属的 `SKILL.md.bak-*`；写入服务先复制当前文件，再以同目录临时文件加 `rename` 原子替换，并保留原文件权限。

- [ ] **Step 5: 运行服务测试**

Run: `npx vitest run server/services/skillBackupRestore.test.ts server/services/skillWriter.test.ts`

Expected: PASS。

### Task 2: 恢复 API

**Files:**
- Modify: `server/index.ts`

**Interfaces:**
- Consumes: `POST /api/skills/backups/restore` body `{ sourcePath, backupFileName }`
- Produces: `{ skillFilePath, backupPath, updatedAt, restoredFrom }`

- [ ] **Step 1: 增加请求字段校验和可编辑性校验**

无效请求返回 `400`，系统或插件管理路径返回 `403`，不存在备份返回 `404`。

- [ ] **Step 2: 接入恢复服务并保留结构化错误状态**

只把预期的恢复错误映射到其状态码，未知错误返回 `500`。

- [ ] **Step 3: 使用临时 skill 验证真实 HTTP 链路**

Run: `curl -X POST http://127.0.0.1:22001/api/skills/backups/restore ...`

Expected: 当前内容恢复为历史版本，覆盖前内容出现在新的备份中。

### Task 3: 前端恢复交互

**Files:**
- Modify: `src/services/skillsApi.ts`
- Modify: `src/App.vue`
- Modify: `src/style.css`

**Interfaces:**
- Consumes: `restoreSkillBackupFromApi(sourcePath, backupFileName)`
- Produces: 版本行恢复按钮、行内二次确认、恢复后的真实数据刷新和结果提示。

- [ ] **Step 1: 增加恢复 API client**

失败时优先展示后端中文错误，成功时返回恢复来源和安全备份路径。

- [ ] **Step 2: 增加行内确认和并发状态**

点击恢复图标后显示“当前内容会先备份”，确认期间禁用重复操作，切换 skill 时取消待确认状态。

- [ ] **Step 3: 恢复成功后重新扫描**

调用 `loadSkillData()`，刷新编辑器内容、token 成本、更新时间和备份列表，并显示“已恢复历史版本，原内容已备份”。

- [ ] **Step 4: 补充桌面与窄屏样式**

版本行保持稳定三列；确认区在窄屏纵向排列，不产生横向溢出。

### Task 4: 验证、文档和提交

**Files:**
- Modify: `README.md`

- [ ] **Step 1: 浏览器验证临时 skill**

在 `http://127.0.0.1:22000/` 搜索临时 skill，通过界面完成恢复，确认 Monaco 内容和备份数量刷新；随后删除 fixture 并刷新页面。

- [ ] **Step 2: 执行完整验证**

Run: `npm test && npm run build && npm audit --audit-level=high && git diff --check`

Expected: 全部命令退出码为 `0`。

- [ ] **Step 3: 更新 README 并提交**

Run: `git commit -m "feat: 支持从备份恢复 skill"`

