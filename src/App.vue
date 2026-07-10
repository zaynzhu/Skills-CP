<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import { LockKeyhole, Power, RotateCcw, Save, Search } from '@lucide/vue'
import * as monaco from 'monaco-editor/esm/vs/editor/editor.api.js'
import 'monaco-editor/esm/vs/basic-languages/markdown/markdown.contribution.js'
import './monacoEnvironment'
import CustomDirectoryManager from './components/CustomDirectoryManager.vue'
import {
  loadSkillBackupsFromApi,
  loadSkillUsageFromApi,
  loadSkillsFromApi,
  openLiveUsageStream,
  restoreSkillBackupFromApi,
  saveSkillContentToApi,
  setPluginEnabledFromApi
} from './services/skillsApi'
import type {
  LiveSkillEvent,
  PluginPlatform,
  Skill,
  SkillBackup,
  SkillType,
  SkillUsageStats,
  TriggerMatch
} from './types/skill'
import { findTriggeredSkills } from './utils/triggerMatcher'

const HIGH_COST_THRESHOLD = 4500
const SAVE_NOTICE_DURATION = 1800

const skills = ref<Skill[]>([])
const selectedSkillId = ref('')
const draftContent = ref('')
const triggerMessage = ref('')
const inventoryQuery = ref('')
const usageFilter = ref<'all' | 'used' | 'unused'>('all')
const triggerMatches = ref<TriggerMatch[]>([])
const saveNotice = ref('')
const isSaving = ref(false)
const isUpdatingPlugin = ref(false)
const pendingPluginEnabled = ref<boolean | null>(null)
const skillBackups = ref<SkillBackup[]>([])
const isLoadingBackups = ref(false)
const backupMessage = ref('')
const pendingRestoreFileName = ref<string | null>(null)
const isRestoringBackup = ref(false)
const dataSourceMessage = ref('正在扫描本地 skills')
const dataSourceMode = ref<'loading' | 'local' | 'error'>('loading')
const skillUsageStats = ref<Record<string, SkillUsageStats>>({})
const usageMessage = ref('正在读取真实会话日志')
const usageState = ref<'loading' | 'ready' | 'error'>('loading')
const editorElement = ref<HTMLElement | null>(null)
const editorInstance = shallowRef<monaco.editor.IStandaloneCodeEditor | null>(null)
let saveNoticeTimer = 0
let backupRequestId = 0
let usageRequestId = 0

const activeView = ref<'manage' | 'live'>('manage')
const liveEvents = ref<LiveSkillEvent[]>([])
const liveState = ref<'idle' | 'connecting' | 'connected' | 'error'>('idle')
let liveClose: (() => void) | null = null

const MAX_LIVE_EVENTS = 100

function formatLiveTime(timestamp: string): string {
  const date = new Date(timestamp)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
}

function shortSessionId(sessionId: string): string {
  return sessionId.length > 8 ? sessionId.slice(-8) : sessionId
}

function invocationLabel(event: LiveSkillEvent): string {
  switch (event.invocationType) {
    case 'ai-skill': return 'AI调用'
    case 'skill-slash': return 'skill命令'
    case 'builtin-slash': return '内置命令'
  }
}

function startLiveStream() {
  if (liveClose) return
  liveState.value = 'connecting'
  liveClose = openLiveUsageStream({
    onSnapshot: (events) => {
      liveEvents.value = events.slice(0, MAX_LIVE_EVENTS)
      liveState.value = 'connected'
    },
    onEvent: (event) => {
      liveEvents.value = [event, ...liveEvents.value].slice(0, MAX_LIVE_EVENTS)
      liveState.value = 'connected'
    },
    onError: () => {
      liveState.value = 'error'
    }
  })
}

function stopLiveStream() {
  if (liveClose) {
    liveClose()
    liveClose = null
  }
  liveState.value = 'idle'
}

const liveStatusLabel = computed(() => {
  switch (liveState.value) {
    case 'connecting': return '连接中'
    case 'connected': return '已连接'
    case 'error': return '连接异常，重试中'
    default: return '未连接'
  }
})

