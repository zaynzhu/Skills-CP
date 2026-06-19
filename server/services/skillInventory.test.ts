import { mkdtemp, mkdir, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { discoverSkillDirectories, isSkillPathEditable } from './skillInventory'

describe('discoverSkillDirectories', () => {
  it('从 Codex 和 Claude 的真实配置发现插件 skill 目录', async () => {
    const homeDir = await mkdtemp(join(tmpdir(), 'skills-cp-home-'))
    const projectRoot = join(homeDir, 'project')
    const codexPluginPath = join(
      homeDir,
      '.codex',
      'plugins',
      'cache',
      'test-market',
      'toolbox',
      '1.2.3'
    )
    const claudePluginPath = join(homeDir, '.claude', 'plugins', 'cache', 'notes', '2.0.0')

    await mkdir(join(homeDir, '.codex'), { recursive: true })
    await mkdir(join(codexPluginPath, 'skills', 'formatter'), { recursive: true })
    await mkdir(join(homeDir, '.claude', 'plugins'), { recursive: true })
    await mkdir(join(claudePluginPath, '.claude-plugin'), { recursive: true })
    await mkdir(join(claudePluginPath, 'custom', 'notes'), { recursive: true })
    await mkdir(join(claudePluginPath, 'codex', 'foreign-skill'), { recursive: true })
    await mkdir(projectRoot, { recursive: true })

    await writeFile(join(homeDir, '.codex', 'config.toml'), `
[plugins."toolbox@test-market"]
enabled = true
`)
    await writeFile(
      join(codexPluginPath, 'skills', 'formatter', 'SKILL.md'),
      '---\nname: formatter\ndescription: 格式化代码\n---\n'
    )
    await writeFile(
      join(claudePluginPath, '.claude-plugin', 'plugin.json'),
      JSON.stringify({
        name: 'notes',
        version: '2.0.0',
        skills: ['./custom/notes']
      })
    )
    await writeFile(
      join(claudePluginPath, 'custom', 'notes', 'SKILL.md'),
      '---\nname: notes\ndescription: 记录笔记\n---\n'
    )
    await writeFile(
      join(claudePluginPath, 'codex', 'foreign-skill', 'SKILL.md'),
      '---\nname: foreign-skill\ndescription: 不属于 Claude 的副本\n---\n'
    )
    await writeFile(
      join(homeDir, '.claude', 'plugins', 'installed_plugins.json'),
      JSON.stringify({
        version: 2,
        plugins: {
          'notes@test-market': [
            {
              scope: 'user',
              installPath: claudePluginPath,
              version: '2.0.0'
            }
          ]
        }
      })
    )
    await writeFile(
      join(homeDir, '.claude', 'settings.json'),
      JSON.stringify({
        enabledPlugins: {
          'notes@test-market': false
        }
      })
    )

    const directories = await discoverSkillDirectories(projectRoot, homeDir)

    expect(directories).toEqual(expect.arrayContaining([
      expect.objectContaining({
        path: join(homeDir, '.agents', 'skills'),
        sourceType: 'agents-global',
        enabled: true,
        editable: true,
        managed: false
      }),
      expect.objectContaining({
        path: join(codexPluginPath, 'skills'),
        sourceType: 'codex-plugin',
        sourceId: 'codex-plugin:toolbox@test-market',
        pluginId: 'toolbox@test-market',
        pluginVersion: '1.2.3',
        enabled: true,
        editable: false,
        managed: true
      }),
      expect.objectContaining({
        path: join(claudePluginPath, 'custom', 'notes'),
        sourceType: 'claude-plugin',
        sourceId: 'claude-plugin:notes@test-market:user',
        pluginId: 'notes@test-market',
        pluginVersion: '2.0.0',
        enabled: false,
        editable: false,
        managed: true
      })
    ]))

    expect(isSkillPathEditable(join(homeDir, '.codex', 'skills', 'personal'), directories)).toBe(true)
    expect(isSkillPathEditable(join(homeDir, '.codex', 'skills', '.system', 'imagegen'), directories)).toBe(false)
    expect(isSkillPathEditable(join(codexPluginPath, 'skills', 'formatter'), directories)).toBe(false)
    expect(directories.some((directory) => directory.path.includes('foreign-skill'))).toBe(false)
  })
})
