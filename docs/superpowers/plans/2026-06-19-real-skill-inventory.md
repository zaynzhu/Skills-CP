# 真实 Skill Inventory 实施记录

## 目标

用本机目录和插件配置替代 mock inventory，明确区分可编辑内容与包管理内容。

## 完成项

- [x] 扫描 Claude、Codex、Agents 的全局与当前项目 skill 目录
- [x] 解析 Codex `config.toml` 中的插件配置并定位当前安装目录
- [x] 解析 Claude 插件安装记录与启用状态
- [x] 使用 YAML 解析 `SKILL.md` frontmatter
- [x] 标记来源、版本、作用域、管理状态和同名数量
- [x] 移除 mock 回退和前端内存开关
- [x] 系统与插件管理内容在前端只读，并由 API 拒绝写入
- [x] 增加真实 inventory 筛选

## 验证

- [x] 单元测试覆盖插件发现、多行 description、重复标记和写权限判断
- [x] `npm run test`
- [x] `npm run build`
- [x] 真实 API inventory 与只读写保护验证
- [x] 桌面和移动端浏览器验证
