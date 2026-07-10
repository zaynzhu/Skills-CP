import { mkdtemp, mkdir, writeFile, utimes } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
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

  it('新文件以当前 size 为起点，只推送后续追加', async () => {
    const homeDir = await mkdtemp(join(tmpdir(), 'skills-cp-live-'))
    const sessionDir = join(homeDir, '.claude', 'projects', 'demo')
    await mkdir(sessionDir, { recursive: true })

    const monitor = createClaudeLiveMonitor({ homeDir })
    await monitor.getRecentSnapshot()
    const received: string[] = []
    monitor.onEvent((e) => received.push(e.skillName))

    const filePath = join(sessionDir, 'b.jsonl')
    await writeFile(filePath, claudeEvent('grilling', 's-b', new Date().toISOString()))
    await monitor.tick()
    // 已有内容不回灌
    expect(received).toEqual([])

    await writeFile(filePath, claudeEvent('brainstorming', 's-b', new Date().toISOString()) + '\n', { flag: 'a' })
    await monitor.tick()
    // 只推送后续追加
    expect(received).toEqual(['brainstorming'])
  })

  it('文件 mtime 超出活跃窗口后不再被 tail', async () => {
    const homeDir = await mkdtemp(join(tmpdir(), 'skills-cp-live-'))
    const sessionDir = join(homeDir, '.claude', 'projects', 'demo')
    await mkdir(sessionDir, { recursive: true })
    const filePath = join(sessionDir, 'a.jsonl')
    await writeFile(filePath, claudeEvent('neat-freak', 's-a', new Date().toISOString()))

    const monitor = createClaudeLiveMonitor({ homeDir })
    await monitor.getRecentSnapshot()
    const received: string[] = []
    monitor.onEvent((e) => received.push(e.skillName))

    // 把 mtime 调到 30 分钟前，超出 10 分钟活跃窗口
    const old = new Date(Date.now() - 30 * 60 * 1000)
    await utimes(filePath, old, old)
    await monitor.tick()
    // 文件被移出 tracked，即使再追加也不会被推送
    await writeFile(filePath, claudeEvent('grilling', 's-a', new Date().toISOString()) + '\n', { flag: 'a' })
    await monitor.tick()
    expect(received).toEqual([])
  })

  it('文件截断时重置 offset 不崩', async () => {
    const homeDir = await mkdtemp(join(tmpdir(), 'skills-cp-live-'))
    const sessionDir = join(homeDir, '.claude', 'projects', 'demo')
    await mkdir(sessionDir, { recursive: true })
    const filePath = join(sessionDir, 'a.jsonl')
    // 初始写入两行事件，保证 offset 较大
    await writeFile(filePath, [
      claudeEvent('neat-freak', 's-a', new Date().toISOString()),
      claudeEvent('writing-plans', 's-a', new Date().toISOString())
    ].join('\n') + '\n')

    const monitor = createClaudeLiveMonitor({ homeDir })
    await monitor.getRecentSnapshot() // offset = 当前 size
    const received: string[] = []
    monitor.onEvent((e) => received.push(e.skillName))

    // 截断成更短的单行内容（size < offset）
    await writeFile(filePath, claudeEvent('brainstorming', 's-a', new Date().toISOString()))
    // 不应抛错
    await expect(monitor.tick()).resolves.toBeUndefined()
    // 截断后 offset 重置为 0，整文件被重读，brainstorming 被推送
    expect(received).toEqual(['brainstorming'])
  })
})

describe('claude live monitor singleton refcount', () => {
  it('首个 acquire 启动，最后一个 release 停止', async () => {
    __resetLiveMonitorSingletonForTest()
    // 单例默认用真实 homedir，这里仅验证 acquire/release 不抛错且可重复调用
    const m1 = acquireLiveMonitor()
    const m2 = acquireLiveMonitor()
    expect(m1).toBe(m2)
    releaseLiveMonitor()
    releaseLiveMonitor()
    expect(() => releaseLiveMonitor()).not.toThrow() // 不会负数
  })

  it('release 归 0 时 stop 清理 interval', async () => {
    __resetLiveMonitorSingletonForTest()
    const spy = vi.spyOn(globalThis, 'clearInterval')
    acquireLiveMonitor()
    releaseLiveMonitor()
    expect(spy).toHaveBeenCalled()
    spy.mockRestore()
    __resetLiveMonitorSingletonForTest()
  })
})
