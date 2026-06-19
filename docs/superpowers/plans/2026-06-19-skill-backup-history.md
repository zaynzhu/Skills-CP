# Skill 备份历史实现计划

**目标：** 展示真实 skill 的 `SKILL.md.bak-*` 备份记录，并确保备份文件不影响 skill 文件数统计。

**范围：** 本阶段只提供备份历史读取和展示，不实现恢复、删除、SQLite 版本记录。

## 文件结构

- `server/services/skillBackups.ts`：校验路径并读取备份元数据。
- `server/services/skillBackups.test.ts`：验证排序、文件过滤和越权读取拒绝。
- `server/utils/pathGuard.ts`：复用 skill 路径边界校验。
- `server/index.ts`：新增 `GET /api/skills/backups`。
- `src/services/skillsApi.ts`：新增备份列表 API client。
- `src/App.vue`：展示备份时间、文件名和大小。
- `src/style.css`：补充版本列表样式和响应式布局。

## 验证标准

- [x] 备份按修改时间倒序展示。
- [x] 普通引用文件不出现在备份列表。
- [x] 默认扫描目录之外的路径被拒绝。
- [x] `SKILL.md.bak-*` 不计入 skill 文件数。
- [x] 保存真实 skill 后，备份列表自动刷新。
- [x] 桌面双栏独立滚动，窄屏没有横向溢出。
- [x] 测试、类型检查和生产构建通过。