watch(activeView, (view) => {
  if (view === 'live') startLiveStream()
  else stopLiveStream()
})

const sortedSkills = computed(() => {
  return [...skills.value].sort((leftSkill, rightSkill) => rightSkill.tokenCount - leftSkill.tokenCount)
})

const filteredSkills = computed(() => {
  const query = inventoryQuery.value.trim().toLowerCase()
  const queryFilteredSkills = query
    ? sortedSkills.value.filter((skill) => [
      skill.name,
      skill.description,
      skill.sourceLabel,
      skill.sourcePath,
      skill.pluginId
    ].some((value) => value?.toLowerCase().includes(query)))
    : sortedSkills.value

  if (usageFilter.value === 'all' || usageState.value !== 'ready') {
    return queryFilteredSkills
  }

  return queryFilteredSkills.filter((skill) => {
    const invocationCount = skillUsageStats.value[skill.id]?.invocationCount ?? 0
    return usageFilter.value === 'used' ? invocationCount > 0 : invocationCount === 0
  })
})

const enabledSkillCount = computed(() => {
  return skills.value.filter((skill) => skill.enabled).length
})

const duplicateGroupCount = computed(() => {
  return new Set(
    skills.value
      .filter((skill) => (skill.duplicateCount ?? 1) > 1)
      .map((skill) => skill.name.trim().toLowerCase())
  ).size
})

const usedSkillCount = computed(() => {
  return Object.keys(skillUsageStats.value).length
})

const selectedSkill = computed(() => {
  return skills.value.find((skill) => skill.id === selectedSkillId.value) ?? sortedSkills.value[0]
})

const triggeredSkillIds = computed(() => {
  return new Set(triggerMatches.value.map((match) => match.skill.id))
})

const selectedTriggerMatch = computed(() => {
  return triggerMatches.value.find((match) => match.skill.id === selectedSkill.value?.id)
})

const hasUnsavedChanges = computed(() => {
  return Boolean(selectedSkill.value && draftContent.value !== selectedSkill.value.content)
})

const selectedPluginPlatform = computed<PluginPlatform | null>(() => {
  if (selectedSkill.value?.sourceType === 'claude-plugin') {
    return 'claude'
  }

  if (selectedSkill.value?.sourceType === 'codex-plugin') {
    return 'codex'
  }

  return null
})

const selectedPluginSkillCount = computed(() => {
  const skill = selectedSkill.value

  if (!skill?.pluginId) {
    return 0
  }

  return skills.value.filter((currentSkill) => {
    return currentSkill.pluginId === skill.pluginId && currentSkill.sourceType === skill.sourceType
  }).length
})

const selectedSkillUsage = computed(() => {
  const skillId = selectedSkill.value?.id
  return skillId ? skillUsageStats.value[skillId] : undefined
})

function getTypeLabel(type: SkillType): string {
  return type === 'model' ? '模型可调用' : '用户可调用'
}

function formatTokenCount(tokenCount: number): string {
  return tokenCount.toLocaleString('en-US')
}

function formatFileSize(size: number): string {
  if (size < 1024) {
    return `${size} B`
  }

  return `${(size / 1024).toFixed(1)} KB`
}

function formatUsageDate(timestamp: string): string {
  return new Intl.DateTimeFormat('zh-CN', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false
  }).format(new Date(timestamp)).replaceAll('/', '-')
}

function getSourceLabel(skill: Skill): string {
  return skill.sourceLabel ?? skill.sourceType ?? '未知来源'
}

// 按编辑器归类，给列表每行加彩色徽章，一眼区分同名 skill 各属哪个编辑器。
function getEditorBadge(skill: Skill): { label: string, cls: string } {
  const sourceType = skill.sourceType ?? ''

  if (sourceType.startsWith('claude')) {
    return { label: 'Claude', cls: 'editor-claude' }
  }

  if (sourceType.startsWith('codex')) {
    return { label: 'Codex', cls: 'editor-codex' }
  }

  if (sourceType.startsWith('agents')) {
    return { label: 'Agents', cls: 'editor-agents' }
  }

  return { label: '自定义', cls: 'editor-custom' }
}

