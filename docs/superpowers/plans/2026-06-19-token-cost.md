# Skill Token 成本实施记录

## 目标

用真实 tokenizer 替换字符数除以四的粗略算法，并区分基础加载成本与潜在引用成本。

## 统计口径

- Codex：使用 GPT-5 对应的 `o200k_base` 原生编码
- Claude：使用 `o200k_base` 作为可比较的代理编码，不声称为 Claude 原生精确值
- 常驻索引估算：标准化后的 name、description 和 source path
- 基础成本：完整 `SKILL.md`
- 潜在引用：`SKILL.md` 直接链接或反引号提及的本地文本文件
- 列表按基础 `SKILL.md` 成本排序，不把潜在引用上限冒充单次触发成本

## 安全边界

- [x] 只读取 skill 集合目录范围内的引用
- [x] 跳过凭证、密钥、token、cookie 和 `.env` 路径
- [x] 跳过二进制、超过 1 MB、不存在和越界文件
- [x] 排除 `SKILL.md` 自引用，避免重复计数
- [x] 未被直接引用的文件不计入

## 完成项

- [x] 接入 `tiktoken` GPT-5 编码
- [x] 接入 Markdown AST 引用解析
- [x] inventory 返回 token 成本分解与引用文件明细
- [x] 日志统计使用轻量 inventory，不重复运行 tokenizer
- [x] 前端展示原生 / 代理口径、成本分解和折叠引用明细

## 验证

- [x] 英文与中文 tokenizer 基准测试
- [x] 链接、反引号、跨 skill 引用与安全跳过测试
- [x] 真实 67 条 inventory 成本和耗时验证
- [x] 桌面和移动端浏览器验证
- [x] `npm run test`
- [x] `npm run build`
