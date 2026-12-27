<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useSessionStore } from '@/stores/session'
import { useWorkspaceStore } from '@/stores/workspace'
import { useUiStore } from '@/stores/ui'
import AppIcon from '@/components/base/AppIcon.vue'
import BrandMark from '@/components/base/BrandMark.vue'
import ModalDialog from '@/components/base/ModalDialog.vue'
import ProjectSettingsDialog from '@/components/projects/ProjectSettingsDialog.vue'
import CategoryDialog from '@/components/projects/CategoryDialog.vue'
import NewGroupDialog from '@/components/projects/NewGroupDialog.vue'
import { api } from '@/api/client'

const route = useRoute()
const router = useRouter()
const session = useSessionStore()
const workspace = useWorkspaceStore()
const ui = useUiStore()

const modeInit = ref(false)

const ROLE_DESC: Record<string, string> = {
  owner: '全部权限 · 可清空回收站',
  admin: '成员/分享/归档管理 · 可切换三种模式',
  design: '可新建/编辑页面、追加版本、创建分享',
  dev: '只读预览 · 查看页面结构与样式检查',
  preview: '只读查看'
}
const MODE_LABEL: Record<string, string> = { preview: '预览', design: '设计', dev: '开发' }

const workspaceTitle = computed(() => String(workspace.workspaceName || '').split(' · ')[0])
const workspaceSub = computed(() => String(workspace.workspaceName || '').split(' · ')[1] || '资产库')
const roleDesc = computed(() => ROLE_DESC[session.me?.role || ''] || '')

const canManage = computed(() => Boolean(session.caps?.canManage))
const canWrite = computed(() => Boolean(session.caps?.canWrite) && ui.mode === 'design')

const isAllView = computed(
  () =>
    route.name === 'all' &&
    !route.query.category &&
    route.query.archived !== '1' &&
    route.query.starred !== '1'
)
const isHomeView = computed(() => route.name === 'home')
const isArchivedView = computed(() => route.name === 'all' && route.query.archived === '1')
const activeProjectId = computed(() => {
  if (route.name === 'project') return String(route.params.id || '')
  if (route.name === 'page') {
    const page = workspace.pages.find(item => item.id === String(route.params.id || ''))
    return page?.projectId || ''
  }
  return ''
})

const uncategorized = computed(() => workspace.activeProjects.filter(item => !item.categoryId))

const manageItems = computed(() => {
  const items: { href: string; label: string; icon: string; key: string }[] = []
  if (canManage.value) {
    items.push({ href: '/settings', label: '团队设置', icon: 'settings', key: 'settings' })
    items.push({ href: '/members', label: '成员管理', icon: 'users', key: 'members' })
    items.push({ href: '/shares', label: '分享管理', icon: 'share', key: 'shares' })
  }
  if (canWrite.value) {
    items.push({ href: '/tags', label: '标签管理', icon: 'tag', key: 'tags' })
  }
  return items
})

watch(
  () => session.caps,
  caps => {
    if (!caps || modeInit.value) return
    modeInit.value = true
    ui.initMode(caps.modes || [], Boolean(caps.canWrite), caps.defaultMode)
  },
  { immediate: true, deep: true }
)

watch(
  () => [route.name, route.params.id],
  () => {
    document.body.classList.toggle('project-mode', route.name === 'project-canvas')
  },
  { immediate: true }
)

function go(path: string) {
  router.push(path)
}

function openProject(id: string) {
  router.push(`/project/${id}`)
}

function projectHref(id: string) {
  return router.resolve({ name: 'project', params: { id } }).href
}

function openSearch() {
  router.push({ name: 'search' })
}

async function logout() {
  ui.toggleUserMenu(false)
  await session.logout()
  router.replace({ name: 'login' })
}

// 侧栏宽度拖拽：与旧版一致 200–420px，持久化到 localStorage
let resizing = false
function startResize(event: PointerEvent) {
  resizing = true
  const startX = event.clientX
  const startWidth = ui.sidebarWidth
  document.body.classList.add('resizing', 'resizing-side')
  const move = (e: PointerEvent) => {
    if (!resizing) return
    const next = Math.min(420, Math.max(200, startWidth + (e.clientX - startX)))
    ui.setSidebarWidth(next)
  }
  const up = () => {
    resizing = false
    document.body.classList.remove('resizing', 'resizing-side')
    window.removeEventListener('pointermove', move)
    window.removeEventListener('pointerup', up)
  }
  window.addEventListener('pointermove', move)
  window.addEventListener('pointerup', up)
}

