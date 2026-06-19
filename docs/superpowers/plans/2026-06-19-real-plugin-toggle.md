# 真实插件启用状态实施记录

## 目标

通过 Claude 与 Codex 的真实配置切换插件状态，不再使用前端内存开关。

## 完成项

- [x] Codex 定位目标插件配置段，只修改对应 `enabled` 字段
- [x] Claude 结构化更新 `settings.json` 的 `enabledPlugins`
- [x] 修改前生成带时间戳的配置备份
- [x] 使用同目录临时文件原子替换配置
- [x] 串行化配置写入，避免并发覆盖
- [x] 未安装或未配置插件拒绝修改
- [x] 前端显示受影响 skill 数量并要求二次确认
- [x] 状态修改后重新读取真实 inventory

## 验证

- [x] 临时 Codex 配置修改、注释保留和备份验证
- [x] 临时 Claude settings 修改、其他字段保留和备份验证
- [x] 真实配置哈希无写入验证
- [x] API 参数错误与未知插件验证
- [x] 桌面和移动端确认流程验证
- [x] `npm run test`
- [x] `npm run build`
