import { mkdtemp, mkdir, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { parse as parseToml } from 'smol-toml'
import { describe, expect, it } from 'vitest'
import { setPluginEnabled } from './pluginSettings'

describe('setPluginEnabled', () => {
  it('修改 Codex 插件状态，同时保留注释和其他配置', async () => {
    const homeDir = await mkdtemp(join(tmpdir(), 'skills-cp-codex-settings-'))
    const codexDir = join(homeDir, '.codex')
    const configPath = join(codexDir, 'config.toml')
    const originalContent = `# 保留这条注释
model = "gpt-test"

[plugins."browser@openai-bundled"]
enabled = true # 当前状态

[plugins."browser@openai-bundled".mcp_servers.browser]
approval_mode = "approve"

[plugins."other@test-market"]
enabled = true
`
    await mkdir(codexDir, { recursive: true })
    await writeFile(configPath, originalContent)

    const result = await setPluginEnabled({
      platform: 'codex',
      pluginId: 'browser@openai-bundled',
      enabled: false,
      homeDir
    })

    const updatedContent = await readFile(configPath, 'utf8')
    const parsed = parseToml(updatedContent) as {
      plugins: Record<string, { enabled: boolean }>
    }

    expect(parsed.plugins['browser@openai-bundled'].enabled).toBe(false)
    expect(parsed.plugins['other@test-market'].enabled).toBe(true)
    expect(updatedContent).toContain('# 保留这条注释')
    expect(updatedContent).toContain('approval_mode = "approve"')
    expect(updatedContent).toContain('enabled = false # 当前状态')

    if (!result.backupPath) {
      throw new Error('未生成 Codex 配置备份')
    }

    expect(await readFile(result.backupPath, 'utf8')).toBe(originalContent)

    const unchangedResult = await setPluginEnabled({
      platform: 'codex',
      pluginId: 'browser@openai-bundled',
      enabled: false,
      homeDir
    })

    expect(unchangedResult).toMatchObject({
      changed: false,
      backupPath: null
    })
  })

  it('修改 Claude 插件状态，并保留 settings 中的其他字段', async () => {
    const homeDir = await mkdtemp(join(tmpdir(), 'skills-cp-claude-settings-'))
    const claudeDir = join(homeDir, '.claude')
    const pluginsDir = join(claudeDir, 'plugins')
    const settingsPath = join(claudeDir, 'settings.json')
    const originalSettings = {
      permissions: {
        allow: ['Read']
      },
      enabledPlugins: {
        'frontend-design@claude-plugins-official': true,
        'other@test-market': true
      }
    }
    await mkdir(pluginsDir, { recursive: true })
    await writeFile(
      join(pluginsDir, 'installed_plugins.json'),
      JSON.stringify({
        version: 2,
        plugins: {
          'frontend-design@claude-plugins-official': []
        }
      })
    )
    await writeFile(settingsPath, `${JSON.stringify(originalSettings, null, 2)}\n`)

    const result = await setPluginEnabled({
      platform: 'claude',
      pluginId: 'frontend-design@claude-plugins-official',
      enabled: false,
      homeDir
    })

    const updatedSettings = JSON.parse(await readFile(settingsPath, 'utf8')) as typeof originalSettings

    expect(updatedSettings.enabledPlugins['frontend-design@claude-plugins-official']).toBe(false)
    expect(updatedSettings.enabledPlugins['other@test-market']).toBe(true)
    expect(updatedSettings.permissions).toEqual({ allow: ['Read'] })

    if (!result.backupPath) {
      throw new Error('未生成 Claude 配置备份')
    }

    expect(JSON.parse(await readFile(result.backupPath, 'utf8'))).toEqual(originalSettings)
  })

  it('拒绝修改未安装或未配置的插件', async () => {
    const homeDir = await mkdtemp(join(tmpdir(), 'skills-cp-unknown-settings-'))
    const codexDir = join(homeDir, '.codex')
    await mkdir(codexDir, { recursive: true })
    await writeFile(join(codexDir, 'config.toml'), '[plugins."known@test"]\nenabled = true\n')

    await expect(setPluginEnabled({
      platform: 'codex',
      pluginId: 'unknown@test',
      enabled: false,
      homeDir
    })).rejects.toThrow('插件未在 Codex 配置中注册')
  })
})
