import { describe, expect, it } from 'vitest'
import { findTriggeredSkills } from './triggerMatcher'

const skills = [
  {
    id: 'vision-router',
    name: 'model-router',
    type: 'model',
    description: '处理图片输入、截图和 UI 自动化截图',
    tokenCount: 5600,
    fileCount: 4,
    updatedAt: '2026-06-18 09:20',
    enabled: true,
    content: '当主模型不支持图片时触发，处理截图、验证码、图表'
  },
  {
    id: 'git-helper',
    name: 'git-helper',
    type: 'user',
    description: '用于查看 git diff 和拆分原子提交',
    tokenCount: 2100,
    fileCount: 2,
    updatedAt: '2026-06-16 19:10',
    enabled: true,
    content: '生成 commit message，查看 git diff'
  },
  {
    id: 'pdf-reader',
    name: 'pdf-reader',
    type: 'model',
    description: '读取 PDF 表格、图像和版式',
    tokenCount: 4300,
    fileCount: 3,
    updatedAt: '2026-06-17 12:40',
    enabled: false,
    content: '分析 PDF 文件'
  }
] as const

describe('findTriggeredSkills', () => {
  it('按命中关键词数量降序返回可触发 skill', () => {
    const matches = findTriggeredSkills('帮我看一下截图和 UI 自动化截图', [...skills])

    expect(matches.map((match) => match.skill.id)).toEqual(['vision-router'])
    expect(matches[0].score).toBeGreaterThan(1)
  })

  it('跳过已经关闭的 skill', () => {
    const matches = findTriggeredSkills('分析 PDF 表格和图像', [...skills])

    expect(matches).toEqual([])
  })

  it('空输入不返回触发结果', () => {
    const matches = findTriggeredSkills('   ', [...skills])

    expect(matches).toEqual([])
  })

  it('连续中文输入也能按短语片段命中', () => {
    const matches = findTriggeredSkills('帮我生成一张图片', [
      {
        id: 'imagegen',
        name: 'imagegen',
        type: 'model',
        description: '生成或编辑图片',
        tokenCount: 3200,
        fileCount: 1,
        updatedAt: '2026-06-19 10:20',
        enabled: true,
        content: '用于生成图片、编辑图片和制作视觉素材'
      }
    ])

    expect(matches.map((match) => match.skill.id)).toEqual(['imagegen'])
    expect(matches[0].matchedKeywords).toContain('生成')
    expect(matches[0].matchedKeywords).toContain('图片')
  })
})
