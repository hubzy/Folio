<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import type { Mode, PageState } from '@/api/types'
import ProjectCanvas from '@/components/workspace/ProjectCanvas.vue'
import ProjectSidebar from '@/components/workspace/ProjectSidebar.vue'
import ProjectNavRail from '@/components/projects/ProjectNavRail.vue'
import PageDrawer from '@/components/workspace/PageDrawer.vue'
import AppIcon from '@/components/base/AppIcon.vue'
import ImportPageDialog from '@/components/workspace/ImportPageDialog.vue'
import PageActionsDialog from '@/components/workspace/PageActionsDialog.vue'
import GroupSettingsDialog from '@/components/workspace/GroupSettingsDialog.vue'
import ProjectSettingsDialog from '@/components/projects/ProjectSettingsDialog.vue'
import NewGroupDialog from '@/components/projects/NewGroupDialog.vue'
import ShareCreateDialog from '@/components/share/ShareCreateDialog.vue'

import { groupApi, pageApi } from '@/api/resources'
import { useSessionStore } from '@/stores/session'
import { useUiStore } from '@/stores/ui'
import { useWorkspaceStore } from '@/stores/workspace'

const route = useRoute()
const router = useRouter()
const session = useSessionStore()
const ui = useUiStore()
const workspace = useWorkspaceStore()

const projectId = computed(() => String(route.params.id || ''))
const project = computed(() => workspace.projectById(projectId.value))
const archived = computed(() => project.value?.status === 'archived')

const groups = computed(() => workspace.groupsOfProject(projectId.value))
// 与旧版一致：直接沿用 state 中的页面顺序（sort + updatedAt），不再二次排序
const pages = computed(() => workspace.pages.filter(page => page.projectId === projectId.value))

const stateFilter = ref<PageState | ''>('')
const canvasPages = computed(() =>
  stateFilter.value ? pages.value.filter(page => page.state === stateFilter.value) : pages.value
)

const canWrite = computed(() => Boolean(session.caps?.canWrite) && ui.mode === 'design' && !archived.value)
const canManage = computed(() => Boolean(session.caps?.canManage) && ui.mode === 'design')
const canCreateShare = computed(
  () => Boolean(session.caps?.canCreateShare) && ui.mode === 'design' && !archived.value
)
const canvasRef = ref<{
  focusPage: (pageId: string, options?: { center?: boolean }) => void
  renamePage: (pageId: string, title: string) => Promise<void>
  trashPage: (pageId: string) => Promise<void>
  reload: () => Promise<void> | void
} | null>(null)

// 项目工作台即项目编辑页：卡片/树点击只选中，详情统一在右侧常驻栏展示
const selectedId = ref('')
/** 版本查看：抽屉里点「查看」时让画布卡片显示对应版本，null 为当前版本 */
const canvasViewRev = ref<number | null>(null)
const selectedPage = computed(() => pages.value.find(page => page.id === selectedId.value) || null)
const sidebarWidth = ref(
  Math.min(420, Math.max(200, Number(localStorage.getItem('ah.size.sidebar')) || ui.sidebarWidth || 236))
)
const inspectorWidth = ref(
  Math.min(480, Math.max(280, Number(localStorage.getItem('ah.size.inspector')) || 304))
)

const importOpen = ref(false)
const importGroupId = ref('')
const importHtml = ref('')
const importTitle = ref('')

const pageActionsOpen = ref(false)
const pageActionsId = ref('')

const groupDialogOpen = ref(false)
const groupDialogId = ref('')

const shareOpen = ref(false)
const shareKind = ref<'page' | 'project'>('project')
const shareTargetId = ref('')

const dropDepth = ref(0)
const dropActive = computed(() => dropDepth.value > 0)

let modeInited = false
watch(
  () => session.caps,
  caps => {
    if (!caps || modeInited) return
    modeInited = true
    ui.initMode(caps.modes || [], Boolean(caps.canWrite), caps.defaultMode)
  },
  { immediate: true, deep: true }
)

watch(projectId, () => {
  selectedId.value = ''
  stateFilter.value = ''
  importOpen.value = false
  pageActionsOpen.value = false
  groupDialogOpen.value = false
  shareOpen.value = false
})

