# Skills-CP

Skills-CP 是一个本地开发者工具面板，用来管理 Claude Code / Codex skills。

当前阶段已经接入本地扫描、真实保存和备份历史 API：优先扫描本机 skills 目录，后端不可用或未扫描到结果时回退 mock 数据。

## 当前功能

- 左侧展示本地扫描到的 skills，后端不可用时展示 5 个 mock skill
- 展示 skill 名称、类型、token 估算、最近修改时间、启用状态和文件数
- 只读扫描 `~/.claude/skills`、`~/.codex/skills`、项目 `.claude/skills`、项目 `.codex/skills`
- 右侧用 Monaco Editor 编辑当前选中 skill 的 `SKILL.md`
- 点击保存后真实写入扫描到的 `SKILL.md`，写入前自动生成 `SKILL.md.bak-时间戳` 备份
- 编辑器下方展示当前 skill 的备份历史，按时间从新到旧排列
- 备份文件不计入 skill 文件数
- 顶部输入用户消息后可试触发 skill
- 关闭的 skill 不参与试触发
- 命中的 skill 会在列表中高亮，并展示模拟触发结果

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
curl --get --data-urlencode "sourcePath=/完整路径/skill-name" http://127.0.0.1:22001/api/skills/backups
```

## 验证

```bash
npm run test
npm run build
```

## 后续规划

- 支持自定义扫描目录
- 接入 tokenizer 估算真实 token 成本
- 支持从备份恢复 `SKILL.md`
- 解析 Claude Code / Codex 会话日志
- 增加使用统计、profile 管理和模板生成器
