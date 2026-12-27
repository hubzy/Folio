<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, watch } from 'vue'
import { useRoute } from 'vue-router'
import router, { syncDocumentTitle } from '@/router'
import { useWorkspaceStore } from '@/stores/workspace'
import AppShell from '@/layouts/AppShell.vue'
import ToastHost from '@/components/base/ToastHost.vue'
import ConfirmDialog from '@/components/base/ConfirmDialog.vue'
import UpdateDialog from '@/components/base/UpdateDialog.vue'
import { bindDesktopUpdateTrigger } from '@/utils/update'

const route = useRoute()
const bare = computed(() => route.meta.bare === true)

// 项目数据异步加载完成后补刷标题（项目页带上项目名，桌面端标签栏随之更新）
const workspace = useWorkspaceStore()
watch(() => workspace.data, () => syncDocumentTitle(route))

/** 禁用浏览器页面缩放：Ctrl/⌘ + 滚轮、触控板捏合 */
function onGlobalWheel(event: WheelEvent) {
  if (!event.ctrlKey && !event.metaKey) return
  event.preventDefault()
}

/** 禁用浏览器页面缩放：Ctrl/⌘ + / - / 0 */
function onGlobalKeydown(event: KeyboardEvent) {
  if ((!event.ctrlKey && !event.metaKey) || event.altKey) return
  const key = event.key
  if (key === '+' || key === '=' || key === '-' || key === '_' || key === '0') {
    event.preventDefault()
  }
}

onMounted(() => {
  // 必须显式 passive:false，否则浏览器会把 wheel 当作被动监听而忽略 preventDefault
  window.addEventListener('wheel', onGlobalWheel, { passive: false })
  window.addEventListener('keydown', onGlobalKeydown, true)
  // 桌面客户端菜单「检查更新」→ 当前页面弹窗（浏览器端无此桥，自动跳过）
  bindDesktopUpdateTrigger()
})

onBeforeUnmount(() => {
  window.removeEventListener('wheel', onGlobalWheel)
  window.removeEventListener('keydown', onGlobalKeydown, true)
})
</script>

<template>
  <RouterView v-if="bare" />
  <AppShell v-else>
    <RouterView />
  </AppShell>
  <ToastHost />
  <ConfirmDialog />
  <UpdateDialog />
</template>
