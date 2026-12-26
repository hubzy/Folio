<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import type { StatePayload } from '@/api/types'
import { api } from '@/api/client'
import AppIcon from '@/components/base/AppIcon.vue'
import ModalDialog from '@/components/base/ModalDialog.vue'
import { useSessionStore } from '@/stores/session'
import { useUiStore } from '@/stores/ui'
import { useWorkspaceStore } from '@/stores/workspace'

const props = defineProps<{ open: boolean; pageId: string }>()

const emit = defineEmits<{
  (e: 'close'): void
  (e: 'deleted', id: string): void
}>()

const session = useSessionStore()
const ui = useUiStore()
const workspace = useWorkspaceStore()

const page = computed(() => workspace.pages.find(item => item.id === props.pageId) || null)
const groups = computed(() => (page.value ? workspace.groupsOfProject(page.value.projectId) : []))
const archived = computed(() => workspace.projectById(page.value?.projectId || '')?.status === 'archived')
const canWrite = computed(() => Boolean(session.caps?.canWrite) && ui.mode === 'design' && !archived.value)

const title = ref('')
const groupId = ref('')
const saving = ref(false)

watch(
  () => [props.open, props.pageId],
  () => {
    if (!props.open || !page.value) return
    title.value = page.value.title
    groupId.value = page.value.groupId
  }
)

async function save() {
  if (!page.value || !canWrite.value || saving.value) return
  saving.value = true
  try {
    const res = await api.patch<{ ok: true; state: StatePayload }>(`/api/pages/${page.value.id}`, {
      title: title.value.trim() || page.value.title,
      groupId: groupId.value
    })
    session.applyState(res.state)
    ui.toast('页面信息已保存', 'ok')
    emit('close')
  } catch (err) {
    ui.toast(err instanceof Error ? err.message : '保存失败', 'err')
  } finally {
    saving.value = false
  }
}

function preview() {
  if (!page.value) return
  const src = `/view/${page.value.id}`
  const win = window.open(src, '_blank')
  if (!win) location.href = src
}


async function remove() {
  if (!page.value || !canWrite.value) return
  const target = page.value
  const ok = await ui.confirm({
    title: '移入回收站',
    message: '页面会进入回收站，30 天内可恢复。',
    okText: '移入回收站',
    danger: true
  })
  if (!ok) return
  try {
    const res = await api.del<{ ok: true; state: StatePayload }>(`/api/pages/${target.id}`)
    session.applyState(res.state)
    ui.toast('已移入回收站')
    emit('deleted', target.id)
    emit('close')
  } catch (err) {
    ui.toast(err instanceof Error ? err.message : '删除失败', 'err')
  }
}
</script>

<template>
  <ModalDialog :open="open && Boolean(page)" title="页面操作" width="420px" @close="emit('close')">
    <template v-if="page">
      <div style="font-size: 12px; color: #8a94a3; margin-bottom: 12px">{{ page.title }}</div>
      <div class="field">
        <label>重命名</label>
        <input v-model="title" :disabled="!canWrite" placeholder="页面标题" />
      </div>
      <div class="field">
        <label>移动到分组</label>
        <select v-model="groupId" :disabled="!canWrite">
          <option v-for="group in groups" :key="group.id" :value="group.id">{{ group.name }}</option>
        </select>
      </div>
      <div style="display: flex; flex-direction: column; gap: 7px; margin-top: 14px">
        <button v-if="canWrite" class="btn primary" type="button" :disabled="saving" @click="save">
          <AppIcon name="check" /><span>保存修改</span>
        </button>
        <button class="btn" type="button" style="justify-content: flex-start" @click="preview">
          <AppIcon name="external" /><span>新窗口预览</span>
        </button>
        <button v-if="canWrite" class="btn danger" type="button" style="justify-content: flex-start" @click="remove">
          <AppIcon name="trash" /><span>移入回收站</span>
        </button>
      </div>
    </template>
  </ModalDialog>
</template>