function onGlobalKeydown(event: KeyboardEvent) {
  const target = event.target as HTMLElement | null
  const tag = target?.tagName?.toLowerCase()
  if (tag === 'input' || tag === 'textarea' || tag === 'select' || target?.isContentEditable) return
  if (event.key === '/') {
    event.preventDefault()
    if (route.name !== 'search') {
      void router.push({ name: 'search' }).then(() => {
        setTimeout(() => document.getElementById('pageSearchInput')?.focus(), 0)
      })
    } else {
      document.getElementById('pageSearchInput')?.focus()
    }
  }
}

onMounted(() => window.addEventListener('keydown', onGlobalKeydown))

// ---------------------------------------------------------------- 版本更新检查
interface UpdateInfo {
  tag: string
  version: string
  url: string
  assetUrl: string
  notes: string
  newer: boolean
  current: string
}
const updateInfo = ref<UpdateInfo | null>(null)
const updateDismissed = ref(false)
const updateVisible = computed(() => Boolean(updateInfo.value?.newer) && !updateDismissed.value)

async function checkUpdate() {
  try {
    const res = await api.get<{ ok: true; update: UpdateInfo | null }>('/api/update/check')
    // 服务端未配置 Gitee 仓库时 update 为 null，静默跳过
    if (res.update?.newer) updateInfo.value = res.update
  } catch {
    /* 更新检查失败不打扰用户 */
  }
}

function dismissUpdate() {
  updateDismissed.value = true
}

// 进入应用后延迟查一次，避开首屏资源竞争；之后每次挂载再查（服务端有 6h 缓存）
setTimeout(() => { void checkUpdate() }, 8000)

function downloadUpdate() {
  const info = updateInfo.value
  if (!info) return
  // 有当前平台附件就直接下载，否则打开发布页（外部链接交给系统浏览器）
  window.open(info.assetUrl || info.url, '_blank')
}
onBeforeUnmount(() => window.removeEventListener('keydown', onGlobalKeydown))
</script>

