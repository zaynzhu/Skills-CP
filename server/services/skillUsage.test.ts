import { mkdtemp, mkdir, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { Skill } from '../../src/types/skill'
import { buildSkillUsageStats, scanSkillUsage, type SkillUsageEvent } from './skillUsage'

describe('skill usage logs', () => {
  it('只从 Claude Skill 工具和 Codex 读取命令提取真实调用证据', async () => {
    const homeDir = await mkdtemp(join(tmpdir(), 'skills-cp-usage-'))
    const claudeSessionDir = join(homeDir, '.claude', 'projects', 'demo')
    const codexSessionDir = join(homeDir, '.codex', 'sessions', '2026', '06', '19')
    const directSkillPath = join(homeDir, '.codex', 'skills', 'code-helper')
    const oldPluginSkillFile = join(
      homeDir,
      '.codex',
      'plugins',
      'cache',
      'claude-plugins-official',
      'superpowers',
      '5.1.0',
      'skills',
      'writing-plans',
      'SKILL.md'
    )

    await mkdir(claudeSessionDir, { recursive: true })
    await mkdir(codexSessionDir, { recursive: true })
    await mkdir(directSkillPath, { recursive: true })

    await writeFile(join(claudeSessionDir, 'session-a.jsonl'), [
      JSON.stringify({
        type: 'system',
        message: { content: 'available skill: neat-freak' },
        sessionId: 'claude-a',
        timestamp: '2026-06-18T08:00:00.000Z'
      }),
      JSON.stringify({
        type: 'assistant',
        message: {
          content: [
            {
              type: 'tool_use',
              name: 'Skill',
              input: { skill: 'superpowers:writing-plans', args: '不进入统计的参数' }
            },
            {
              type: 'tool_use',
              name: 'Read',
              input: { file_path: join(homeDir, '.claude', 'skills', 'not-a-trigger', 'SKILL.md') }
            }
          ]
        },
        sessionId: 'claude-a',
        timestamp: '2026-06-18T09:00:00.000Z'
      }),
      JSON.stringify({
        type: 'assistant',
        message: {
          content: [{ type: 'tool_use', name: 'Skill', input: { skill: 'neat-freak' } }]
        },
        sessionId: 'claude-a',
        timestamp: '2026-06-18T10:00:00.000Z'
      })
    ].join('\n'))

    await writeFile(join(claudeSessionDir, 'session-b.jsonl'), JSON.stringify({
      type: 'assistant',
      message: {
        content: [{ type: 'tool_use', name: 'Skill', input: { skill: 'neat-freak' } }]
      },
      sessionId: 'claude-b',
      timestamp: '2026-06-19T10:00:00.000Z'
    }))

    await writeFile(join(codexSessionDir, 'rollout-a.jsonl'), [
      JSON.stringify({
        type: 'session_meta',
        payload: { type: 'message', content: `available: ${oldPluginSkillFile}` },
        timestamp: '2026-06-18T07:00:00.000Z'
      }),
      JSON.stringify({
        type: 'response_item',
        payload: {
          type: 'function_call',
          name: 'exec_command',
          arguments: JSON.stringify({ cmd: `cat '${join(directSkillPath, 'SKILL.md')}'` })
        },
        timestamp: '2026-06-18T11:00:00.000Z'
      }),
      JSON.stringify({
        type: 'response_item',
        payload: {
          type: 'function_call',
          name: 'exec_command',
          arguments: JSON.stringify({ cmd: `sed -n '1,220p' '${oldPluginSkillFile}'` })
        },
        timestamp: '2026-06-19T11:00:00.000Z'
      }),
      JSON.stringify({
        type: 'response_item',
        payload: {
          type: 'function_call',
          name: 'exec_command',
          arguments: JSON.stringify({ cmd: `rg -n SKILL.md '${dirname(oldPluginSkillFile)}'` })
        },
        timestamp: '2026-06-19T11:30:00.000Z'
      }),
      JSON.stringify({
        type: 'response_item',
        payload: {
          type: 'function_call',
          name: 'apply_patch',
          arguments: JSON.stringify({ patch: `*** Update File: ${oldPluginSkillFile}` })
        },
        timestamp: '2026-06-19T12:00:00.000Z'
      })
    ].join('\n'))

    const usage = await scanSkillUsage({
      homeDir,
      now: new Date('2026-06-19T13:00:00.000Z')
    })

    expect(usage.events).toEqual(expect.arrayContaining([
      expect.objectContaining({
        platform: 'claude',
        skillName: 'writing-plans',
        pluginName: 'superpowers',
        sessionId: 'claude-a',
        evidence: 'claude-skill-tool'
      }),
      expect.objectContaining({
        platform: 'codex',
        skillName: 'code-helper',
        sourcePath: directSkillPath,
        evidence: 'codex-skill-read'
      }),
      expect.objectContaining({
        platform: 'codex',
        skillName: 'writing-plans',
        pluginName: 'superpowers',
        evidence: 'codex-skill-read'
      })
    ]))
    expect(usage.events).toHaveLength(5)
    expect(usage.summary).toMatchObject({
      scannedFiles: 3,
      claudeInvocations: 3,
      codexInvocations: 2
    })

    const skills = [
      createSkill({
        id: 'claude-writing-plans',
        name: 'writing-plans',
        sourceType: 'claude-plugin',
        pluginId: 'superpowers@claude-plugins-official'
      }),
      createSkill({
        id: 'claude-neat-freak',
        name: 'neat-freak',
        sourceType: 'claude-global'
      }),
      createSkill({
        id: 'codex-writing-plans',
        name: 'writing-plans',
        sourceType: 'codex-plugin',
        pluginId: 'superpowers@claude-plugins-official'
      }),
      createSkill({
        id: 'codex-code-helper',
        name: 'code-helper',
        sourceType: 'codex-global',
        sourcePath: directSkillPath
      })
    ]
    const stats = buildSkillUsageStats(skills, usage.events)

    expect(stats['claude-neat-freak']).toMatchObject({
      invocationCount: 2,
      sessionCount: 2,
      lastUsedAt: '2026-06-19T10:00:00.000Z'
    })
    expect(stats['claude-writing-plans'].invocationCount).toBe(1)
    expect(stats['codex-writing-plans'].invocationCount).toBe(1)
    expect(stats['codex-code-helper'].invocationCount).toBe(1)
  })

  it('同插件多 scope 注册时，调用归属到当前启用的 scope，歧义时判为无法归属', () => {
    const projectScopeDisabled = createSkill({
      id: 'claude-plugin:ui-ux-pro-max@ui-ux-pro-max-skill:project:ui-ux-pro-max',
      name: 'ui-ux-pro-max',
      sourceType: 'claude-plugin',
      pluginId: 'ui-ux-pro-max@ui-ux-pro-max-skill',
      enabled: false
    })
    const userScopeEnabled = createSkill({
      id: 'claude-plugin:ui-ux-pro-max@ui-ux-pro-max-skill:user:ui-ux-pro-max',
      name: 'ui-ux-pro-max',
      sourceType: 'claude-plugin',
      pluginId: 'ui-ux-pro-max@ui-ux-pro-max-skill',
      enabled: true
    })

    const events: SkillUsageEvent[] = [
      {
        platform: 'claude',
        skillName: 'ui-ux-pro-max',
        pluginName: 'ui-ux-pro-max',
        sessionId: 's1',
        timestamp: '2026-07-07T09:00:22.523Z',
        evidence: 'claude-skill-tool'
      },
      {
        platform: 'claude',
        skillName: 'ui-ux-pro-max',
        pluginName: 'ui-ux-pro-max',
        sessionId: 's1',
        timestamp: '2026-07-08T06:12:25.333Z',
        evidence: 'claude-skill-tool'
      }
    ]

    // 仅 user scope 启用：2 次调用应全部归到启用的那份，禁用的 project scope 不被计入
    const stats = buildSkillUsageStats([projectScopeDisabled, userScopeEnabled], events)
    expect(stats['claude-plugin:ui-ux-pro-max@ui-ux-pro-max-skill:project:ui-ux-pro-max']).toBeUndefined()
    expect(stats['claude-plugin:ui-ux-pro-max@ui-ux-pro-max-skill:user:ui-ux-pro-max']).toMatchObject({
      invocationCount: 2,
      sessionCount: 1
    })

    // 多个启用副本时归到第一个启用副本，确保调用不会堆到禁用副本上
    const bothEnabledStats = buildSkillUsageStats(
      [{ ...projectScopeDisabled, enabled: true }, userScopeEnabled],
      events
    )
    expect(bothEnabledStats['claude-plugin:ui-ux-pro-max@ui-ux-pro-max-skill:project:ui-ux-pro-max']).toMatchObject({
      invocationCount: 2
    })
    expect(bothEnabledStats['claude-plugin:ui-ux-pro-max@ui-ux-pro-max-skill:user:ui-ux-pro-max']).toBeUndefined()

    // 全部禁用时（插件当前未启用，属历史调用）仍归到第一个匹配项，保留曾用过的信息
    const bothDisabledStats = buildSkillUsageStats(
      [projectScopeDisabled, { ...userScopeEnabled, enabled: false }],
      events
    )
    expect(bothDisabledStats['claude-plugin:ui-ux-pro-max@ui-ux-pro-max-skill:project:ui-ux-pro-max']).toMatchObject({
      invocationCount: 2
    })
    expect(bothDisabledStats['claude-plugin:ui-ux-pro-max@ui-ux-pro-max-skill:user:ui-ux-pro-max']).toBeUndefined()
  })
})

function createSkill(overrides: Partial<Skill> & Pick<Skill, 'id' | 'name'>): Skill {
  const { id, name, ...rest } = overrides

  return {
    id,
    name,
    type: 'model',
    description: '',
    tokenCount: 1,
    fileCount: 1,
    updatedAt: '2026-06-19 00:00',
    enabled: true,
    content: '',
    ...rest
  }
}
