import cors from 'cors'
import express from 'express'
import { getDefaultSkillDirectories } from './config/skillDirs'
import { scanSkillDirectories } from './services/skillScanner'

const HOST = '127.0.0.1'
const PORT = 19993

const app = express()

app.use(cors({ origin: 'http://127.0.0.1:19992' }))

app.get('/api/health', (_request, response) => {
  response.json({
    ok: true,
    service: 'skills-cp-api'
  })
})

app.get('/api/skills', async (_request, response) => {
  try {
    const directories = getDefaultSkillDirectories(process.cwd())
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

app.listen(PORT, HOST, () => {
  console.log(`Skills-CP API 已启动：http://${HOST}:${PORT}`)
})