// 搜索等入口通过 ?page= 指定默认选中的页面
// 整页刷新时清掉旧页面参数，避免恢复过期选中状态
const pageFromReload = (() => {
  const nav = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined
  return nav?.type === 'reload'
})()
let ignoreInitialPage = pageFromReload
if (pageFromReload && route.query.page) {
  const query = { ...route.query }
  delete query.page
  void router.replace({ query })
}
watch(
  [() => route.query.page, pages],
  () => {
    const id = String(route.query.page || '')
    if (ignoreInitialPage) {
      // 等刷新时残留的 page 参数被清掉后再恢复正常的 ?page= 响应
      if (id) return
      ignoreInitialPage = false
      return
    }
    if (!selectedId.value && id && pages.value.some(page => page.id === id)) selectedId.value = id
  },
  { immediate: true }
)

function openPage(id: string, center = false) {
  selectedId.value = id || ''
  if (id) router.replace({ query: { ...route.query, page: id } })
  // 左侧列表 -> 画布：高亮对应节点并把它带回视口（重复点同一条也重新定位）
  canvasRef.value?.focusPage(id || '', { center })
}

/** 画布内选中变化：点中页面节点同步选中，点空白处取消选中并收起右侧属性栏 */
function onCanvasSelect(pageId: string) {
  if (pageId === selectedId.value) return
  if (pageId) openPage(pageId, false)
  else clearSelection()
}

function onPreviewNavigate(event: MessageEvent) {
  const message = event.data as { source?: string; type?: string; pageId?: string } | null
  if (message?.source !== 'folio-preview' || message.type !== 'navigate-page') return
  const frame = document.querySelector<HTMLIFrameElement>('.drawer-preview iframe')
  if (!frame || event.source !== frame.contentWindow) return
  const targetId = String(message.pageId || '')
  if (!pages.value.some(page => page.id === targetId)) return
  openPage(targetId, true)
}

/** 左侧列表重命名：画布节点与页面标题一起改，随后由画布事件刷新页面树 */
async function onSidebarRename(id: string, title: string) {
  try {
    await canvasRef.value?.renamePage(id, title)
  } catch (err) {
    ui.toast(err instanceof Error ? err.message : '重命名失败', 'err')
    await workspace.refresh()
  }
}

/** 左侧列表删除：画布节点删除会级联把页面移入回收站 */
async function onSidebarDelete(id: string) {
  try {
    await canvasRef.value?.trashPage(id)
    if (selectedId.value === id) clearSelection()
    ui.toast('页面已移入回收站')
  } catch (err) {
    ui.toast(err instanceof Error ? err.message : '删除失败', 'err')
    await workspace.refresh()
  }
}

/** 左侧树拖拽排序 / 跨分组：批量提交后一次性应用返回的 state */
async function onPagesReordered(patches: Array<{ id: string; groupId: string; sort: number }>) {
  if (!patches.length) return
  try {
    const res = await pageApi.reorder(projectId.value, patches)
    session.applyState(res.state)
  } catch (err) {
    ui.toast(err instanceof Error ? err.message : '调整顺序失败', 'err')
    await workspace.refresh()
  }
}

/** 分组拖拽排序 */
async function onGroupsReordered(patches: Array<{ id: string; sort: number }>) {
  if (!patches.length) return
  try {
    const res = await groupApi.reorder(projectId.value, patches)
    session.applyState(res.state)
  } catch (err) {
    ui.toast(err instanceof Error ? err.message : '调整分组顺序失败', 'err')
    await workspace.refresh()
  }
}

/** 双击画布页面节点：进入页面编辑器 */

async function onCanvasPageCreated(id: string) {
  // 右键创建的页面节点：刷新状态让左侧页面树同步，并选中新页面
  try {
    await workspace.refresh()
    selectedId.value = id
  } catch {
    // 刷新失败不阻断画布交互
  }
}

/** 画布内双击改标题：节点与页面已更新，这里只刷新左侧页面树 */
async function onCanvasPageRenamed(_id: string, _title: string) {
  try {
    await workspace.refresh()
  } catch {
    // 刷新失败不阻断画布交互
  }
}

