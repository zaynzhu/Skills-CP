import cors from 'cors'
import express from 'express'
import {
  addCustomSkillDirectory,
  CustomSkillDirectoryError,
  listCustomSkillDirectories,
  removeCustomSkillDirectory
} from './services/customSkillDirectories'
import { restoreSkillBackup, SkillBackupRestoreError } from './services/skillBackupRestore'
import { listSkillBackups } from './services/skillBackups'
import { discoverSkillDirectories, isSkillPathEditable } from './services/skillInventory'
import { scanSkillDirectories } from './services/skillScanner'
import { buildSkillUsageStats, scanSkillUsage } from './services/skillUsage'
import { acquireLiveMonitor, releaseLiveMonitor } from './services/skillLiveUsage'
import { writeSkillContent } from './services/skillWriter'
import { PluginSettingsError, setPluginEnabled } from './services/pluginSettings'

const HOST = '127.0.0.1'
const PORT = 22001

const app = express()

app.use(cors({ origin: 'http://127.0.0.1:22000' }))
app.use(express.json({ limit: '1mb' }))

app.get('/api/health', (_request, response) => {
  response.json({
    ok: true,
    service: 'skills-cp-api'
  })
})

app.get('/api/skills', async (_request, response) => {
  try {
    const directories = await discoverSkillDirectories(process.cwd())
    const skills = await scanSkillDirectories(directories)

    response.json({
      skills,
      scannedAt: new Date().toISOString()
    })
  } catch (error) {
    console.error('扫描 skills 失败', error)
    response.status(500).json({
      message: '扫描 skills 失败'
    })
  }
})

app.get('/api/usage/skills', async (_request, response) => {
  try {
    const directories = await discoverSkillDirectories(process.cwd())
    const skills = await scanSkillDirectories(directories, { includeTokenCost: false })
    const usage = await scanSkillUsage()
    const stats = buildSkillUsageStats(skills, usage.events)
    const matchedInvocations = Object.values(stats).reduce((total, item) => {
      return total + item.invocationCount
    }, 0)

    response.json({
      stats,
      summary: {
        ...usage.summary,
        matchedInvocations,
        unmatchedInvocations: usage.events.length - matchedInvocations
      }
    })
  } catch (error) {
    console.error('读取 skill 使用统计失败', error)
    response.status(500).json({
      message: '读取 skill 使用统计失败'
    })
  }
})

app.get('/api/settings/skill-directories', async (_request, response) => {
  try {
    const directories = await listCustomSkillDirectories()
    response.json({ directories })
  } catch (error) {
    console.error('读取自定义 skill 目录失败', error)
    response.status(500).json({
      message: error instanceof Error ? error.message : '读取自定义 skill 目录失败'
    })
  }
})

app.post('/api/settings/skill-directories', async (request, response) => {
  try {
    const directoryPath = request.body?.path

    if (typeof directoryPath !== 'string' || !directoryPath.trim()) {
      response.status(400).json({ message: '缺少有效的目录路径' })
      return
    }

    const directories = await discoverSkillDirectories(process.cwd())
    const result = await addCustomSkillDirectory({
      directoryPath,
      reservedPaths: directories.map((directory) => directory.path)
    })

    response.status(201).json(result)
  } catch (error) {
    console.error('添加自定义 skill 目录失败', error)

    if (error instanceof CustomSkillDirectoryError) {
      response.status(error.statusCode).json({ message: error.message })
      return
    }

    response.status(500).json({
      message: error instanceof Error ? error.message : '添加自定义 skill 目录失败'
    })
  }
})

app.delete('/api/settings/skill-directories', async (request, response) => {
  try {
    const directoryPath = request.body?.path

    if (typeof directoryPath !== 'string' || !directoryPath.trim()) {
      response.status(400).json({ message: '缺少有效的目录路径' })
      return
    }

    const result = await removeCustomSkillDirectory({ directoryPath })
    response.json(result)
  } catch (error) {
    console.error('移除自定义 skill 目录失败', error)

    if (error instanceof CustomSkillDirectoryError) {
      response.status(error.statusCode).json({ message: error.message })
      return
    }

    response.status(500).json({
      message: error instanceof Error ? error.message : '移除自定义 skill 目录失败'
    })
  }
})

