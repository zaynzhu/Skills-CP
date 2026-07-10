import { mkdtemp, mkdir, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { createClaudeLiveMonitor, acquireLiveMonitor, releaseLiveMonitor, __resetLiveMonitorSingletonForTest } from './skillLiveUsage'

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

describe('claude live monitor tail', () => {
  it('追加新 Skill 事件后 tick 推送回调', async () => {
    const homeDir = await mkdtemp(join(tmpdir(), 'skills-cp-live-'))
    const sessionDir = join(homeDir, '.claude', 'projects', 'demo')
    await mkdir(sessionDir, { recursive: true })
    const filePath = join(sessionDir, 'a.jsonl')
    await writeFile(filePath, claudeEvent('neat-freak', 's-a', new Date().toISOString()))

    const monitor = createClaudeLiveMonitor({ homeDir })
    await monitor.getRecentSnapshot() // 建立 tail 起点

    const received: string[] = []
    monitor.onEvent((e) => received.push(e.skillName))

    await writeFile(filePath, claudeEvent('brainstorming', 's-a', new Date().toISOString()), { flag: 'a' })
    await monitor.tick()

    expect(received).toEqual(['brainstorming'])
  })

  it('跨 tick 的半行不丢', async () => {
    const homeDir = await mkdtemp(join(tmpdir(), 'skills-cp-live-'))
    const sessionDir = join(homeDir, '.claude', 'projects', 'demo')
    await mkdir(sessionDir, { recursive: true })
    const filePath = join(sessionDir, 'a.jsonl')
    await writeFile(filePath, claudeEvent('neat-freak', 's-a', new Date().toISOString()))

    const monitor = createClaudeLiveMonitor({ homeDir })
    await monitor.getRecentSnapshot()
    const received: string[] = []
    monitor.onEvent((e) => received.push(e.skillName))

    const full = claudeEvent('writing-plans', 's-a', new Date().toISOString())
    await writeFile(filePath, full.slice(0, 20), { flag: 'a' })
    await monitor.tick()
    expect(received).toEqual([])
    await writeFile(filePath, full.slice(20) + '\n', { flag: 'a' })
    await monitor.tick()
    expect(received).toEqual(['writing-plans'])
  })

  it('新出现的活跃文件 tick 后被纳入', async () => {
    const homeDir = await mkdtemp(join(tmpdir(), 'skills-cp-live-'))
    const sessionDir = join(homeDir, '.claude', 'projects', 'demo')
    await mkdir(sessionDir, { recursive: true })

    const monitor = createClaudeLiveMonitor({ homeDir })
    await monitor.getRecentSnapshot()
    const received: string[] = []
    monitor.onEvent((e) => received.push(e.skillName))

    await writeFile(join(sessionDir, 'b.jsonl'), claudeEvent('grilling', 's-b', new Date().toISOString()))
    await monitor.tick()
    expect(received).toEqual(['grilling'])
  })
})

describe('claude live monitor singleton refcount', () => {
  it('首个 acquire 启动，最后一个 release 停止', async () => {
    __resetLiveMonitorSingletonForTest()
    const homeDir = await mkdtemp(join(tmpdir(), 'skills-cp-live-'))
    // 单例默认用真实 homedir，这里仅验证 acquire/release 不抛错且可重复调用
    const m1 = acquireLiveMonitor()
    const m2 = acquireLiveMonitor()
    expect(m1).toBe(m2)
    releaseLiveMonitor()
    releaseLiveMonitor()
    expect(() => releaseLiveMonitor()).not.toThrow() // 不会负数
  })
})
