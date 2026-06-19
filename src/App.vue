<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import { Power, Save, Search } from '@lucide/vue'
import * as monaco from 'monaco-editor/esm/vs/editor/editor.api.js'
import 'monaco-editor/esm/vs/basic-languages/markdown/markdown.contribution.js'
import './monacoEnvironment'
import { mockSkills } from './data/mockSkills'
import {
  loadSkillBackupsFromApi,
  loadSkillsFromApi,
  saveSkillContentToApi
} from './services/skillsApi'
import type { Skill, SkillBackup, SkillType, TriggerMatch } from './types/skill'
import { findTriggeredSkills } from './utils/triggerMatcher'

const HIGH_COST_THRESHOLD = 4500
const SAVE_NOTICE_DURATION = 1800

const skills = ref<Skill[]>(mockSkills.map((skill) => ({ ...skill })))
const selectedSkillId = ref(skills.value[0]?.id ?? '')
const draftContent = ref('')
const triggerMessage = ref('')
const triggerMatches = ref<TriggerMatch[]>([])
const saveNotice = ref('')
const isSaving = ref(false)
const skillBackups = ref<SkillBackup[]>([])
const isLoadingBackups = ref(false)
const backupMessage = ref('')
const dataSourceMessage = ref('正在扫描本地 skills')
const dataSourceMode = ref<'loading' | 'local' | 'mock'>('loading')
const editorElement = ref<HTMLElement | null>(null)
const editorInstance = shallowRef<monaco.editor.IStandaloneCodeEditor | null>(null)
let saveNoticeTimer = 0
let backupRequestId = 0

