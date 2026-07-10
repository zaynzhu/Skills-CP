import { mkdtemp, mkdir, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { createClaudeLiveMonitor } from './skillLiveUsage'

function claudeEvent(skill: string, sessionId: string, timestamp: string) {
  return JSON.stringify({
    type: 'assistant',
    message: { content: [{ type: 'tool_use', name: 'Skill', input: { skill } }] },
    sessionId,
    timestamp
  })
}

describe('claude live monitor snapshot', () => {
  it('只返回窗口内事件并按时间倒序', async () => {
    const homeDir = await mkdtemp(join(tmpdir(), 'skills-cp-live-'))
    const sessionDir = join(homeDir, '.claude', 'projects', 'demo')
    await mkdir(sessionDir, { recursive: true })

    const now = Date.now()
    const insideNew = new Date(now - 60_000).toISOString()
    const insideOld = new Date(now - 5 * 60_000).toISOString()
    const outside = new Date(now - 30 * 60_000).toISOString()

    await writeFile(join(sessionDir, 'a.jsonl'), [
      claudeEvent('neat-freak', 's-a', outside),
      claudeEvent('writing-plans', 's-a', insideOld),
      claudeEvent('brainstorming', 's-a', insideNew)
    ].join('\n'))

    const monitor = createClaudeLiveMonitor({ homeDir })
    const events = await monitor.getRecentSnapshot()

    expect(events.map((e) => e.skillName)).toEqual(['brainstorming', 'writing-plans'])
    expect(events.every((e) => e.platform === 'claude')).toBe(true)
  })

  it('目录不存在时返回空数组', async () => {
    const homeDir = await mkdtemp(join(tmpdir(), 'skills-cp-live-'))
    const monitor = createClaudeLiveMonitor({ homeDir })
    const events = await monitor.getRecentSnapshot()
    expect(events).toEqual([])
  })
})