function getScopeLabel(skill: Skill): string {
  if (skill.scope === 'system') {
    return '系统级'
  }

  if (skill.scope === 'project') {
    return '项目级'
  }

  return '用户级'
}

function getAvailabilityLabel(skill: Skill): string {
  if (skill.pluginId) {
    return skill.enabled ? '插件已启用' : '插件未启用'
  }

  return skill.enabled ? '目录已生效' : '目录未生效'
}

function getTokenizerLabel(skill: Skill): string {
  return skill.tokenCost?.tokenizerMode === 'native'
    ? 'GPT-5 · o200k 原生计数'
    : 'o200k 统一估算'
}

function selectSkill(skillId: string) {
  pendingPluginEnabled.value = null
  pendingRestoreFileName.value = null
  selectedSkillId.value = skillId
}

function runTrigger() {
  triggerMatches.value = findTriggeredSkills(triggerMessage.value, skills.value)

  if (triggerMatches.value[0]) {
    selectedSkillId.value = triggerMatches.value[0].skill.id
  }
}

async function saveCurrentSkill() {
  const skill = selectedSkill.value

  if (!skill || skill.editable === false) {
    return
  }

  isSaving.value = true

  try {
    if (skill.sourcePath) {
      const result = await saveSkillContentToApi(skill.sourcePath, draftContent.value)
      skill.updatedAt = result.updatedAt
      await loadSkillBackups(skill)
      showSaveNotice('已保存并备份')
    } else {
      skill.updatedAt = formatCurrentDate()
      showSaveNotice('保存成功')
    }

    skill.content = draftContent.value
  } catch {
    showSaveNotice('保存失败')
  } finally {
    isSaving.value = false
  }
}

function requestPluginToggle() {
  const skill = selectedSkill.value

  if (!skill?.pluginId || !selectedPluginPlatform.value) {
    return
  }

  pendingPluginEnabled.value = !skill.enabled
}

function cancelPluginToggle() {
  pendingPluginEnabled.value = null
}

async function confirmPluginToggle() {
  const skill = selectedSkill.value
  const platform = selectedPluginPlatform.value
  const targetEnabled = pendingPluginEnabled.value

  if (!skill?.pluginId || !platform || targetEnabled === null) {
    return
  }

  isUpdatingPlugin.value = true

  try {
    const result = await setPluginEnabledFromApi(platform, skill.pluginId, targetEnabled)
    await loadSkillData()
    showSaveNotice(result.changed
      ? `插件已${targetEnabled ? '启用' : '禁用'}，配置已备份，新会话生效`
      : `插件已经是${targetEnabled ? '启用' : '禁用'}状态`)
    pendingPluginEnabled.value = null
  } catch (error) {
    showSaveNotice(error instanceof Error ? error.message : '插件状态修改失败')
  } finally {
    isUpdatingPlugin.value = false
  }
}

async function loadSkillBackups(skill: Skill) {
  if (skill.id !== selectedSkillId.value) {
    return
  }

  const requestId = ++backupRequestId
  skillBackups.value = []
  backupMessage.value = ''

  if (!skill.sourcePath) {
    isLoadingBackups.value = false
    return
  }

  isLoadingBackups.value = true

  try {
    const backups = await loadSkillBackupsFromApi(skill.sourcePath)

    if (requestId === backupRequestId && skill.id === selectedSkillId.value) {
      skillBackups.value = backups
    }
  } catch {
    if (requestId === backupRequestId && skill.id === selectedSkillId.value) {
      backupMessage.value = '备份历史读取失败'
    }
  } finally {
    if (requestId === backupRequestId && skill.id === selectedSkillId.value) {
      isLoadingBackups.value = false
    }
  }
}

function requestBackupRestore(backupFileName: string) {
  pendingRestoreFileName.value = backupFileName
}

function cancelBackupRestore() {
  pendingRestoreFileName.value = null
}

