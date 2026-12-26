<script setup lang="ts">
import { computed, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useSessionStore } from '@/stores/session'
import { useWorkspaceStore } from '@/stores/workspace'
import ProjectCard from '@/components/projects/ProjectCard.vue'

const route = useRoute()
const router = useRouter()
const session = useSessionStore()
const workspace = useWorkspaceStore()

const folderId = computed(() => String(route.query.category || ''))
const archivedOnly = computed(() => route.query.archived === '1')
const starredOnly = computed(() => route.query.starred === '1')

const folder = computed(() => {
  if (folderId.value === 'none') return { id: 'none', name: '未归类' }
  return folderId.value ? workspace.categoryById(folderId.value) : null
})

const list = computed(() => {
  if (archivedOnly.value) return workspace.archivedProjects
  if (folderId.value === 'none') return workspace.activeProjects.filter(item => !item.categoryId)
  if (folderId.value) return workspace.activeProjects.filter(item => item.categoryId === folderId.value)
  if (starredOnly.value) return workspace.starredProjects
  return workspace.activeProjects
})

const title = computed(() => {
  if (archivedOnly.value) return '已归档项目'
  if (folder.value) return folder.value.name
  if (starredOnly.value) return '收藏项目'
  return '所有项目'
})

const subtitle = computed(() => {
  if (archivedOnly.value) return '归档项目只读保留，可随时恢复'
  if (folderId.value === 'none') return '未归入任何文件夹的项目，可在项目设置中归类'
  if (folder.value) return '文件夹内的项目，点击在新标签页打开工作台'
  if (starredOnly.value) return '侧栏标星的项目'
  return '团队 HTML 资产，按项目分组沉淀'
})

</script>

<template>
  <div class="page">
    <div class="page-head">
      <div>
        <h1>{{ title }}</h1>
        <div class="sub">{{ subtitle }}</div>
      </div>
    </div>

    <div v-if="list.length" class="project-grid">
      <ProjectCard v-for="project in list" :key="project.id" :project="project" />
    </div>
    <div v-else class="empty-box">
      <h3>{{ archivedOnly ? '没有归档项目' : folder ? '该文件夹还没有项目' : starredOnly ? '还没有收藏的项目' : '还没有项目' }}</h3>
      <p>
        {{
          archivedOnly
            ? '在项目工作台的「项目设置」中归档项目。'
            : folderId === 'none'
              ? '在项目工作台的「项目设置」中为项目选择文件夹。'
              : folder
                ? '进入项目后，在「项目设置」中选择该文件夹即可归类。'
                : starredOnly
                  ? '进入项目后，在顶部「项目设置」里收藏，常用项目会出现在这里。'
                  : '新建项目后即可导入 HTML 页面并追加版本。'
        }}
      </p>
    </div>

  </div>
</template>

