<div align="center">

# 🛠️ Skills-CP

本地 skill 管理面板 · 让 Claude Code / Codex / Agents 的 skill 可视、可改、可追踪

[![License](https://img.shields.io/badge/license-待添加-lightgrey)](#-license)
[![Stars](https://img.shields.io/github/stars/zaynzhu/Skills-CP)](https://github.com/zaynzhu/Skills-CP/stargazers)
[![Forks](https://img.shields.io/github/forks/zaynzhu/Skills-CP)](https://github.com/zaynzhu/Skills-CP/forks)
[![Issues](https://img.shields.io/github/issues/zaynzhu/Skills-CP)](https://github.com/zaynzhu/Skills-CP/issues)
[![Last Commit](https://img.shields.io/github/last-commit/zaynzhu/Skills-CP)](https://github.com/zaynzhu/Skills-CP/commits)
[![Release](https://img.shields.io/github/v/release/zaynzhu/Skills-CP)](https://github.com/zaynzhu/Skills-CP/releases)

[中文](README.md) | [English](README_EN.md)

</div>

---

> [!TIP]
> Skills-CP 是一个**纯本地**的单用户开发者工具面板：直接读写本机目录与配置文件，展示真实扫描结果，读取失败就报错，**不回退 mock 数据**。所有改动面向本机单用户，不涉及多租户或鉴权。

## ✨ Features

- **真实 skill inventory** -- 扫描 Claude / Codex / Agents 的全局、项目与插件目录，解析 `SKILL.md` frontmatter，统计文件数与 token 成本
- **编辑 / 备份 / 恢复** -- Monaco Editor 查看 `SKILL.md`，可编辑目录原子保存，自动生成 `SKILL.md.bak-时间戳` 备份历史，一键恢复
- **插件启用切换** -- Codex / Claude 插件真实启用 / 禁用，修改前自动备份 `config.toml` / `installed_plugins.json`，并标注新会话生效
- **token 成本估算** -- 用 `o200k_base` tokenizer 统计 `SKILL.md` 基础成本与引用文本潜在成本，排除自引用与越界文件
- **使用统计** -- 读取近 90 天本机会话日志，把调用事件归属回 inventory 里的 skill，标注无法归属的历史调用
- **实时调用监控** -- SSE 推送最近 10 分钟活跃 Claude 会话的 skill 调用，区分 AI 主动调用与用户斜杠命令（skill / 内置），彩色标签标注来源
- **路径安全边界** -- 所有写操作校验目标路径仍在允许 root 内，拒绝符号链接绕过；系统级与插件管理 skill 前后端共同限制为只读
- **跨平台** -- 同时兼容 Windows 与 macOS / Linux，路径分隔符与绝对路径判定按平台处理

## 🚀 Quick Start

```bash
npm install
npm run dev
```

启动后访问前端 [http://127.0.0.1:22000](http://127.0.0.1:22000)，后端运行在 `http://127.0.0.1:22001`（前端代理 `/api` 到后端）。

```bash
# 验证后端健康
curl http://127.0.0.1:22001/api/health
# 实时 skill 调用流（SSE，连接后先回填 snapshot 再推增量）
curl -N http://127.0.0.1:22001/api/usage/live
```

## 📦 Installation

```bash
# 1. 克隆
git clone https://github.com/zaynzhu/Skills-CP.git
cd Skills-CP

# 2. 安装依赖
npm install

# 3. 启动开发服务（前后端并发）
npm run dev
```

单独运行某一侧：

```bash
npm run dev:client   # 仅前端 Vite (22000)
npm run dev:server   # 仅后端 tsx watch (22001)
```

## 💡 Usage

**查看本机所有 skill** -- 打开面板，左侧列表按 token 成本降序展示真实来源（全局 / 项目 / 插件 / 自定义），支持按名称、插件、来源、路径筛选。

**编辑并备份 skill** -- 选中用户或项目级 skill，在右侧 Monaco Editor 修改 `SKILL.md`，保存即生成带时间戳的备份；从备份历史一键恢复，覆盖前再备份一次。

**实时观察调用** -- 切换到"实时"视图，秒级看到本机 Claude 会话刚触发的 skill 调用，AI 主动调用（`Skill` 工具）与斜杠命令分别用紫 / 绿 / 灰标签标注。

## 🏗️ Architecture

双进程 + 共享类型：

- **后端** `server/index.ts` -- 单文件 Express 应用，扁平路由，业务逻辑下沉到 `server/services/`（每个服务有同名 `.test.ts` 作为行为契约）
- **前端** `src/` -- Vue 3 `<script setup>`，`App.vue` 承载主要状态与交互
- **共享类型** `src/types/skill.ts` -- 前后端共用，改类型同时影响两端

核心数据流：`discoverSkillDirectories` → `scanSkillDirectories` → `Skill[]` → 前端列表。写操作经 `pathGuard` 校验只读边界与符号链接绕过。

详见 [CLAUDE.md](CLAUDE.md) 与 [docs/superpowers/specs/](docs/superpowers/specs/)。

## 📚 Documentation

| 文档 | 内容 |
|------|------|
| [CLAUDE.md](CLAUDE.md) | 项目架构、扫描流水线、路径安全、跨平台约定、编码规范 |
| [docs/superpowers/specs/](docs/superpowers/specs/) | 各功能设计文档（实时监控、自定义目录等） |
| [docs/superpowers/plans/](docs/superpowers/plans/) | 各功能实现计划 |

## ⚖️ Comparison

| 能力 | 手动命令行管理 | 通用文件管理器 | Skills-CP |
|------|:---:|:---:|:---:|
| 多来源 skill 统一扫描 | ❌ | ❌ | ✅ |
| 插件启用 / 禁用 + 配置备份 | ❌ | ❌ | ✅ |
| token 成本估算 | ❌ | ❌ | ✅ |
| 使用统计（90 天日志） | ❌ | ❌ | ✅ |
| 实时调用监控（SSE） | ❌ | ❌ | ✅ |
| 编辑 + 备份 + 恢复 | ⚠️ 手动 | ⚠️ 无备份历史 | ✅ |
| 路径安全 / 只读边界 | ❌ | ❌ | ✅ |

## 🗺️ Roadmap

- [ ] 将列表接口与 `SKILL.md` 内容接口拆开，降低大型 inventory 首屏载荷
- [ ] 将日志统计持久化到 SQLite，支持时间趋势和更长周期
- [ ] 增加 profile 管理和模板生成器
- [ ] 实时监控加心跳（后端 `: ping` + 前端看门狗），改善 dev 代理后端重启时的静默停滞

## 🤝 Contributing

```bash
git checkout -b feat/your-feature
# 改动后验证
npm run test
npm run build
git commit -m "feat: 简述"
git push -u origin feat/your-feature
```

提交信息用 `type: 中文描述` 格式（`feat` / `fix` / `docs` / `refactor` / `test` / `chore` 等）。改某个后端服务时，对应 `.test.ts` 是行为契约，优先看测试再动手。

## ⭐ Star History

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/svg?repos=zaynzhu/Skills-CP&type=Date">
  <img alt="Star History" src="https://api.star-history.com/svg?repos=zaynzhu/Skills-CP&type=Date">
</picture>

## 🙏 Contributors

<a href="https://github.com/zaynzhu/Skills-CP/graphs/contributors">
  <img src="https://contrib.rocks/image?repo=zaynzhu/Skills-CP" />
</a>

## 📄 License

本项目尚未添加许可证文件。如需开源使用，请添加 `LICENSE`（推荐 MIT），随后 README 顶部的 License 徽章会自动可链接。