<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import type { StatePayload } from '@/api/types'
import { api } from '@/api/client'
import ModalDialog from '@/components/base/ModalDialog.vue'
import { useSessionStore } from '@/stores/session'
import { useUiStore } from '@/stores/ui'
import { useWorkspaceStore } from '@/stores/workspace'

const props = defineProps<{ open: boolean; groupId: string }>()

const emit = defineEmits<{ (e: 'close'): void }>()

const session = useSessionStore()
const ui = useUiStore()
const workspace = useWorkspaceStore()

const group = computed(() => workspace.groups.find(item => item.id === props.groupId) || null)
const canManage = computed(() => Boolean(session.caps?.canManage) && ui.mode === 'design')

const name = ref('')
const sort = ref(0)
const saving = ref(false)

watch(
  () => [props.open, props.groupId],
  () => {
    if (!props.open || !group.value) return
    name.value = group.value.name
    sort.value = group.value.sort || 0
  }
)

async function save() {
  if (!group.value || !canManage.value || saving.value) return
  saving.value = true
  try {
    const res = await api.patch<{ ok: true; state: StatePayload }>(`/api/groups/${group.value.id}`, {
      name: name.value.trim() || group.value.name,
      sort: Number(sort.value) || 0
    })
    session.applyState(res.state)
    ui.toast('分组已保存', 'ok')
    emit('close')
  } catch (err) {
    ui.toast(err instanceof Error ? err.message : '保存失败', 'err')
  } finally {
    saving.value = false
  }
}

async function remove() {
  if (!group.value || !canManage.value) return
  const target = group.value
  const ok = await ui.confirm({
    title: '删除分组',
    message: '分组内的页面会自动回落到默认分组，页面本身不会被删除。',
    okText: '删除分组',
    danger: true
  })
  if (!ok) return
  try {
    const res = await api.del<{ ok: true; state: StatePayload }>(`/api/groups/${target.id}`)
    session.applyState(res.state)
    ui.toast('分组已删除')
    emit('close')
  } catch (err) {
    ui.toast(err instanceof Error ? err.message : '删除失败', 'err')
  }
}
</script>

<template>
  <ModalDialog :open="open && Boolean(group)" title="分组设置" width="420px" @close="emit('close')">
    <template v-if="group">
      <div class="field">
        <label>分组名称</label>
        <input v-model="name" />
      </div>
      <div class="field">
        <label>排序</label>
        <input v-model.number="sort" type="number" />
        <div class="help">数字越小越靠前；页面删除分组时会自动回落到默认分组。</div>
      </div>
    </template>
    <template #footer>
      <button v-if="group && !group.isDefault" class="btn danger" type="button" @click="remove">删除分组</button>
      <span style="flex: 1"></span>
      <button class="btn" type="button" @click="emit('close')">取消</button>
      <button class="btn primary" type="button" :disabled="saving" @click="save">保存</button>
    </template>
  </ModalDialog>
</template>
