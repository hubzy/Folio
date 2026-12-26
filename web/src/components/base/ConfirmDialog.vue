<script setup lang="ts">
import ModalDialog from './ModalDialog.vue'
import { useUiStore } from '@/stores/ui'

const ui = useUiStore()
</script>

<template>
  <ModalDialog
    :open="Boolean(ui.confirmOptions)"
    :title="ui.confirmOptions?.title || '确认'"
    width="420px"
    :close-on-backdrop="false"
    @close="ui.resolveConfirm(false)"
  >
    <p class="confirm-text">{{ ui.confirmOptions?.message }}</p>
    <template #footer>
      <button class="btn" type="button" @click="ui.resolveConfirm(false)">
        {{ ui.confirmOptions?.cancelText || '取消' }}
      </button>
      <button
        class="btn"
        :class="ui.confirmOptions?.danger ? 'danger' : 'primary'"
        type="button"
        @click="ui.resolveConfirm(true)"
      >
        {{ ui.confirmOptions?.okText || '确定' }}
      </button>
    </template>
  </ModalDialog>
</template>
