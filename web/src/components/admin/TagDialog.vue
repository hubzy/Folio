<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import ModalDialog from '@/components/base/ModalDialog.vue'
import { api } from '@/api/client'
import { useSessionStore } from '@/stores/session'
import { useUiStore } from '@/stores/ui'
import { useWorkspaceStore } from '@/stores/workspace'
import type { StatePayload } from '@/api/types'

const COLORS = ['#185fa5', '#2f6fed', '#0f7b6c', '#12a56a', '#b45309', '#dc2626', '#7c3aed', '#111827', '#94a3b8']

const props = withDefaults(
  defineProps<{
    open: boolean
    tagId?: string
    type?: string
  }>(),
  { tagId: '', type: 'normal' }
)

const emit = defineEmits<{ (e: 'close'): void }>()

const session = useSessionStore()
const ui = useUiStore()
const workspace = useWorkspaceStore()

const name = ref('')
const color = ref('#185fa5')
const tagType = ref('normal')
const busy = ref(false)

const tag = computed(() => workspace.tags.find(item => item.id === props.tagId) || null)
const title = computed(() => {
  if (tag.value) return '编辑标签'
  return tagType.value === 'status' ? '新建状态标签' : '新建普通标签'
})

watch(
  () => props.open,
  open => {
    if (!open) return
    const current = workspace.tags.find(item => item.id === props.tagId)
    name.value = current?.name || ''
    color.value = current?.color || '#185fa5'
    tagType.value = current?.type || props.type || 'normal'
    busy.value = false
  },
  { immediate: true }
)

async function submit() {
  const value = name.value.trim()
  if (!value) {
    ui.toast('请输入标签名', 'err')
    return
  }
  busy.value = true
  try {
    if (tag.value) {
      const res = await api.patch<{ ok: true; state: StatePayload }>(`/api/tags/${tag.value.id}`, {
        name: value,
        color: color.value,
        type: tagType.value
      })
      session.applyState(res.state)
      ui.toast('标签已保存', 'ok')
    } else {
      const res = await api.post<{ ok: true; state: StatePayload }>('/api/tags', {
        name: value,
        color: color.value,
        type: tagType.value
      })
      session.applyState(res.state)
      ui.toast('标签已创建', 'ok')
    }
    emit('close')
  } catch (err) {
    ui.toast(err instanceof Error ? err.message : '保存失败', 'err')
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <ModalDialog :open="open" :title="title" width="420px" @close="emit('close')">
    <div class="field">
      <label>标签名称</label>
      <input v-model="name" placeholder="如：看板 / 已交付" @keyup.enter="submit" />
    </div>
    <div class="field">
      <label>颜色</label>
      <input v-model="color" type="color" style="height: 36px; padding: 3px" />
      <div class="tag-picker" style="margin-top: 8px">
        <button
          v-for="item in COLORS"
          :key="item"
          class="tag-opt"
          type="button"
          style="padding: 3px 8px"
          @click="color = item"
        >
          <span class="d" :style="{ background: item }"></span>{{ item }}
        </button>
      </div>
    </div>
    <div class="field">
      <label>类型</label>
      <select v-model="tagType" :disabled="Boolean(tag)">
        <option value="normal">普通标签</option>
        <option value="status">状态标签（每页最多 1 个）</option>
      </select>
    </div>
    <template #footer>
      <button class="btn" type="button" @click="emit('close')">取消</button>
      <button class="btn primary" type="button" :disabled="busy" @click="submit">
        {{ tag ? '保存' : '创建' }}
      </button>
    </template>
  </ModalDialog>
</template>
