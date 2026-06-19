<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { FolderCog, Plus, Trash2 } from '@lucide/vue'
import {
  addCustomSkillDirectoryFromApi,
  loadCustomSkillDirectoriesFromApi,
  removeCustomSkillDirectoryFromApi
} from '../services/skillsApi'
import type { CustomSkillDirectory } from '../services/skillsApi'

const emit = defineEmits<{
  changed: []
}>()

const directories = ref<CustomSkillDirectory[]>([])
const directoryPath = ref('')
const directoryMessage = ref('')
const messageState = ref<'success' | 'error' | ''>('')
const isOpen = ref(false)
const isLoading = ref(false)
const isAdding = ref(false)
const isRemoving = ref(false)
const pendingRemovalPath = ref<string | null>(null)

const isBusy = computed(() => isAdding.value || isRemoving.value)

async function loadDirectories() {
  isLoading.value = true

  try {
    directories.value = await loadCustomSkillDirectoriesFromApi()
  } catch (error) {
    showMessage(error instanceof Error ? error.message : '自定义目录读取失败', 'error')
  } finally {
    isLoading.value = false
  }
}

async function addDirectory() {
  const path = directoryPath.value.trim()

  if (!path) {
    showMessage('请输入绝对目录路径', 'error')
    return
  }

  isAdding.value = true

  try {
    const result = await addCustomSkillDirectoryFromApi(path)
    directoryPath.value = ''
    await loadDirectories()
    showMessage(`已添加 ${result.directory.label}`, 'success')
    emit('changed')
  } catch (error) {
    showMessage(error instanceof Error ? error.message : '添加目录失败', 'error')
  } finally {
    isAdding.value = false
  }
}

function requestRemoval(path: string) {
  pendingRemovalPath.value = path
}

function cancelRemoval() {
  pendingRemovalPath.value = null
}

async function confirmRemoval(directory: CustomSkillDirectory) {
  isRemoving.value = true

  try {
    await removeCustomSkillDirectoryFromApi(directory.path)
    pendingRemovalPath.value = null
    await loadDirectories()
    showMessage(`已移除 ${directory.label}`, 'success')
    emit('changed')
  } catch (error) {
    showMessage(error instanceof Error ? error.message : '移除目录失败', 'error')
  } finally {
    isRemoving.value = false
  }
}

function toggleManager() {
  isOpen.value = !isOpen.value

  if (isOpen.value) {
    void loadDirectories()
  }
}

function showMessage(message: string, state: 'success' | 'error') {
  directoryMessage.value = message
  messageState.value = state
}

onMounted(() => {
  void loadDirectories()
})
</script>

<template>
  <section class="directory-manager" aria-label="自定义扫描目录">
    <button
      class="directory-toggle"
      :class="{ active: isOpen }"
      type="button"
      :aria-expanded="isOpen"
      @click="toggleManager"
    >
      <span>
        <FolderCog :size="16" />
        扫描目录
      </span>
      <strong>{{ directories.length }}</strong>
    </button>

    <div v-if="isOpen" class="directory-panel">
      <form class="directory-form" @submit.prevent="addDirectory">
        <input
          v-model="directoryPath"
          type="text"
          placeholder="/absolute/path/to/skills"
          aria-label="自定义 skill 目录路径"
          :disabled="isBusy"
        >
        <button class="primary-button" type="submit" :disabled="isBusy">
          <Plus :size="16" />
          {{ isAdding ? '添加中' : '添加' }}
        </button>
      </form>

      <p
        v-if="directoryMessage"
        class="directory-message"
        :class="messageState"
        role="status"
      >
        {{ directoryMessage }}
      </p>

      <p v-if="isLoading" class="directory-empty">正在读取目录</p>
      <div v-else-if="directories.length" class="directory-list">
        <div v-for="directory in directories" :key="directory.path" class="directory-entry">
          <div class="directory-row">
            <span class="directory-path" :title="directory.path">{{ directory.path }}</span>
            <span class="directory-availability" :class="{ missing: !directory.available }">
              {{ directory.available ? '可用' : '不可用' }}
            </span>
            <button
              class="icon-button directory-remove-button"
              type="button"
              title="移除扫描目录"
              :aria-label="`移除 ${directory.path}`"
              :disabled="isBusy"
              @click="requestRemoval(directory.path)"
            >
              <Trash2 :size="15" />
            </button>
          </div>

          <div
            v-if="pendingRemovalPath === directory.path"
            class="directory-confirmation"
            role="alert"
          >
            <span>仅取消扫描，不删除目录文件。</span>
            <div class="directory-confirmation-actions">
              <button
                class="secondary-button"
                type="button"
                :disabled="isRemoving"
                @click="cancelRemoval"
              >
                取消
              </button>
              <button
                class="danger-button"
                type="button"
                :disabled="isRemoving"
                @click="confirmRemoval(directory)"
              >
                <Trash2 :size="15" />
                {{ isRemoving ? '移除中' : '确认移除' }}
              </button>
            </div>
          </div>
        </div>
      </div>
      <p v-else class="directory-empty">尚未添加自定义目录</p>
    </div>
  </section>
</template>