<template>
  <div class="app" :style="{ '--sidebar-w': `${ui.sidebarWidth}px` }">
    <aside class="sidebar">
      <div class="brand">
        <BrandMark />
        <div class="bt"><b>Folio</b><span>{{ workspaceTitle }} · 产品工作台</span></div>
        <span class="role-chip" :class="session.me?.role">{{ session.roleLabel }}</span>
      </div>

      <div class="side-scroll">
        <div class="side-top-row">
          <button class="side-search-btn" type="button" title="搜索（快捷键 /）" @click="openSearch">
            <AppIcon name="search" /><span>搜索</span>
          </button>
        </div>

        <nav class="side-nav">
        <button class="side-item" :class="{ on: isHomeView }" type="button" @click="go('/')">
          <span class="ic"><AppIcon name="home" /></span>首页
        </button>
        <button class="side-item" :class="{ on: isAllView }" type="button" @click="go('/all')">
          <span class="ic"><AppIcon name="grid" /></span>所有项目
          <span class="count">{{ workspace.activeProjects.length }}</span>
        </button>
        <button class="side-item" :class="{ on: route.name === 'trash' }" type="button" @click="go('/trash')">
          <span class="ic"><AppIcon name="trash" /></span>回收站
          <span class="count pill">{{ workspace.trashCount }}</span>
        </button>
      </nav>

      <div class="side-sec">
        <div class="side-sec-head"><span>收藏</span><span class="side-cnt">{{ workspace.starredProjects.length }}</span></div>
        <div v-for="project in workspace.starredProjects" :key="project.id" class="side-row">
          <button class="proj-item" :class="{ on: activeProjectId === project.id }" type="button" @click="openProject(project.id)">
            <span class="dot" :style="{ background: project.color || '#185fa5' }"></span>
            <span class="nm">{{ project.name }}</span>
            <span v-if="project.starred" class="star">★</span>
            <span class="cnt">{{ project.pageCount }}</span>
          </button>
          <button v-if="canWrite" class="cat-more" type="button" title="项目设置" @click.stop="ui.openProjectSettings(project.id)">
            <AppIcon name="more" />
          </button>
        </div>
        <div v-if="!workspace.starredProjects.length" class="side-empty">暂无收藏项目</div>
      </div>

      <div class="side-sec">
        <div class="side-sec-head">
          <span>文件夹</span>
          <button v-if="canManage" type="button" title="新建分类" @click="ui.openCategory()">+</button>
        </div>
        <div v-for="cat in workspace.categories" :key="cat.id" class="side-row" :class="{ on: route.name === 'all' && route.query.category === cat.id }">
          <button class="side-item cat" type="button" @click="go(`/all?category=${cat.id}`)">
            <span class="ic"><AppIcon name="layers" /></span>
            <span class="nm">{{ cat.name }}</span>
            <span class="count">{{ cat.count || 0 }}</span>
          </button>
          <button v-if="canManage" class="cat-more" type="button" title="文件夹设置" @click.stop="ui.openCategory(cat.id)">
            <AppIcon name="more" />
          </button>
        </div>
        <div v-if="!workspace.categories.length" class="side-empty">暂无文件夹</div>
        <div v-if="uncategorized.length" class="side-row" :class="{ on: route.name === 'all' && route.query.category === 'none' }">
          <button class="side-item cat" type="button" @click="go('/all?category=none')">
            <span class="ic"><AppIcon name="layers" /></span>
            <span class="nm">未归类</span>
            <span class="count">{{ uncategorized.length }}</span>
          </button>
        </div>
      </div>

      <div v-if="manageItems.length" class="side-sec">
        <div class="side-sec-head"><span>团队管理</span></div>
        <button
          v-for="item in manageItems"
          :key="item.key"
          class="side-item"
          :class="{ on: route.name === item.key }"
          type="button"
          @click="go(item.href)"
        >
          <span class="ic"><AppIcon :name="item.icon" /></span>{{ item.label }}
        </button>
        </div>
      </div>

      <div class="side-foot">
        <button class="side-item" :class="{ on: isArchivedView }" type="button" @click="go('/all?archived=1')">
          <span class="ic"><AppIcon name="archive" /></span>归档<span class="count">{{ workspace.archivedProjects.length }}</span>
        </button>
        <button class="user-row" type="button" title="账号与角色" @click="ui.toggleUserMenu(true)">
          <span class="avatar">{{ (session.me?.name || '?').slice(0, 1).toUpperCase() }}</span>
          <span class="un"><b>{{ session.me?.name }}</b><span>{{ roleDesc }}</span></span>
          <span class="role-chip" :class="session.me?.role">{{ session.roleLabel }}</span>
        </button>
      </div>
    </aside>

    <div class="main">
      <!-- 版本更新提示条：发现更新的 Gitee Release 时出现在内容区顶部 -->
      <div v-if="updateVisible" class="update-banner">
        <AppIcon name="download" />
        <span class="ub-text">
          发现新版本 <b>v{{ updateInfo!.version }}</b>（当前 v{{ updateInfo!.current }}）
        </span>
        <button class="btn sm primary" type="button" @click="downloadUpdate">下载更新</button>
        <button class="ub-close" type="button" title="忽略此版本" @click="dismissUpdate">×</button>
      </div>
      <main class="content">
        <slot />
      </main>
    </div>

    <div class="side-resizer" @pointerdown.prevent="startResize"></div>

    <ProjectSettingsDialog />
    <CategoryDialog />
    <NewGroupDialog />

    <ModalDialog :open="ui.userMenuOpen" title="账号信息" width="420px" @close="ui.toggleUserMenu(false)">
      <div class="person" style="margin-bottom: 14px">
        <span class="avatar" style="width: 38px; height: 38px; flex: 0 0 38px; font-size: 14px">
          {{ (session.me?.name || '?').slice(0, 1) }}
        </span>
        <div>
          <b style="font-size: 14px">{{ session.me?.name }}</b>
          <div style="font-size: 11.5px; color: #8a94a3">
            {{ session.me?.email }} · {{ session.roleLabel }}
          </div>
        </div>
      </div>
      <div class="kv-line"><span>角色权限</span><span>{{ roleDesc }}</span></div>
      <div class="kv-line"><span>当前模式</span><span>{{ MODE_LABEL[ui.mode] }}</span></div>
      <div class="kv-line"><span>工作区</span><span>{{ workspace.workspaceName }}</span></div>
      <template #footer>
        <button class="btn" type="button" @click="ui.toggleUserMenu(false)">关闭</button>
        <button class="btn danger" type="button" @click="logout"><AppIcon name="logout" /><span>退出登录</span></button>
      </template>
    </ModalDialog>
  </div>
</template>
