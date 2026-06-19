import type { Skill } from '../types/skill'

export const mockSkills: Skill[] = [
  {
    id: 'model-router',
    name: 'model-router',
    type: 'model',
    description: '当当前主模型不支持图片输入时，将截图、验证码、图表、UI 自动化截图交给支持视觉能力的模型处理。',
    tokenCount: 6800,
    fileCount: 5,
    updatedAt: '2026-06-18 22:40',
    enabled: true,
    content: `---
name: model-router
description: 当当前主模型不支持图片输入时，将截图、验证码、图表、UI 自动化截图交给支持视觉能力的模型处理。
---

# Model Router

当用户请求分析截图、验证码、图表或 UI 自动化截图，而当前主模型不支持图片输入时触发。

## 处理方式

- 判断用户消息是否依赖视觉输入
- 将图片相关上下文交给支持视觉能力的模型
- 返回结构化的视觉分析结果
`
  },
  {
    id: 'pdf-reader',
    name: 'pdf-reader',
    type: 'model',
    description: '当用户上传或分析 PDF，需要读取表格、图像、版式时触发。',
    tokenCount: 5400,
    fileCount: 4,
    updatedAt: '2026-06-17 18:12',
    enabled: true,
    content: `---
name: pdf-reader
description: 当用户上传或分析 PDF，需要读取表格、图像、版式时触发。
---

# PDF Reader

当用户需要分析 PDF 文件、提取表格、识别图像或检查版式时触发。

## 能力边界

- 读取 PDF 文本与表格
- 检查页面版式
- 提取需要人工复核的视觉线索
`
  },
  {
    id: 'code-review',
    name: 'code-review',
    type: 'user',
    description: '用于检查代码质量、潜在 bug、类型错误、可维护性问题。',
    tokenCount: 3900,
    fileCount: 3,
    updatedAt: '2026-06-16 09:35',
    enabled: true,
    content: `---
name: code-review
description: 用于检查代码质量、潜在 bug、类型错误、可维护性问题。
---

# Code Review

当用户要求 review、检查代码质量、寻找潜在 bug 或类型错误时触发。

## 输出要求

- 先列出风险和 bug
- 使用文件与行号定位问题
- 只在必要时补充总结
`
  },
  {
    id: 'git-helper',
    name: 'git-helper',
    type: 'user',
    description: '用于生成 commit message、查看 git diff、拆分原子提交。',
    tokenCount: 2600,
    fileCount: 2,
    updatedAt: '2026-06-15 21:08',
    enabled: true,
    content: `---
name: git-helper
description: 用于生成 commit message、查看 git diff、拆分原子提交。
---

# Git Helper

当用户需要查看 git diff、整理 commit message 或拆分原子提交时触发。

## 工作方式

- 先读取当前变更
- 按职责拆分提交
- 使用中文 commit message
`
  },
  {
    id: 'prompt-optimizer',
    name: 'prompt-optimizer',
    type: 'model',
    description: '用于优化提示词结构，降低 token 成本，提高指令清晰度。',
    tokenCount: 4700,
    fileCount: 6,
    updatedAt: '2026-06-14 14:28',
    enabled: true,
    content: `---
name: prompt-optimizer
description: 用于优化提示词结构，降低 token 成本，提高指令清晰度。
---

# Prompt Optimizer

当用户想优化提示词、减少 token 成本或提升指令清晰度时触发。

## 优化方向

- 压缩重复描述
- 明确成功标准
- 把隐含要求转成可执行步骤
`
  }
]