async function confirmBackupRestore() {
  const skill = selectedSkill.value
  const backupFileName = pendingRestoreFileName.value

  if (!skill?.sourcePath || skill.editable === false || !backupFileName) {
    return
  }

  isRestoringBackup.value = true
  editorInstance.value?.updateOptions({ readOnly: true })

  try {
    await restoreSkillBackupFromApi(skill.sourcePath, backupFileName)
    pendingRestoreFileName.value = null
    await loadSkillData()
    showSaveNotice('已恢复历史版本，原内容已备份')
  } catch (error) {
    showSaveNotice(error instanceof Error ? error.message : '恢复 skill 备份失败')
  } finally {
    isRestoringBackup.value = false
    editorInstance.value?.updateOptions({
      readOnly: selectedSkill.value?.editable === false
    })
  }
}

function showSaveNotice(message: string) {
  saveNotice.value = message
  window.clearTimeout(saveNoticeTimer)
  saveNoticeTimer = window.setTimeout(() => {
    saveNotice.value = ''
  }, SAVE_NOTICE_DURATION)
}

function formatCurrentDate(): string {
  return new Intl.DateTimeFormat('zh-CN', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false
  }).format(new Date()).replaceAll('/', '-')
}

function createEditor() {
  if (!editorElement.value || editorInstance.value) {
    return
  }

  monaco.editor.defineTheme('skills-cp-dark', {
    base: 'vs-dark',
    inherit: true,
    rules: [],
    colors: {
      'editor.background': '#10141f',
      'editor.foreground': '#e8ebf3',
      'editorLineNumber.foreground': '#626b82',
      'editorCursor.foreground': '#7c8cff',
      'editor.selectionBackground': 'rgba(124, 140, 255, 0.25)',
      'editor.lineHighlightBackground': '#161b29'
    }
  })

  editorInstance.value = monaco.editor.create(editorElement.value, {
    value: draftContent.value,
    language: 'markdown',
    theme: 'skills-cp-dark',
    automaticLayout: true,
    minimap: { enabled: false },
    fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace',
    fontSize: 13,
    lineHeight: 21,
    padding: { top: 14, bottom: 14 },
    scrollBeyondLastLine: false,
    wordWrap: 'on',
    readOnly: selectedSkill.value?.editable === false
  })

  editorInstance.value.onDidChangeModelContent(() => {
    const value = editorInstance.value?.getValue() ?? ''

    if (value !== draftContent.value) {
      draftContent.value = value
    }
  })
}

async function loadSkillData() {
  try {
    const loadedSkills = await loadSkillsFromApi()
    const currentSelectedId = selectedSkillId.value

    if (loadedSkills.length === 0) {
      skills.value = []
      selectedSkillId.value = ''
      dataSourceMode.value = 'error'
      dataSourceMessage.value = '没有发现真实 skill'
      return
    }

    skills.value = loadedSkills
    selectedSkillId.value = loadedSkills.some((skill) => skill.id === currentSelectedId)
      ? currentSelectedId
      : sortedSkills.value[0]?.id ?? ''
    triggerMatches.value = []
    dataSourceMode.value = 'local'
    dataSourceMessage.value = `真实记录 ${loadedSkills.length} · 启用 ${loadedSkills.filter((skill) => skill.enabled).length}`
    void loadSkillUsageData()
  } catch {
    skills.value = []
    selectedSkillId.value = ''
    dataSourceMode.value = 'error'
    dataSourceMessage.value = '真实数据读取失败'
    skillUsageStats.value = {}
  }
}

async function loadSkillUsageData() {
  const requestId = ++usageRequestId
  usageState.value = 'loading'
  usageMessage.value = '正在读取真实会话日志'

  try {
    const usage = await loadSkillUsageFromApi()

    if (requestId !== usageRequestId) {
      return
    }

    skillUsageStats.value = usage.stats
    usageState.value = 'ready'
    usageMessage.value = `近 ${usage.summary.lookbackDays} 天 · ${usage.summary.matchedInvocations} 次已归属 · ${usage.summary.unmatchedInvocations} 次待归属 · ${usage.summary.scannedFiles} 个日志`
  } catch {
    if (requestId !== usageRequestId) {
      return
    }

    skillUsageStats.value = {}
    usageState.value = 'error'
    usageMessage.value = '真实日志统计读取失败'
  }
}