/** 删除画布页面节点会连带把页面移入回收站，刷新左侧页面树 */
async function onCanvasPagesChanged() {
  try {
    await workspace.refresh()
  } catch {
    // 刷新失败不阻断画布交互
  }
}

function clearSelection() {
  selectedId.value = ''
  canvasViewRev.value = null
  const query = { ...route.query }
  delete query.page
  router.replace({ query })
}

function onPageDeleted() {
  clearSelection()
  pageActionsOpen.value = false
}

function openImport(options: { groupId?: string; html?: string; title?: string } = {}) {
  if (!canWrite.value) {
    ui.toast('当前角色不能导入页面', 'err')
    return
  }
  importGroupId.value = options.groupId || ''
  importHtml.value = options.html || ''
  importTitle.value = options.title || ''
  importOpen.value = true
}

function onImported(id: string) {
  importOpen.value = false
  openPage(id)
}

function openPageShare(id: string) {
  shareKind.value = 'page'
  shareTargetId.value = id
  shareOpen.value = true
}

function previewPage(id: string) {
  const page = canvasPages.value.find(item => item.id === id)
  if (!page) return
  const url = `/view/${id}?rev=${page.currentRev}`
  const win = window.open(url, '_blank')
  if (!win) location.href = url
}

function openGroupMenu(id: string) {
  if (!canManage.value) return
  groupDialogId.value = id
  groupDialogOpen.value = true
}

function openPageMenu(id: string) {
  pageActionsId.value = id
  pageActionsOpen.value = true
}

let resizing = false
function startSidebarResize(event: PointerEvent) {
  if (event.button !== 0) return
  resizing = true
  const startX = event.clientX
  const startWidth = sidebarWidth.value
  document.body.classList.add('resizing', 'resizing-side')
  const move = (ev: PointerEvent) => {
    if (!resizing) return
    sidebarWidth.value = Math.round(Math.min(420, Math.max(200, startWidth + (ev.clientX - startX))))
  }
  const up = () => {
    if (!resizing) return
    resizing = false
    document.body.classList.remove('resizing', 'resizing-side')
    localStorage.setItem('ah.size.sidebar', String(sidebarWidth.value))
    ui.setSidebarWidth(sidebarWidth.value)
    window.removeEventListener('pointermove', move)
    window.removeEventListener('pointerup', up)
  }
  window.addEventListener('pointermove', move)
  window.addEventListener('pointerup', up)
}

function startInspectorResize(event: PointerEvent) {
  if (event.button !== 0) return
  const startX = event.clientX
  const startWidth = inspectorWidth.value
  document.body.classList.add('resizing', 'resizing-insp')
  const move = (ev: PointerEvent) => {
    inspectorWidth.value = Math.round(Math.min(480, Math.max(280, startWidth + (startX - ev.clientX))))
  }
  const up = () => {
    document.body.classList.remove('resizing', 'resizing-insp')
    localStorage.setItem('ah.size.inspector', String(inspectorWidth.value))
    window.removeEventListener('pointermove', move)
    window.removeEventListener('pointerup', up)
  }
  window.addEventListener('pointermove', move)
  window.addEventListener('pointerup', up)
}

function onDragEnter(event: DragEvent) {
  if (!canWrite.value) return
  if (![...(event.dataTransfer?.types || [])].includes('Files')) return
  event.preventDefault()
  dropDepth.value += 1
}

function onDragOver(event: DragEvent) {
  if (!canWrite.value) return
  event.preventDefault()
}

function onDragLeave() {
  if (!canWrite.value) return
  dropDepth.value = Math.max(0, dropDepth.value - 1)
}

async function onDrop(event: DragEvent) {
  if (!canWrite.value) return
  event.preventDefault()
  dropDepth.value = 0
  const file = [...(event.dataTransfer?.files || [])].find(item => /\.html?$/i.test(item.name))
  if (!file) {
    ui.toast('只支持 .html / .htm 文件', 'err')
    return
  }
  const text = await file.text()
  openImport({ html: text, title: file.name.replace(/\.html?$/i, '') })
}

onMounted(() => {
  document.body.classList.add('project-mode')
  window.addEventListener('message', onPreviewNavigate)
})

onBeforeUnmount(() => {
  window.removeEventListener('message', onPreviewNavigate)
  document.body.classList.remove('project-mode', 'dock-open', 'canvas-dragging', 'resizing', 'resizing-side', 'resizing-insp')
})
</script>

