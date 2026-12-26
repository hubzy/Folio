<script setup lang="ts">
import { computed } from 'vue'
import type { Mode, Project } from '@/api/types'
import AppIcon from '@/components/base/AppIcon.vue'
import { useSessionStore } from '@/stores/session'
import { useUiStore } from '@/stores/ui'

const props = defineProps<{
  project: Project
  canWrite: boolean
  canCreateShare: boolean
  archived: boolean
  share?: boolean
  shareScope?: string
}>()

const emit = defineEmits<{
  (e: 'share'): void
  (e: 'import'): void
}>()

const MODE_LABEL: Record<Mode, string> = { preview: '预览', design: '设计', dev: '开发' }

const session = useSessionStore()
const ui = useUiStore()

const modes = computed<Mode[]>(() => session.caps?.modes || [])

function setMode(mode: Mode) {
  ui.setMode(mode, modes.value)
}
</script>

<template>
  <div class="crumbs">
    <template v-if="share">
      <span class="cur">{{ project.name }}</span>
      <span class="rev-chip">{{ project.pageCount }} 页</span>
      <span class="badge blue">{{ shareScope === 'page' ? '单页只读分享' : '项目只读分享' }}</span>
    </template>
    <template v-else>
      <router-link to="/all">所有项目</router-link>
      <span class="sep">/</span>
      <span class="cur">{{ project.name }}</span>
      <span class="rev-chip">{{ project.pageCount }} 页</span>
      <span v-if="archived" class="badge red">已归档</span>
    </template>
  </div>
  <div class="top-spacer"></div>
  <div v-if="!share && modes.length >= 2" class="mode-switch" title="管理员可在三种模式间切换，仅影响界面入口">
    <button
      v-for="mode in modes"
      :key="mode"
      type="button"
      :class="{ on: ui.mode === mode }"
      @click="setMode(mode)"
    >
      {{ MODE_LABEL[mode] }}
    </button>
  </div>
  <button v-if="!share && !archived && canCreateShare" class="btn" type="button" title="分享项目" @click="emit('share')">
    <AppIcon name="share" /><span>分享</span>
  </button>
  <button v-if="!share && !archived && canWrite" class="btn primary" type="button" title="导入 HTML" @click="emit('import')">
    <AppIcon name="upload" /><span>导入</span>
  </button>
</template>
