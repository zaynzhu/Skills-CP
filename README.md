# Skills-CP

Skills-CP 是一个本地开发者工具面板，用来管理 Claude Code / Codex skills。

第一阶段先做纯前端 mock 版，不读取真实文件系统，不接 tokenizer，不接 SQLite。

## 当前功能

- 左侧展示 5 个 mock skill，默认按 token 估算降序排列
- 展示 skill 名称、类型、token 估算、最近修改时间、启用状态和文件数
- 右侧用 Monaco Editor 编辑当前选中 skill 的 `SKILL.md`
- 点击保存后更新前端状态并显示保存成功
- 顶部输入用户消息后可试触发 skill
- 关闭的 skill 不参与试触发
- 命中的 skill 会在列表中高亮，并展示模拟触发结果

## 运行

```bash
npm install
npm run dev -- --host 127.0.0.1 --port 19992
```

## 验证

```bash
npm run test
npm run build
```

## 后续规划

- 扫描 `~/.claude/skills` 和项目 `.claude/skills`
- 接入 tokenizer 估算真实 token 成本
- 真实读写 `SKILL.md` 并保存前自动备份
- 解析 Claude Code / Codex 会话日志
- 增加使用统计、profile 管理和模板生成器