watch(selectedSkill, async (skill) => {
  if (!skill) {
    return
  }

  pendingRestoreFileName.value = null
  draftContent.value = skill.content

  await nextTick()
  createEditor()

  if (editorInstance.value && editorInstance.value.getValue() !== skill.content) {
    editorInstance.value.setValue(skill.content)
  }

  editorInstance.value?.updateOptions({
    readOnly: skill.editable === false
  })

  void loadSkillBackups(skill)
}, { immediate: true })

onMounted(() => {
  createEditor()
  void loadSkillData()
})

onBeforeUnmount(() => {
  window.clearTimeout(saveNoticeTimer)
  editorInstance.value?.dispose()
  stopLiveStream()
})
</script>

<template>
  <main class="control-panel">
    <header class="topbar">
      <section class="brand">
        <p class="eyebrow">Skills-CP</p>
        <h1>Skill 管理面板</h1>
      </section>

      <nav class="view-switch" aria-label="主视图切换">
        <button
          type="button"
          :class="{ active: activeView === 'manage' }"
          @click="activeView = 'manage'"
        >
          管理
        </button>
        <button
          type="button"
          :class="{ active: activeView === 'live' }"
          @click="activeView = 'live'"
        >
          实时
        </button>
      </nav>

      <form class="trigger-box" @submit.prevent="runTrigger">
        <label class="trigger-label" for="trigger-message">关键词规则模拟</label>
        <div class="trigger-row">
          <input
            id="trigger-message"
            v-model="triggerMessage"
            type="text"
            placeholder="输入一段消息，检查哪些已启用 skill 会被关键词规则命中"
          >
          <button class="primary-button" type="submit">
            <Search :size="17" />
            模拟匹配
          </button>
        </div>
      </form>
    </header>

    <section v-if="activeView === 'manage'" class="workspace">
      <aside class="skill-list" aria-label="Skill 列表">
        <div class="panel-heading">
          <div>
            <p class="eyebrow">真实来源 · 按 SKILL.md token 降序</p>
            <h2>Skills</h2>
          </div>
          <div class="list-summary">
            <span class="data-source" :class="dataSourceMode">{{ dataSourceMessage }}</span>
            <span class="count-badge">{{ filteredSkills.length }}/{{ sortedSkills.length }}</span>
          </div>
        </div>

        <CustomDirectoryManager @changed="loadSkillData" />

        <label class="inventory-filter">
          <Search :size="15" />
          <input
            v-model="inventoryQuery"
            type="search"
            placeholder="筛选名称、插件、来源或路径"
            aria-label="筛选 skill"
          >
        </label>

        <div class="inventory-facts">
          <span>{{ enabledSkillCount }} 条启用</span>
          <span>{{ duplicateGroupCount }} 组同名</span>
          <span>{{ usedSkillCount }} 条有日志实证</span>
        </div>

        <div class="usage-toolbar">
          <div class="segmented-control" aria-label="使用情况筛选">
            <button
              type="button"
              :class="{ active: usageFilter === 'all' }"
              @click="usageFilter = 'all'"
            >
              全部
            </button>
            <button
              type="button"
              :class="{ active: usageFilter === 'used' }"
              @click="usageFilter = 'used'"
            >
              90天已用
            </button>
            <button
              type="button"
              :class="{ active: usageFilter === 'unused' }"
              @click="usageFilter = 'unused'"
            >
              90天未见
            </button>
          </div>
          <span class="usage-summary" :class="usageState">{{ usageMessage }}</span>
        </div>

        <button
          v-for="skill in filteredSkills"
          :key="skill.id"
          class="skill-item"
          :class="{
            active: skill.id === selectedSkill?.id,
            matched: triggeredSkillIds.has(skill.id),
            disabled: !skill.enabled
          }"
          type="button"
          @click="selectSkill(skill.id)"
        >
          <span class="skill-main">
            <span class="skill-title-row">
              <span class="skill-title-left">
                <strong>{{ skill.name }}</strong>
                <span class="editor-badge" :class="getEditorBadge(skill).cls">{{ getEditorBadge(skill).label }}</span>
              </span>
              <span v-if="skill.tokenCount >= HIGH_COST_THRESHOLD" class="cost-badge">高成本</span>
            </span>
            <span class="skill-description">{{ skill.description }}</span>
          </span>

          <span class="skill-meta-row">
            <span class="type-tag" :class="skill.type">{{ getTypeLabel(skill.type) }}</span>
            <span>SKILL {{ formatTokenCount(skill.tokenCount) }} tokens</span>
          </span>

          <span class="skill-meta-row muted-row">
            <span>{{ skill.fileCount }} 个文件</span>
            <span>{{ skill.updatedAt }}</span>
          </span>

          <span v-if="skill.sourcePath" class="skill-source">
            {{ getSourceLabel(skill) }}
            <template v-if="skill.pluginVersion"> · v{{ skill.pluginVersion }}</template>
          </span>

          <span v-if="skill.sourcePath" class="skill-path">
            {{ skill.sourcePath }}
          </span>

          <span class="skill-footer">
            <span class="skill-signals">
              <span v-if="triggeredSkillIds.has(skill.id)" class="match-pill">模拟命中</span>
              <span v-if="(skill.duplicateCount ?? 1) > 1" class="duplicate-pill">
                同名 ×{{ skill.duplicateCount }}
              </span>
              <span v-if="skill.managed" class="managed-pill">受管理</span>
              <span
                class="usage-pill"
                :class="{ unused: !skillUsageStats[skill.id] }"
              >
                {{ skillUsageStats[skill.id]
                  ? `日志调用 ${skillUsageStats[skill.id].invocationCount}`
                  : '90天未见' }}
              </span>
            </span>
            <span class="status-pill" :class="{ inactive: !skill.enabled }">
              {{ getAvailabilityLabel(skill) }}
            </span>
          </span>
        </button>

        <p v-if="filteredSkills.length === 0" class="inventory-empty">没有符合筛选条件的 skill</p>
      </aside>

      <section v-if="selectedSkill" class="detail-panel">
        <div class="detail-header">
          <div>
            <p class="eyebrow">SKILL.md</p>
            <h2>{{ selectedSkill.name }}</h2>
            <p class="detail-description">{{ selectedSkill.description }}</p>
          </div>
          <div class="detail-actions">
            <span v-if="saveNotice" class="save-notice">{{ saveNotice }}</span>
            <button
              v-if="selectedPluginPlatform"
              class="secondary-button plugin-toggle-button"
              :class="{ enable: !selectedSkill.enabled }"
              type="button"
              :disabled="isUpdatingPlugin"
              @click="requestPluginToggle"
            >
              <Power :size="16" />
              {{ selectedSkill.enabled ? '禁用插件' : '启用插件' }}
            </button>
            <button
              v-else-if="selectedSkill.editable !== false"
              class="secondary-button"
              type="button"
              :disabled="!hasUnsavedChanges || isSaving || isRestoringBackup"
              @click="saveCurrentSkill"
            >
              <Save :size="16" />
              {{ isSaving ? '保存中' : '保存' }}
            </button>
            <button v-else class="secondary-button" type="button" disabled>
              <LockKeyhole :size="16" />
              受管理，只读
            </button>
          </div>
        </div>

        <div class="info-strip">
          <span>{{ getTypeLabel(selectedSkill.type) }}</span>
          <span>SKILL {{ formatTokenCount(selectedSkill.tokenCount) }} tokens</span>
          <span>{{ selectedSkill.fileCount }} 个文件</span>
          <span>{{ getAvailabilityLabel(selectedSkill) }}</span>
          <span v-if="selectedSkill.sourcePath">{{ getSourceLabel(selectedSkill) }}</span>
          <span>{{ getScopeLabel(selectedSkill) }}</span>
          <span v-if="selectedSkill.pluginVersion">v{{ selectedSkill.pluginVersion }}</span>
          <span v-if="(selectedSkill.duplicateCount ?? 1) > 1">
            同名来源 {{ selectedSkill.duplicateCount }} 个
          </span>
          <span>日志调用 {{ selectedSkillUsage?.invocationCount ?? 0 }} 次</span>
          <span>涉及 {{ selectedSkillUsage?.sessionCount ?? 0 }} 个会话</span>
          <span v-if="selectedSkillUsage">
            最近 {{ formatUsageDate(selectedSkillUsage.lastUsedAt) }}
          </span>
        </div>

        <section v-if="selectedSkill.tokenCost" class="token-breakdown" aria-label="Token 成本">
          <div class="token-heading">
            <div>
              <p class="eyebrow">Token 成本分解</p>
              <h3>{{ getTokenizerLabel(selectedSkill) }}</h3>
            </div>
            <span class="token-mode" :class="selectedSkill.tokenCost.tokenizerMode">
              {{ selectedSkill.tokenCost.tokenizerMode === 'native' ? '原生口径' : '代理口径' }}
            </span>
          </div>

          <div class="token-metrics">
            <div>
              <span>常驻索引估算</span>
              <strong>{{ formatTokenCount(selectedSkill.tokenCost.indexTokenCount) }}</strong>
            </div>
            <div>
              <span>SKILL.md</span>
              <strong>{{ formatTokenCount(selectedSkill.tokenCost.skillTokenCount) }}</strong>
            </div>
            <div>
              <span>潜在引用</span>
              <strong>{{ formatTokenCount(selectedSkill.tokenCost.referenceTokenCount) }}</strong>
            </div>
            <div>
              <span>潜在上限</span>
              <strong>{{ formatTokenCount(selectedSkill.tokenCost.potentialTokenCount) }}</strong>
            </div>
          </div>

          <details
            v-if="selectedSkill.tokenCost.referenceFiles.length"
            class="token-references"
          >
            <summary>
              查看 {{ selectedSkill.tokenCost.referencedFileCount }} 个直接提及的文本文件
            </summary>
            <div class="token-reference-list">
              <div
                v-for="reference in selectedSkill.tokenCost.referenceFiles"
                :key="reference.relativePath"
                class="token-reference-row"
              >
                <span>{{ reference.relativePath }}</span>
                <strong>{{ formatTokenCount(reference.tokenCount) }} tokens</strong>
              </div>
            </div>
          </details>

          <p v-if="selectedSkill.tokenCost.skippedReferenceCount" class="token-skipped">
            已跳过 {{ selectedSkill.tokenCost.skippedReferenceCount }} 个敏感、越界、不存在、过大或非文本引用
          </p>
        </section>

        <div v-if="pendingPluginEnabled !== null" class="plugin-confirmation" role="alert">
          <div>
            <strong>
              确认{{ pendingPluginEnabled ? '启用' : '禁用' }} {{ selectedSkill.pluginId }}
            </strong>
            <p>
              将影响当前来源的 {{ selectedPluginSkillCount }} 个 skill。修改前自动备份配置，新会话生效。
            </p>
          </div>
          <div class="plugin-confirmation-actions">
            <button
              class="secondary-button"
              type="button"
              :disabled="isUpdatingPlugin"
              @click="cancelPluginToggle"
            >
              取消
            </button>
            <button
              class="danger-button"
              :class="{ enable: pendingPluginEnabled }"
              type="button"
              :disabled="isUpdatingPlugin"
              @click="confirmPluginToggle"
            >
              <Power :size="16" />
              {{ isUpdatingPlugin ? '写入配置中' : `确认${pendingPluginEnabled ? '启用' : '禁用'}` }}
            </button>
          </div>
        </div>

        <div
          ref="editorElement"
          class="editor-shell"
          :class="{ readonly: selectedSkill.editable === false }"
        />

        <section v-if="selectedSkill.editable !== false" class="backup-history" aria-label="备份历史">
          <div class="panel-heading compact">
            <div>
              <p class="eyebrow">SKILL.md 备份</p>
              <h2>Versions</h2>
            </div>
            <span class="count-badge">{{ skillBackups.length }}</span>
          </div>

          <p v-if="isLoadingBackups" class="backup-state">正在读取备份历史</p>
          <p v-else-if="backupMessage" class="backup-state error">{{ backupMessage }}</p>

          <div v-else-if="skillBackups.length" class="backup-list">
            <div v-for="backup in skillBackups" :key="backup.fileName" class="backup-entry">
              <div class="backup-row">
                <span class="backup-name">{{ backup.fileName }}</span>
                <span class="backup-meta">
                  {{ backup.createdAt }}
                  <span>{{ formatFileSize(backup.size) }}</span>
                </span>
                <button
                  class="icon-button backup-restore-button"
                  type="button"
                  title="恢复此版本"
                  :aria-label="`恢复 ${backup.fileName}`"
                  :disabled="isRestoringBackup || isSaving"
                  @click="requestBackupRestore(backup.fileName)"
                >
                  <RotateCcw :size="15" />
                </button>
              </div>

              <div
                v-if="pendingRestoreFileName === backup.fileName"
                class="backup-restore-confirmation"
                role="alert"
              >
                <div>
                  <strong>恢复到 {{ backup.createdAt }}？</strong>
                  <p>
                    磁盘中的当前版本会先自动备份。
                    <span v-if="hasUnsavedChanges">编辑器中未保存的修改将丢失。</span>
                  </p>
                </div>
                <div class="backup-confirmation-actions">
                  <button
                    class="secondary-button"
                    type="button"
                    :disabled="isRestoringBackup"
                    @click="cancelBackupRestore"
                  >
                    取消
                  </button>
                  <button
                    class="danger-button"
                    type="button"
                    :disabled="isRestoringBackup"
                    @click="confirmBackupRestore"
                  >
                    <RotateCcw :size="16" />
                    {{ isRestoringBackup ? '恢复中' : '确认恢复' }}
                  </button>
                </div>
              </div>
            </div>
          </div>

          <p v-else class="backup-state">
            还没有备份，首次保存后会出现在这里
          </p>
        </section>

        <div class="trigger-result">
          <div class="panel-heading compact">
            <div>
              <p class="eyebrow">关键词规则模拟，不代表真实 Agent 决策</p>
              <h2>模拟结果</h2>
            </div>
          </div>

          <div v-if="triggerMatches.length" class="match-list">
            <article v-for="match in triggerMatches" :key="match.skill.id" class="match-card">
              <div>
                <strong>{{ match.skill.name }}</strong>
                <p>命中关键词：{{ match.matchedKeywords.join('、') }}</p>
              </div>
              <span>{{ match.score }}</span>
            </article>
          </div>

          <p v-else class="empty-result">
            当前没有匹配到已启用的 skill
          </p>

          <p v-if="selectedTriggerMatch" class="selected-match">
            当前选中 skill 命中 {{ selectedTriggerMatch.score }} 个关键词。
          </p>
        </div>
      </section>

      <section v-else class="detail-panel empty-detail">
        <strong>没有可显示的真实 skill</strong>
        <span>检查后端连接和本地 skill 配置。</span>
      </section>
    </section>

    <section v-if="activeView === 'live'" class="live-view">
      <div class="panel-heading">
        <div>
          <p class="eyebrow">实时 · 最近 10 分钟活跃会话</p>
          <h2>实时 Skill 调用</h2>
        </div>
        <span class="live-status" :class="liveState">{{ liveStatusLabel }}</span>
      </div>

      <p v-if="liveEvents.length === 0" class="inventory-empty">
        {{ liveState === 'connected' ? '暂无活跃 Claude 会话的 Skill 调用' : '正在连接实时流…' }}
      </p>

      <ul v-else class="live-list">
        <li v-for="(event, index) in liveEvents" :key="`${event.sessionId}-${event.timestamp}-${index}`" class="live-item">
          <span class="live-time">{{ formatLiveTime(event.timestamp) }}</span>
          <span class="live-skill">{{ event.skillName }}</span>
          <span class="live-tag" :class="event.invocationType">{{ invocationLabel(event) }}</span>
          <span v-if="event.pluginName" class="live-plugin">{{ event.pluginName }}</span>
          <span class="live-session">{{ shortSessionId(event.sessionId) }}</span>
        </li>
      </ul>
    </section>
  </main>
</template>
