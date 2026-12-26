<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { api, ApiError } from '@/api/client'
import type { Caps, Group, PageItem, PageState, Project, Tag } from '@/api/types'
import ProjectCanvas from '@/components/workspace/ProjectCanvas.vue'
import ProjectSidebar from '@/components/workspace/ProjectSidebar.vue'
import ProjectTopbar from '@/components/workspace/ProjectTopbar.vue'
import PageDrawer from '@/components/workspace/PageDrawer.vue'
import { useSessionStore } from '@/stores/session'
import { useUiStore } from '@/stores/ui'
import { useWorkspaceStore } from '@/stores/workspace'

defineOptions({ name: 'ShareView' })

interface ShareInfo {
  token: string
  scope: 'page' | 'project' | string
  mode?: string
  expiresAt?: string | null
  targetId: string
}

interface SharePayload {
  share: ShareInfo
  workspace: { name?: string }
  project: Project
  groups: Group[]
  pages: PageItem[]
  tags: Tag[]
  activePageId: string | null
}

const route = useRoute()
const session = useSessionStore()
const ui = useUiStore()
const workspace = useWorkspaceStore()

const token = computed(() => String(route.params.token || ''))
const shareInfo = ref<ShareInfo | null>(null)
const loading = ref(true)
const errorStatus = ref<number | null>(null)
const loadedProjectId = ref('')

// 单页分享的 share.targetId 是页面 ID，项目 ID 只能取接口返回的 project.id
const projectId = computed(() => loadedProjectId.value)
const project = computed(() => (projectId.value ? workspace.projectById(projectId.value) : undefined))
// 与旧版一致：沿用接口返回的页面顺序
const pages = computed(() => workspace.pages.filter(page => page.projectId === projectId.value))
const groups = computed(() => {
  const list = projectId.value ? workspace.groupsOfProject(projectId.value) : []
  // 只读分享隐藏没有分享页面的分组（旧版 projectSidebarHtml 逻辑）
  return list.filter(group => pages.value.some(page => page.groupId === group.id))
})

const stateFilter = ref<PageState | ''>('')
const canvasPages = computed(() =>
  stateFilter.value ? pages.value.filter(page => page.state === stateFilter.value) : pages.value
)

const selectedId = ref('')
const drawerWidth = ref(Math.min(620, Math.max(340, Number(localStorage.getItem('ah.size.dock')) || 420)))

const failText = computed(() =>
  errorStatus.value === 410 ? '该分享链接已被吊销或已超过有效期。' : '分享内容暂时无法读取，请稍后重试。'
)

function readOnlyCaps(): Caps {
  return {
    canWrite: false,
    canInspect: false,
    canManage: false,
    canManageMembers: false,
    canManageShares: false,
    canCreateShare: false,
    canPurge: false,
    canEmptyTrash: false,
    modes: ['preview'],
    defaultMode: 'preview'
  }
}

async function loadShare() {
  loading.value = true
  errorStatus.value = null
  selectedId.value = ''
  shareInfo.value = null
  loadedProjectId.value = ''
  if (!token.value) {
    loading.value = false
    errorStatus.value = 410
    return
  }
  try {
    const data = await api.get<SharePayload>(`/api/share/${encodeURIComponent(token.value)}`)
    shareInfo.value = data.share
    loadedProjectId.value = data.project.id
    session.applyState({
      me: { id: 'share', name: '只读访客', email: '', role: 'preview', status: 'active' },
      caps: readOnlyCaps(),
      workspace: { name: data.workspace?.name || '' },
      projects: [data.project],
      pages: data.pages,
      groups: data.groups,
      tags: data.tags,
      categories: [],
      trashCount: 0
    })
    ui.initMode(['preview'], false, 'preview')

    const deepPageId = String(route.params.pageId || '')
    if (deepPageId && data.pages.some(page => page.id === deepPageId)) {
      selectedId.value = deepPageId
    } else if (data.share.scope === 'page') {
      // 单页分享默认直接展示目标页详情
      const target = String(data.activePageId || data.share.targetId || '')
      if (target && data.pages.some(page => page.id === target)) selectedId.value = target
    }
  } catch (err) {
    errorStatus.value = err instanceof ApiError ? err.status : 0
  } finally {
    loading.value = false
  }
}

function openPage(id: string) {
  selectedId.value = id
}

// 切换页面时同步地址，始终保持 /s/ 前缀（不进入登录态路由）
watch(selectedId, id => {
  if (!token.value) return
  const next = id
    ? `/s/${encodeURIComponent(token.value)}/${encodeURIComponent(id)}`
    : `/s/${encodeURIComponent(token.value)}`
  if (window.location.pathname !== next) {
    window.history.replaceState(window.history.state, '', next)
  }
})

watch(token, () => {
  void loadShare()
})

onMounted(() => {
  document.body.classList.add('share-mode', 'project-mode')
  void loadShare()
})

onBeforeUnmount(() => {
  document.body.classList.remove('share-mode', 'project-mode', 'dock-open', 'canvas-dragging', 'resizing')
})
</script>

<template>
  <div v-if="loading" class="share-fail">
    <div class="loading-center"><span class="spinner"></span>正在载入分享内容…</div>
  </div>

  <div v-else-if="errorStatus !== null" class="share-fail">
    <div class="share-fail-box">
      <h1>链接已失效</h1>
      <p>{{ failText }}<br />如需继续查看，请联系分享人重新生成链接。</p>
    </div>
  </div>

  <div
    v-else-if="project"
    class="app"
    :style="{ '--sidebar-w': `${ui.sidebarWidth}px`, '--dock-w': `${drawerWidth}px` }"
  >
    <aside class="sidebar">
      <ProjectSidebar
        :project="project"
        :groups="groups"
        :pages="pages"
        :active-id="selectedId"
        :state="stateFilter"
        :can-manage="false"
        :can-write="false"
        :archived="false"
        share
        @open-page="openPage"
        @update:state="(value) => (stateFilter = value as PageState | '')"
      />
    </aside>

    <div class="main">
      <header class="topbar">
        <ProjectTopbar
          :project="project"
          :can-write="false"
          :can-create-share="false"
          :archived="false"
          share
          :share-scope="shareInfo?.scope"
        />
      </header>
      <main id="content" class="content">
        <div class="project-workspace">
          <ProjectCanvas
            :key="project.id"
            :groups="groups"
            :pages="canvasPages"
            :selected-id="selectedId"
            :filtered="Boolean(stateFilter)"
            :share-token="token"
            readonly
            @open="openPage"
          />
        </div>
      </main>
    </div>

    <PageDrawer
      v-if="selectedId"
      :page-id="selectedId"
      :archived="false"
      :width="drawerWidth"
      :share-token="token"
      @update:width="(width) => (drawerWidth = width)"
      @close="selectedId = ''"
    />
  </div>

  <div v-else-if="!loading" class="share-fail">
    <div class="share-fail-box">
      <h1>链接已失效</h1>
      <p>{{ failText }}<br />如需继续查看，请联系分享人重新生成链接。</p>
    </div>
  </div>
</template>
