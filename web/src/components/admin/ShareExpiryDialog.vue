<script setup lang="ts">
import { ref, watch } from 'vue'
import ModalDialog from '@/components/base/ModalDialog.vue'
import { api } from '@/api/client'
import { useSessionStore } from '@/stores/session'
import { useUiStore } from '@/stores/ui'
import type { StatePayload } from '@/api/types'

interface ShareLike {
  id: string
  expiresAt: string | null
}

const props = defineProps<{ open: boolean; share: ShareLike | null }>()
const emit = defineEmits<{ (e: 'close'): void }>()

const session = useSessionStore()
const ui = useUiStore()

const days = ref(7)
const busy = ref(false)

watch(
  () => props.open,
  open => {
    if (!open) return
    busy.value = false
    const share = props.share
    if (!share?.expiresAt) {
      days.value = 0
      return
    }
    const left = Math.round((new Date(share.expiresAt).getTime() - Date.now()) / 86400_000)
    days.value = left > 30 ? 30 : left > 14 ? 30 : left > 7 ? 14 : 7
  },
  { immediate: true }
)

async function submit() {
  if (!props.share) return
  busy.value = true
  try {
    const res = await api.patch<{ ok: true; state: StatePayload }>(`/api/shares/${props.share.id}`, {
      expiresDays: days.value
    })
    session.applyState(res.state)
    ui.toast(days.value ? `有效期已设为 ${days.value} 天` : '已设为永久有效', 'ok')
    emit('close')
  } catch (err) {
    ui.toast(err instanceof Error ? err.message : '保存失败', 'err')
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <ModalDialog :open="open" title="设置有效期" width="420px" @close="emit('close')">
    <div class="field">
      <label>链接有效期</label>
      <select v-model.number="days">
        <option :value="7">7 天</option>
        <option :value="14">14 天</option>
        <option :value="30">30 天</option>
        <option :value="0">永久有效</option>
      </select>
      <div class="help">从保存时重新计时；过期后链接显示「已失效」，仍可重新生成或再设有效期。</div>
    </div>
    <template #footer>
      <button class="btn" type="button" @click="emit('close')">取消</button>
      <button class="btn primary" type="button" :disabled="busy" @click="submit">保存</button>
    </template>
  </ModalDialog>
</template>
