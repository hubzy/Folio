<script setup lang="ts">
import { useUiStore } from '@/stores/ui'
import type { ToastItem } from '@/stores/ui'
import AppIcon from '@/components/base/AppIcon.vue'

const ui = useUiStore()

const ICON_OF: Record<ToastItem['type'], string> = {
  ok: 'check',
  err: 'alert',
  info: 'info'
}

function iconName(type: ToastItem['type']) {
  return ICON_OF[type] || 'info'
}
</script>

<template>
  <Teleport to="body">
    <div id="toasts">
      <div
        v-for="item in ui.toasts"
        :key="item.id"
        class="toast"
        :class="item.type"
        role="status"
        @click="ui.dismiss(item.id)"
      >
        <AppIcon class="toast-icon" :name="iconName(item.type)" />
        <span class="toast-text">{{ item.text }}</span>
        <button
          class="toast-close"
          type="button"
          aria-label="关闭提示"
          @click.stop="ui.dismiss(item.id)"
        >
          <AppIcon name="close" />
        </button>
      </div>
    </div>
  </Teleport>
</template>
