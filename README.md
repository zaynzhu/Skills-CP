# Skills-CP

Skills-CP 是一个本地开发者工具面板，用来管理 Claude Code / Codex skills。

当前阶段已经接入真实 skill inventory、自定义扫描目录、真实保存、备份历史与恢复 API。页面数据来自本机目录与插件配置，读取失败时明确报错，不再回退 mock 数据。

## 当前功能

- 扫描 Claude、Codex、Agents 的全局与当前项目 skill 目录
- 从页面添加或移除任意本地 skill 扫描目录，配置原子写入 `~/.skills-cp/config.json`
- 自定义目录支持单个 skill 根目录或多 skill 集合目录；移除配置不会删除真实文件
- 拒绝与系统、内置或插件管理目录存在父子重叠的自定义来源，避免绕过只读边界
- 从 `~/.codex/config.toml` 读取 Codex 插件启用状态，并按插件 manifest 扫描当前版本声明的 skill
- 从 Claude `installed_plugins.json` 和 `settings.json` 读取插件安装与启用状态，并排除其他 Agent 的插件副本
- 使用 YAML 解析完整 frontmatter，支持多行 description
- 使用 GPT-5 对应的 `o200k_base` tokenizer 统计 Codex `SKILL.md`；Claude 使用同一编码作为跨平台代理口径
- 分开展示常驻索引估算、`SKILL.md` 基础成本、直接提及文本的潜在引用成本和潜在上限
- 使用 Markdown AST 解析链接与反引号路径，排除自引用、未引用文件、二进制、敏感文件和目录越界
- 展示真实来源、插件版本、作用域、配置状态、文件数和 token 成本
- 标记跨平台或跨目录的同名 skill，并支持按名称、插件、来源和路径筛选
- 右侧用 Monaco Editor 查看当前选中 skill 的 `SKILL.md`
- 用户和项目目录中的 skill 可编辑；系统与插件管理的 skill 由前后端共同限制为只读
- Claude 与 Codex 插件支持真实启用/禁用，修改前自动备份对应配置文件
- 插件状态操作会提示受影响的 skill 数量，并明确说明新会话生效
- 读取最近 90 天的 Claude Code / Codex 本机会话日志，统计真实 skill 调用次数、会话数和最近使用时间
- Claude 只统计 `Skill` 工具调用，Codex 只统计读取型工具实际打开 `SKILL.md` 的证据
- 日志按文件修改时间和大小增量缓存，界面保留无法归属到当前 inventory 的历史调用数量
- 支持按“90 天已用 / 90 天未见”筛选 skill
- 实时展示最近 10 分钟活跃 Claude 会话的 skill 调用，经 SSE 推送，区分 AI 主动调用（`Skill` 工具）与用户斜杠命令（skill 类 / 内置命令），用彩色标签标注来源
- 保存可编辑 skill 前自动生成 `SKILL.md.bak-时间戳` 备份
- 编辑器下方展示当前 skill 的备份历史，按时间从新到旧排列
- 支持从任一 `SKILL.md.bak-*` 恢复，覆盖前再次备份当前版本
- 保存和恢复使用同目录临时文件原子替换，并拒绝目录越界与符号链接绕过
- 备份文件不计入 skill 文件数
- 顶部保留关键词规则模拟，界面明确标注它不代表真实 Agent 决策

## 运行

```bash
npm install
npm run dev
```

默认端口：

- 前端：http://127.0.0.1:22000
- 后端：http://127.0.0.1:22001

健康检查：

```bash
curl http://127.0.0.1:22001/api/health
curl http://127.0.0.1:22001/api/skills
curl http://127.0.0.1:22001/api/usage/skills
curl http://127.0.0.1:22001/api/settings/skill-directories
curl -X POST http://127.0.0.1:22001/api/settings/skill-directories \
  -H 'Content-Type: application/json' \
  -d '{"path":"/完整路径/my-skills"}'
curl -X DELETE http://127.0.0.1:22001/api/settings/skill-directories \
  -H 'Content-Type: application/json' \
  -d '{"path":"/完整路径/my-skills"}'
curl --get --data-urlencode "sourcePath=/完整路径/skill-name" http://127.0.0.1:22001/api/skills/backups
curl -X POST http://127.0.0.1:22001/api/skills/backups/restore \
  -H 'Content-Type: application/json' \
  -d '{"sourcePath":"/完整路径/skill-name","backupFileName":"SKILL.md.bak-时间戳"}'
curl -X PATCH http://127.0.0.1:22001/api/plugins/enabled \
  -H 'Content-Type: application/json' \
  -d '{"platform":"codex","pluginId":"插件名@市场名","enabled":false}'
# 实时 skill 调用流（SSE，连接后先回填 snapshot 再推增量）
curl -N http://127.0.0.1:22001/api/usage/live
```

## 验证

```bash
npm run test
npm run build
```

## 后续规划

- 将列表接口与 `SKILL.md` 内容接口拆开，降低大型 inventory 的首屏载荷
- 将日志统计持久化到 SQLite，支持时间趋势和更长周期
- 增加 profile 管理和模板生成器
