<script setup lang="ts">
import { ref, watch } from 'vue'
import ModalDialog from '@/components/base/ModalDialog.vue'
import { projectApi } from '@/api/resources'
import { useSessionStore } from '@/stores/session'
import { useUiStore } from '@/stores/ui'

const props = defineProps<{ open: boolean }>()
const emit = defineEmits<{ (e: 'close'): void; (e: 'created', id: string): void }>()

const session = useSessionStore()
const ui = useUiStore()
const name = ref('')
const busy = ref(false)
const error = ref('')

watch(
  () => props.open,
  open => {
    if (open) {
      name.value = ''
      error.value = ''
      busy.value = false
    }
  }
)

async function submit() {
  const value = name.value.trim()
  if (!value) {
    error.value = '请输入项目名称'
    return
  }
  busy.value = true
  error.value = ''
  try {
    const res = await projectApi.create({ name: value })
    session.applyState(res.state)
    ui.toast('项目已创建', 'ok')
    emit('created', res.project.id)
  } catch (err) {
    error.value = err instanceof Error ? err.message : '创建失败'
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <ModalDialog :open="open" title="新建项目" width="420px" @close="emit('close')">
    <div class="field">
      <label>项目名称</label>
      <input v-model="name" placeholder="如：询报价工作台" @keyup.enter="submit" />
    </div>
    <p v-if="error" class="form-error">{{ error }}</p>
    <template #footer>
      <button class="btn" type="button" @click="emit('close')">取消</button>
      <button class="btn primary" type="button" :disabled="busy" @click="submit">
        {{ busy ? '创建中…' : '创建' }}
      </button>
    </template>
  </ModalDialog>
</template>