app.get('/api/skills/backups', async (request, response) => {
  try {
    const sourcePath = request.query.sourcePath

    if (typeof sourcePath !== 'string' || !sourcePath) {
      response.status(400).json({
        message: '缺少 sourcePath'
      })
      return
    }

    const directories = await discoverSkillDirectories(process.cwd())
    const backups = await listSkillBackups({
      skillPath: sourcePath,
      allowedRoots: directories.map((directory) => directory.path)
    })

    response.json({ backups })
  } catch (error) {
    console.error('读取 skill 备份失败', error)
    response.status(500).json({
      message: error instanceof Error ? error.message : '读取 skill 备份失败'
    })
  }
})

app.post('/api/skills/backups/restore', async (request, response) => {
  try {
    const { sourcePath, backupFileName } = request.body as {
      sourcePath?: string
      backupFileName?: string
    }

    if (
      typeof sourcePath !== 'string' ||
      !sourcePath ||
      typeof backupFileName !== 'string' ||
      !backupFileName
    ) {
      response.status(400).json({
        message: '缺少 sourcePath 或 backupFileName'
      })
      return
    }

    const directories = await discoverSkillDirectories(process.cwd())

    if (!isSkillPathEditable(sourcePath, directories)) {
      response.status(403).json({
        message: '系统或插件管理的 skill 为只读'
      })
      return
    }

    const result = await restoreSkillBackup({
      skillPath: sourcePath,
      backupFileName,
      allowedRoots: directories.map((directory) => directory.path)
    })

    response.json(result)
  } catch (error) {
    console.error('恢复 skill 备份失败', error)

    if (error instanceof SkillBackupRestoreError) {
      response.status(error.statusCode).json({ message: error.message })
      return
    }

    response.status(500).json({
      message: error instanceof Error ? error.message : '恢复 skill 备份失败'
    })
  }
})

app.put('/api/skills/content', async (request, response) => {
  try {
    const { sourcePath, content } = request.body as {
      sourcePath?: string
      content?: string
    }

    if (!sourcePath || typeof content !== 'string') {
      response.status(400).json({
        message: '缺少 sourcePath 或 content'
      })
      return
    }

    const directories = await discoverSkillDirectories(process.cwd())

    if (!isSkillPathEditable(sourcePath, directories)) {
      response.status(403).json({
        message: '系统或插件管理的 skill 为只读'
      })
      return
    }

    const result = await writeSkillContent({
      skillPath: sourcePath,
      content,
      allowedRoots: directories.map((directory) => directory.path)
    })

    response.json(result)
  } catch (error) {
    console.error('保存 skill 失败', error)
    response.status(500).json({
      message: error instanceof Error ? error.message : '保存 skill 失败'
    })
  }
})

app.patch('/api/plugins/enabled', async (request, response) => {
  try {
    const { platform, pluginId, enabled } = request.body as {
      platform?: string
      pluginId?: string
      enabled?: boolean
    }

    if (
      (platform !== 'claude' && platform !== 'codex') ||
      typeof pluginId !== 'string' ||
      !pluginId ||
      typeof enabled !== 'boolean'
    ) {
      response.status(400).json({
        message: '缺少有效的 platform、pluginId 或 enabled'
      })
      return
    }

    const result = await setPluginEnabled({
      platform,
      pluginId,
      enabled
    })

    response.json(result)
  } catch (error) {
    console.error('修改插件状态失败', error)

    if (error instanceof PluginSettingsError) {
      response.status(error.statusCode).json({ message: error.message })
      return
    }

    response.status(500).json({
      message: '修改插件状态失败'
    })
  }
})

app.get('/api/usage/live', async (request, response) => {
  response.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no'
  })
  response.write(': connected\n\n')

  const monitor = acquireLiveMonitor()
  let unsubscribe = () => {}

  try {
    const snapshot = await monitor.getRecentSnapshot()
    response.write(`event: snapshot\ndata: ${JSON.stringify({ events: snapshot })}\n\n`)
  } catch (error) {
    console.error('实时 skill snapshot 失败', error)
    response.write(`event: error\ndata: ${JSON.stringify({ message: 'snapshot 失败' })}\n\n`)
  }

  unsubscribe = monitor.onEvent((event) => {
    response.write(`event: skill-event\ndata: ${JSON.stringify(event)}\n\n`)
  })

  request.on('close', () => {
    unsubscribe()
    releaseLiveMonitor()
  })
})

app.listen(PORT, HOST, () => {
  console.log(`Skills-CP API 已启动：http://${HOST}:${PORT}`)
})
