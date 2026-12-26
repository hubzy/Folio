<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import ModalDialog from '@/components/base/ModalDialog.vue'
import { groupApi } from '@/api/resources'
import { useSessionStore } from '@/stores/session'
import { useUiStore } from '@/stores/ui'

const session = useSessionStore()
const ui = useUiStore()
const name = ref('')
const busy = ref(false)

const open = computed(() => Boolean(ui.groupDialogProjectId))

watch(
  () => ui.groupDialogProjectId,
  id => {
    if (id) name.value = ''
  }
)

async function save() {
  if (!ui.groupDialogProjectId || busy.value) return
  const value = name.value.trim()
  if (!value) {
    ui.toast('请输入分组名称', 'err')
    return
  }
  busy.value = true
  try {
    const res = await groupApi.create(ui.groupDialogProjectId, value)
    session.applyState(res.state)
    ui.toast('分组已创建', 'ok')
    ui.closeNewGroup()
  } catch (err) {
    ui.toast(err instanceof Error ? err.message : '创建失败', 'err')
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <ModalDialog :open="open" title="新建分组" width="420px" @close="ui.closeNewGroup()">
    <div class="field">
      <label>分组名称</label>
      <input v-model="name" maxlength="20" placeholder="如：首页 / 列表页" @keyup.enter="save" />
    </div>
    <template #footer>
      <button class="btn" type="button" @click="ui.closeNewGroup()">取消</button>
      <button class="btn primary" type="button" :disabled="busy" @click="save">创建</button>
    </template>
  </ModalDialog>
</template>