const sortedSkills = computed(() => {
  return [...skills.value].sort((leftSkill, rightSkill) => rightSkill.tokenCount - leftSkill.tokenCount)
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

function getSourceLabel(skill: Skill): string {
  if (!skill.sourceType) {
    return 'mock'
  }

  return skill.sourceType
}

function selectSkill(skillId: string) {
  selectedSkillId.value = skillId
}

function runTrigger() {
  triggerMatches.value = findTriggeredSkills(triggerMessage.value, skills.value)

  if (triggerMatches.value[0]) {
    selectedSkillId.value = triggerMatches.value[0].skill.id
  }
}

function toggleSkill(skillId: string) {
  const skill = skills.value.find((currentSkill) => currentSkill.id === skillId)

  if (!skill) {
    return
  }

  skill.enabled = !skill.enabled

  if (triggerMessage.value.trim()) {
    runTrigger()
  }
}

async function saveCurrentSkill() {
  const skill = selectedSkill.value

  if (!skill) {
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

  monaco.editor.defineTheme('skills-cp-light', {
    base: 'vs',
    inherit: true,
    rules: [],
    colors: {
      'editor.background': '#fbfcf8',
      'editor.foreground': '#20251f',
      'editorLineNumber.foreground': '#8d9488',
      'editorCursor.foreground': '#2d6f5f',
      'editor.selectionBackground': '#cde7dc',
      'editor.lineHighlightBackground': '#eef5ed'
    }
  })

  editorInstance.value = monaco.editor.create(editorElement.value, {
    value: draftContent.value,
    language: 'markdown',
    theme: 'skills-cp-light',
    automaticLayout: true,
    minimap: { enabled: false },
    fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace',
    fontSize: 13,
    lineHeight: 21,
    padding: { top: 14, bottom: 14 },
    scrollBeyondLastLine: false,
    wordWrap: 'on'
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

    if (loadedSkills.length === 0) {
      dataSourceMode.value = 'mock'
      dataSourceMessage.value = '未扫描到本地 skill，当前显示 mock 数据'
      return
    }

    skills.value = loadedSkills
    selectedSkillId.value = sortedSkills.value[0]?.id ?? ''
    triggerMatches.value = []
    dataSourceMode.value = 'local'
    dataSourceMessage.value = `已扫描到 ${loadedSkills.length} 个本地 skill`
  } catch {
    dataSourceMode.value = 'mock'
    dataSourceMessage.value = '后端未连接，当前显示 mock 数据'
  }
}

watch(selectedSkill, async (skill) => {
  if (!skill) {
    return
  }

  draftContent.value = skill.content

  await nextTick()

  if (editorInstance.value && editorInstance.value.getValue() !== skill.content) {
    editorInstance.value.setValue(skill.content)
  }

  void loadSkillBackups(skill)
}, { immediate: true })

onMounted(() => {
  createEditor()
  void loadSkillData()
})

onBeforeUnmount(() => {
  window.clearTimeout(saveNoticeTimer)
  editorInstance.value?.dispose()
})
</script>

<template>
  <main class="control-panel">
    <header class="topbar">
      <section class="brand">
        <p class="eyebrow">Skills-CP</p>
        <h1>Claude Code Skills 管理面板</h1>
      </section>

      <form class="trigger-box" @submit.prevent="runTrigger">
        <label class="trigger-label" for="trigger-message">试触发消息</label>
        <div class="trigger-row">
          <input
            id="trigger-message"
            v-model="triggerMessage"
            type="text"
            placeholder="例如：帮我分析 PDF 表格，顺便 review 代码"
          >
          <button class="primary-button" type="submit">
            <Search :size="17" />
            试触发
          </button>
        </div>
      </form>
    </header>

    <section class="workspace">
      <aside class="skill-list" aria-label="Skill 列表">
        <div class="panel-heading">
          <div>
            <p class="eyebrow">按 token 成本降序</p>
            <h2>Skills</h2>
          </div>
          <div class="list-summary">
            <span class="data-source" :class="dataSourceMode">{{ dataSourceMessage }}</span>
            <span class="count-badge">{{ sortedSkills.length }}</span>
          </div>
        </div>

        <button
          v-for="skill in sortedSkills"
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
              <strong>{{ skill.name }}</strong>
              <span v-if="skill.tokenCount >= HIGH_COST_THRESHOLD" class="cost-badge">高成本</span>
            </span>
            <span class="skill-description">{{ skill.description }}</span>
          </span>

          <span class="skill-meta-row">
            <span class="type-tag" :class="skill.type">{{ getTypeLabel(skill.type) }}</span>
            <span>{{ formatTokenCount(skill.tokenCount) }} tokens</span>
          </span>

          <span class="skill-meta-row muted-row">
            <span>{{ skill.fileCount }} 个文件</span>
            <span>{{ skill.updatedAt }}</span>
          </span>

          <span v-if="skill.sourcePath" class="skill-source">
            {{ getSourceLabel(skill) }} · {{ skill.sourcePath }}
          </span>

          <span class="skill-footer">
            <span v-if="triggeredSkillIds.has(skill.id)" class="match-pill">命中</span>
            <span v-else class="match-placeholder">未命中</span>
            <span class="toggle-wrap" @click.stop>
              <input
                :id="`toggle-${skill.id}`"
                class="toggle-input"
                type="checkbox"
                :checked="skill.enabled"
                @change="toggleSkill(skill.id)"
              >
              <label class="toggle-label" :for="`toggle-${skill.id}`">
                <Power :size="13" />
                {{ skill.enabled ? '启用' : '禁用' }}
              </label>
            </span>
          </span>
        </button>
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
              class="secondary-button"
              type="button"
              :disabled="!hasUnsavedChanges || isSaving"
              @click="saveCurrentSkill"
            >
              <Save :size="16" />
              {{ isSaving ? '保存中' : '保存' }}
            </button>
          </div>
        </div>

        <div class="info-strip">
          <span>{{ getTypeLabel(selectedSkill.type) }}</span>
          <span>{{ formatTokenCount(selectedSkill.tokenCount) }} tokens</span>
          <span>{{ selectedSkill.fileCount }} 个文件</span>
          <span>{{ selectedSkill.enabled ? '已启用' : '已禁用' }}</span>
          <span v-if="selectedSkill.sourcePath">{{ getSourceLabel(selectedSkill) }}</span>
        </div>

        <div ref="editorElement" class="editor-shell" />

        <section class="backup-history" aria-label="备份历史">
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
            <div v-for="backup in skillBackups" :key="backup.fileName" class="backup-row">
              <span class="backup-name">{{ backup.fileName }}</span>
              <span class="backup-meta">
                {{ backup.createdAt }}
                <span>{{ formatFileSize(backup.size) }}</span>
              </span>
            </div>
          </div>

          <p v-else class="backup-state">
            {{ selectedSkill.sourcePath ? '还没有备份，首次保存后会出现在这里' : 'mock 数据不读取本地备份' }}
          </p>
        </section>

        <div class="trigger-result">
          <div class="panel-heading compact">
            <div>
              <p class="eyebrow">模拟触发结果</p>
              <h2>Matches</h2>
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
            当前没有匹配到可触发 skill
          </p>

          <p v-if="selectedTriggerMatch" class="selected-match">
            当前选中 skill 命中 {{ selectedTriggerMatch.score }} 个关键词。
          </p>
        </div>
      </section>
    </section>
  </main>
</template>
