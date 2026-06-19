# 自定义 Skill 扫描目录设计

## 目标

让用户从 Skills-CP 页面添加任意本地 skill 目录，并让其中的真实 `SKILL.md` 立即进入现有 inventory、token 统计、编辑、备份和触发模拟链路。

## 范围

- 接受一个包含 `SKILL.md` 的单 skill 目录，或包含多个 skill 子目录的根目录。
- 配置保存在 `~/.skills-cp/config.json`，不依赖数据库。
- 添加和移除只修改 Skills-CP 配置，不创建、移动或删除 skill 文件。
- 自定义来源默认为启用、可编辑、用户级，来源类型使用现有 `custom`。
- 本阶段不实现目录选择器、profile、目录排序和按目录启用/禁用。

## 数据模型

配置文件只保存规范化后的真实路径：

```json
{
  "customSkillDirectories": [
    "/Users/example/my-skills"
  ]
}
```

接口返回目录展示信息：

```ts
interface CustomSkillDirectory {
  path: string
  label: string
  available: boolean
}
```

`label` 由后端根据目录名生成，`available` 用于识别配置后被移动或删除的路径。

## 后端

新增 `customSkillDirectories` 服务，负责读取、校验和原子写入配置。添加目录时必须满足：路径为绝对路径、真实存在、类型为目录、未重复、不与内置或插件扫描根目录存在父子重叠。符号链接会解析为真实路径后保存，避免同一路径以多个别名重复加入。

即使用户手工修改配置，目录发现阶段也会再次过滤与受管理来源重叠的路径。新增三个接口：

- `GET /api/settings/skill-directories`：读取自定义目录列表。
- `POST /api/settings/skill-directories`：添加 `{ path }`。
- `DELETE /api/settings/skill-directories`：移除 `{ path }`。

无效路径返回 `400`，不存在返回 `404`，重复目录返回 `409`。删除不存在的配置保持幂等并返回 `changed: false`。

`discoverSkillDirectories` 在默认目录和插件目录之后合并自定义目录。每个目录生成稳定 `sourceId`，标记 `editable: true`、`managed: false`、`scope: 'user'`。

## 前端

左侧 inventory 标题区增加“目录”控制。展开后显示：

- 一个绝对路径输入框和添加按钮。
- 已保存目录的路径、可用状态和移除图标。
- 移除操作的行内确认，明确只取消扫描，不删除文件。

添加或移除成功后同时刷新目录列表和真实 inventory。失败时展示后端中文错误，输入内容保留以便修正。

## 验证

- 单元测试覆盖配置读写、绝对路径、文件路径、缺失路径、重复目录、符号链接规范化和幂等移除。
- inventory 测试确认自定义目录被合并且保持可编辑。
- 使用临时目录通过真实 API 添加、扫描、移除，确认磁盘 skill 文件仍存在。
- 在桌面和 `390px` 视口验证展开、添加、确认移除和无横向溢出。
