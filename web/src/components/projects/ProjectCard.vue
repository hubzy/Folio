<script setup lang="ts">
import { computed } from 'vue'
import type { Project } from '@/api/types'
import { useSessionStore } from '@/stores/session'
import { useUiStore } from '@/stores/ui'
import { useWorkspaceStore } from '@/stores/workspace'
import ProjectCover from './ProjectCover.vue'
import AppIcon from '@/components/base/AppIcon.vue'

const props = defineProps<{ project: Project; path?: string }>()

const session = useSessionStore()
const ui = useUiStore()
const workspace = useWorkspaceStore()

const cover = computed(() => workspace.pagesOfProject(props.project.id)[0])
// 卡片整块是可点击链接：默认新标签打开项目工作台（支持 ⌘/Ctrl+点击、中键、右键新标签）
const href = computed(() => `/project/${props.project.id}`)
const canManage = computed(() => Boolean(session.caps?.canManage))
const canWrite = computed(() => Boolean(session.caps?.canWrite) && ui.mode === 'design')
const menuVisible = computed(() =>
  props.project.status === 'archived' ? canManage.value : canWrite.value
)
</script>

<template>
  <article class="project-card">
    <a
      class="pc-open"
      :href="href"
      target="_blank"
      rel="noopener noreferrer"
      :title="`在新标签页打开「${project.name}」`"
      :aria-label="`在新标签页打开项目 ${project.name}`"
    ></a>
    <div class="thumb">
      <ProjectCover v-if="cover" :page="cover" />
      <div v-else class="empty">暂无页面</div>
    </div>
    <div class="pc-body">
      <span class="dot" :style="{ background: project.color || '#185fa5' }"></span>
      <div style="min-width: 0">
        <div class="nm">{{ project.name }}</div>
        <div v-if="path" class="pc-path" :title="path">{{ path }}</div>
        <div class="meta">
          {{ project.pageCount }} 个页面 · {{ project.groupCount }} 个分组{{ project.status === 'archived' ? ' · 已归档' : '' }}
        </div>
      </div>
      <span v-if="project.starred" class="star">★</span>
      <button
        v-if="menuVisible"
        class="icon-btn"
        type="button"
        title="项目设置"
        style="margin-left: auto"
        @click.stop="ui.openProjectSettings(project.id)"
      >
        <AppIcon name="more" />
      </button>
    </div>
  </article>
</template>