<template>
  <div v-if="!project" class="app">
    <div class="main">
      <main id="content" class="content">
        <div class="empty-box">
          <h3>项目不存在</h3>
          <p>请从所有项目中重新打开。</p>
          <router-link class="btn" to="/all">返回所有项目</router-link>
        </div>
      </main>
    </div>
  </div>

  <div v-else class="app" :style="{ '--sidebar-w': `${sidebarWidth}px`, '--insp-w': `${inspectorWidth}px` }">
    <ProjectNavRail :project-id="project.id" active="canvas" />

    <aside class="sidebar">
      <ProjectSidebar
        :project="project"
        :groups="groups"
        :pages="pages"
        :active-id="selectedId"
        :state="stateFilter"
        :can-manage="canManage"
        :can-write="canWrite"
        :archived="archived"
        @open-page="(id) => openPage(id, true)"
        @import-group="(id) => openImport({ groupId: id })"
        @group-menu="openGroupMenu"
        @page-menu="openPageMenu"
        @page-rename="onSidebarRename"
        @page-delete="onSidebarDelete"
        @pages-reordered="onPagesReordered"
        @groups-reordered="onGroupsReordered"
        @update:state="(value) => (stateFilter = value as PageState | '')"
      />
    </aside>

    <div class="main">
      <main
        id="content"
        class="content"
        :class="{ 'drop-active': dropActive }"
        @dragenter="onDragEnter"
        @dragover="onDragOver"
        @dragleave="onDragLeave"
        @drop="onDrop"
      >
        <div class="project-workspace">
          <div
            v-if="archived"
            class="panel-block"
            style="background: #fffaf0; border-color: #f5e6c9; font-size: 12px; color: #7a5a1d; margin: 10px 12px 0"
          >
            该项目已归档，仅可只读浏览。归档代替删除，页面与版本均完整保留。
          </div>
          <ProjectCanvas
            :key="project.id"
            ref="canvasRef"
            :project-id="project.id"
            :groups="groups"
            :pages="canvasPages"
            :selected-id="selectedId"
            :view-rev="canvasViewRev"
            :filtered="Boolean(stateFilter)"
            :can-write="canWrite"
            :can-create-share="canCreateShare"
            @open="openPage"
            @select="onCanvasSelect"
            @preview="previewPage"
            @share="openPageShare"
            @notify="(msg: string, type?: 'ok' | 'err' | 'info') => ui.toast(msg, type)"
            @page-created="onCanvasPageCreated"
            @page-renamed="onCanvasPageRenamed"
            @pages-changed="onCanvasPagesChanged"
          />
        </div>
      </main>
    </div>

    <aside v-if="selectedId" class="project-inspector">
      <PageDrawer
        v-if="selectedId"
        :page-id="selectedId"
        :archived="archived"
        :width="inspectorWidth"
        @close="clearSelection"
        @deleted="onPageDeleted"
        @share="openPageShare"
        @view-rev="(rev) => (canvasViewRev = rev)"
        @update:width="(width) => (inspectorWidth = width)"
      />
    </aside>

    <div class="side-resizer" @pointerdown.prevent="startSidebarResize"></div>
    <div v-if="selectedId" class="insp-resizer" @pointerdown.prevent="startInspectorResize"></div>

    <ImportPageDialog
      :open="importOpen"
      :project-id="projectId"
      :group-id="importGroupId"
      :html="importHtml"
      :title="importTitle"
      @close="importOpen = false"
      @created="onImported"
    />

    <PageActionsDialog
      :open="pageActionsOpen"
      :page-id="pageActionsId"
      @close="pageActionsOpen = false"
      @deleted="onPageDeleted"
      @share="openPageShare"
    />

    <GroupSettingsDialog
      :open="groupDialogOpen"
      :group-id="groupDialogId"
      @close="groupDialogOpen = false"
    />

    <ShareCreateDialog
      :open="shareOpen"
      :kind="shareKind"
      :target-id="shareTargetId"
      :project-id="projectId"
      @close="shareOpen = false"
    />

    <ProjectSettingsDialog />
    <NewGroupDialog />
  </div>
</template>
