<div align="center">

# 🛠️ Skills-CP

Local skill management panel · Visualize, edit, and track Claude Code / Codex / Agents skills

[![License](https://img.shields.io/badge/license-TBD-lightgrey)](#-license)
[![Stars](https://img.shields.io/github/stars/zaynzhu/Skills-CP)](https://github.com/zaynzhu/Skills-CP/stargazers)
[![Forks](https://img.shields.io/github/forks/zaynzhu/Skills-CP)](https://github.com/zaynzhu/Skills-CP/forks)
[![Issues](https://img.shields.io/github/issues/zaynzhu/Skills-CP)](https://github.com/zaynzhu/Skills-CP/issues)
[![Last Commit](https://img.shields.io/github/last-commit/zaynzhu/Skills-CP)](https://github.com/zaynzhu/Skills-CP/commits)
[![Release](https://img.shields.io/github/v/release/zaynzhu/Skills-CP)](https://github.com/zaynzhu/Skills-CP/releases)

[中文](README.md) | [English](README_EN.md)

</div>

---

> [!TIP]
> Skills-CP is a **fully local**, single-user developer panel: it reads and writes real on-disk directories and config files, shows real scan results, and errors explicitly on read failure — **never falls back to mock data**. Built for one local user, no multi-tenancy or auth.

## ✨ Features

- **Real skill inventory** -- Scans Claude / Codex / Agents global, project, and plugin directories; parses `SKILL.md` frontmatter; counts files and token cost
- **Edit / Backup / Restore** -- Monaco Editor for `SKILL.md`; atomic saves for editable directories with auto `SKILL.md.bak-<timestamp>` history; one-click restore
- **Plugin enable/disable** -- Real Codex / Claude plugin toggling with auto backup of `config.toml` / `installed_plugins.json`, noting new-session effect
- **Token cost estimation** -- `o200k_base` tokenizer for `SKILL.md` base cost and potential reference cost, excluding self-references and out-of-bound files
- **Usage statistics** -- Reads last 90 days of local session logs, attributes invocations back to inventory skills, flags unmatched historical calls
- **Live invocation monitor** -- SSE pushes recent-10-min active Claude session skill calls, distinguishing AI-initiated calls from slash commands (skill / builtin) with colored tags
- **Path safety boundary** -- All writes verify the resolved path stays inside an allowed root; rejects symlink bypass; system-level and plugin-managed skills are read-only on both ends
- **Cross-platform** -- Windows and macOS / Linux compatible; path separators and absolute-path checks handled per platform

## 🚀 Quick Start

```bash
npm install
npm run dev
```

Then open [http://127.0.0.1:22000](http://127.0.0.1:22000); the backend runs on `http://127.0.0.1:22001` (the frontend proxies `/api` to it).

```bash
# Health check
curl http://127.0.0.1:22001/api/health
# Live skill stream (SSE: backfills snapshot, then pushes increments)
curl -N http://127.0.0.1:22001/api/usage/live
```

## 📦 Installation

```bash
# 1. Clone
git clone https://github.com/zaynzhu/Skills-CP.git
cd Skills-CP

# 2. Install dependencies
npm install

# 3. Start dev servers (frontend + backend concurrently)
npm run dev
```

Run one side only:

```bash
npm run dev:client   # frontend Vite only (22000)
npm run dev:server   # backend tsx watch only (22001)
```

## 💡 Usage

**Browse all local skills** -- The left list shows real sources (global / project / plugin / custom) sorted by token cost, filterable by name, plugin, source, or path.

**Edit and back up skills** -- Select a user or project skill, edit `SKILL.md` in the Monaco Editor on the right; saving produces a timestamped backup; restore from history with another backup before overwrite.

**Watch invocations live** -- Switch to the "Live" view to see recent skill calls from local Claude sessions in seconds; AI-initiated calls (`Skill` tool) and slash commands are tagged in purple / green / gray.

## 🏗️ Architecture

Dual-process with shared types:

- **Backend** `server/index.ts` -- Single-file Express app, flat routes, logic in `server/services/` (each has a matching `.test.ts` as a behavior contract)
- **Frontend** `src/` -- Vue 3 `<script setup>`; `App.vue` holds main state and interaction
- **Shared types** `src/types/skill.ts` -- shared by both ends; a type change affects both

Core flow: `discoverSkillDirectories` → `scanSkillDirectories` → `Skill[]` → frontend list. Writes go through `pathGuard` for read-only boundaries and symlink bypass.

See [CLAUDE.md](CLAUDE.md) and [docs/superpowers/specs/](docs/superpowers/specs/).

## 📚 Documentation

| Doc | Content |
|-----|---------|
| [CLAUDE.md](CLAUDE.md) | Architecture, scan pipeline, path safety, cross-platform conventions, coding rules |
| [docs/superpowers/specs/](docs/superpowers/specs/) | Design docs per feature (live monitor, custom dirs, etc.) |
| [docs/superpowers/plans/](docs/superpowers/plans/) | Implementation plans per feature |

## ⚖️ Comparison

| Capability | Manual CLI | Generic file manager | Skills-CP |
|------------|:---:|:---:|:---:|
| Unified multi-source scan | ❌ | ❌ | ✅ |
| Plugin enable/disable + config backup | ❌ | ❌ | ✅ |
| Token cost estimation | ❌ | ❌ | ✅ |
| Usage stats (90-day logs) | ❌ | ❌ | ✅ |
| Live invocation monitor (SSE) | ❌ | ❌ | ✅ |
| Edit + backup + restore | ⚠️ manual | ⚠️ no history | ✅ |
| Path safety / read-only boundary | ❌ | ❌ | ✅ |

## 🗺️ Roadmap

- [ ] Split list and `SKILL.md` content endpoints to reduce first-paint load for large inventories
- [ ] Persist usage stats to SQLite for time trends and longer periods
- [ ] Add profile management and template generator
- [ ] Heartbeat for live monitor (backend `: ping` + frontend watchdog) to fix the dev-proxy silent stall on backend restart

## 🤝 Contributing

```bash
git checkout -b feat/your-feature
# Verify after changes
npm run test
npm run build
git commit -m "feat: short description"
git push -u origin feat/your-feature
```

Commit messages use the `type: description` format (`feat` / `fix` / `docs` / `refactor` / `test` / `chore`, etc.). When touching a backend service, its matching `.test.ts` is the behavior contract — read the test first.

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

This project has no license file yet. To use it as open source, add a `LICENSE` (MIT recommended); the License badge at the top will then be linkable.