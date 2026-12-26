<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import type { Group, PageItem, Project } from '@/api/types'
import { stateLabel } from '@/components/admin/format'
import AppIcon from '@/components/base/AppIcon.vue'
import { useUiStore } from '@/stores/ui'

const props = defineProps<{
  project: Project
  groups: Group[]
  pages: PageItem[]
  activeId: string
  state: string
  canManage: boolean
  canWrite: boolean
  archived: boolean
  share?: boolean
}>()

const emit = defineEmits<{
  (e: 'open-page', id: string): void
  (e: 'import-group', id: string): void
  (e: 'group-menu', id: string): void
  (e: 'page-menu', id: string): void
  (e: 'update:state', value: string): void
  (e: 'page-rename', id: string, title: string): void
  (e: 'page-delete', id: string): void
  (e: 'pages-reordered', patches: Array<{ id: string; groupId: string; sort: number }>): void
  (e: 'groups-reordered', patches: Array<{ id: string; sort: number }>): void
}>()

const ui = useUiStore()
const search = ref('')

// ---------------------------------------------------------------- 分组折叠
const COLLAPSE_PREFIX = 'ah.tree.collapsed.'
const collapsed = ref<Set<string>>(new Set())

function collapseKey() {
  return COLLAPSE_PREFIX + props.project.id
}

function loadCollapsed() {
  try {
    const raw = localStorage.getItem(collapseKey())
    const ids = raw ? JSON.parse(raw) : []
    collapsed.value = new Set(Array.isArray(ids) ? ids.filter((id: unknown) => typeof id === 'string') : [])
  } catch {
    collapsed.value = new Set()
  }
}

function saveCollapsed() {
  try {
    localStorage.setItem(collapseKey(), JSON.stringify([...collapsed.value]))
  } catch {
    /* 存储不可用时仅当前会话有效 */
  }
}

function isCollapsed(id: string) {
  return collapsed.value.has(id)
}

function toggleGroup(id: string) {
  const next = new Set(collapsed.value)
  if (next.has(id)) next.delete(id)
  else next.add(id)
  collapsed.value = next
  saveCollapsed()
}

watch(
  () => props.project.id,
  () => {
    search.value = ''
    loadCollapsed()
  }
)

const query = computed(() => search.value.trim().toLowerCase())
const filtering = computed(() => Boolean(query.value || props.state))

const statePages = computed(() => props.pages.filter(page => !props.state || page.state === props.state))

// 只读分享：与旧版一致，仅展示包含分享页面的分组
const visibleGroups = computed(() =>
  props.share ? props.groups.filter(group => props.pages.some(page => page.groupId === group.id)) : props.groups
)

const tree = computed(() =>
  visibleGroups.value
    .map(group => ({
      group,
      items: statePages.value.filter(
        page =>
          page.groupId === group.id &&
          (!query.value || page.title.toLowerCase().includes(query.value) || group.name.toLowerCase().includes(query.value))
      )
    }))
    .filter(node => !(filtering.value && !node.items.length))
)

// ---------------------------------------------------------------- 重命名（行内）
const editingPageId = ref('')
const editingTitle = ref('')
let renameInput: HTMLInputElement | null = null
/** 提交后的本地标题覆盖：服务端刷新回来之前先显示新标题，避免闪回旧名字 */
const titleOverrides = ref<Record<string, string>>({})

function setRenameInput(el: unknown) {
  renameInput = (el as HTMLInputElement) || null
}

function displayTitle(page: PageItem) {
  return titleOverrides.value[page.id] ?? page.title
}

function startRename(page: PageItem) {
  if (!props.canWrite || props.archived) return
  closeMenu()
  editingPageId.value = page.id
  editingTitle.value = page.title
  void nextTick(() => {
    renameInput?.focus()
    renameInput?.select()
  })
}

function cancelRename() {
  editingPageId.value = ''
  editingTitle.value = ''
}

function commitRename() {
  const id = editingPageId.value
  if (!id) return
  const page = props.pages.find(item => item.id === id)
  const next = editingTitle.value.trim().slice(0, 120)
  editingPageId.value = ''
  editingTitle.value = ''
  if (!page || !next || next === page.title) return
  titleOverrides.value = { ...titleOverrides.value, [id]: next }
  emit('page-rename', id, next)
}

// 服务端标题回来后清掉本地覆盖
watch(
  () => props.pages,
  list => {
    const overrides = { ...titleOverrides.value }
    let dirty = false
    for (const [id, title] of Object.entries(overrides)) {
      const page = list.find(item => item.id === id)
      if (!page || page.title === title) {
        delete overrides[id]
        dirty = true
      }
    }
    if (dirty) titleOverrides.value = overrides
  },
  { deep: true }
)

// ---------------------------------------------------------------- 右键菜单
type MenuState =
  | { kind: 'page'; id: string; x: number; y: number }
  | { kind: 'group'; id: string; x: number; y: number }

const menu = ref<MenuState | null>(null)

function clampMenu(x: number, y: number, width = 196, height = 280) {
  const left = Math.max(8, Math.min(x, window.innerWidth - width - 8))
  const top = Math.max(8, Math.min(y, window.innerHeight - height - 8))
  return { x: left, y: top }
}

function openPageMenu(id: string, event: MouseEvent) {
  event.preventDefault()
  event.stopPropagation()
  const { x, y } = clampMenu(event.clientX, event.clientY)
  menu.value = { kind: 'page', id, x, y }
}

function openGroupMenu(id: string, event: MouseEvent) {
  event.preventDefault()
  event.stopPropagation()
  const { x, y } = clampMenu(event.clientX, event.clientY, 186, 200)
  menu.value = { kind: 'group', id, x, y }
}

function closeMenu() {
  menu.value = null
}

const menuPage = computed(() =>
  menu.value?.kind === 'page' ? props.pages.find(page => page.id === menu.value?.id) || null : null
)

const menuGroup = computed(() =>
  menu.value?.kind === 'group' ? props.groups.find(group => group.id === menu.value?.id) || null : null
)

const moveTargets = computed(() =>
  menuPage.value ? visibleGroups.value.filter(group => group.id !== menuPage.value?.groupId) : []
)

function onDocPointerDown(event: PointerEvent) {
  // 行内重命名：点到输入框以外的地方直接提交（画布空白处 mousedown 会 preventDefault，blur 不可靠）
  if (editingPageId.value) {
    const target = event.target as HTMLElement | null
    if (!target?.closest('.tree-rename')) commitRename()
  }
  if (!menu.value) return
  const el = event.target as HTMLElement | null
  // 菜单内部的点击交给按钮处理
  if (el?.closest('.tree-ctx')) return
  // 右键落在另一个页面/分组上时交给 contextmenu 换菜单，其余点击一律关闭
  if (event.button === 2 && (el?.closest('.tree-page') || el?.closest('.tree-group-head'))) return
  closeMenu()
}

function onDocKeyDown(event: KeyboardEvent) {
  if (event.key === 'Escape') closeMenu()
}

onMounted(() => {
  loadCollapsed()
  document.addEventListener('pointerdown', onDocPointerDown, true)
  document.addEventListener('keydown', onDocKeyDown)
  window.addEventListener('scroll', closeMenu, true)
  window.addEventListener('resize', closeMenu)
})

onBeforeUnmount(() => {
  document.removeEventListener('pointerdown', onDocPointerDown, true)
  document.removeEventListener('keydown', onDocKeyDown)
  window.removeEventListener('scroll', closeMenu, true)
  window.removeEventListener('resize', closeMenu)
})

function menuFocus() {
  if (!menuPage.value) return
  const id = menuPage.value.id
  closeMenu()
  emit('open-page', id)
}

function menuPreview() {
  if (!menuPage.value) return
  const page = menuPage.value
  closeMenu()
  const url = `/view/${page.id}?rev=${page.currentRev}`
  const win = window.open(url, '_blank')
  if (!win) location.href = url
}

function menuRename() {
  if (!menuPage.value) return
  startRename(menuPage.value)
}

function menuMove(groupId: string) {
  if (!menuPage.value) return
  const page = menuPage.value
  closeMenu()
  if (page.groupId === groupId) return
  const sort = props.pages.filter(item => item.groupId === groupId && item.id !== page.id).length
  emit('pages-reordered', [{ id: page.id, groupId, sort }])
}

async function menuDelete() {
  if (!menuPage.value || !props.canWrite) return
  const page = menuPage.value
  closeMenu()
  const ok = await ui.confirm({
    title: '移入回收站',
    message: `「${page.title}」会进入回收站，30 天内可恢复。`,
    okText: '移入回收站',
    danger: true
  })
  if (!ok) return
  emit('page-delete', page.id)
}

function menuGroupSettings() {
  if (!menuGroup.value) return
  const id = menuGroup.value.id
  closeMenu()
  emit('group-menu', id)
}

function menuGroupImport() {
  if (!menuGroup.value) return
  const id = menuGroup.value.id
  closeMenu()
  emit('import-group', id)
}

function menuToggleCollapse() {
  if (!menuGroup.value) return
  const id = menuGroup.value.id
  closeMenu()
  toggleGroup(id)
}

// ---------------------------------------------------------------- 拖拽排序 / 分组
const dragPageId = ref('')
const dragGroupId = ref('')

type DropHint =
  | { kind: 'page-row'; groupId: string; rowId: string; after: boolean }
  | { kind: 'page-group'; groupId: string }
  | { kind: 'group-order'; groupId: string; after: boolean }

const dropHint = ref<DropHint | null>(null)

const canReorderPages = computed(() => props.canWrite && !props.archived && !props.share && !filtering.value)
const canReorderGroups = computed(() => props.canManage && !props.archived && !props.share && !filtering.value)

function resetDrag() {
  dragPageId.value = ''
  dragGroupId.value = ''
  dropHint.value = null
}

function onPageDragStart(event: DragEvent, page: PageItem) {
  if (!canReorderPages.value) {
    event.preventDefault()
    return
  }
  closeMenu()
  dragPageId.value = page.id
  dragGroupId.value = ''
  if (event.dataTransfer) {
    event.dataTransfer.effectAllowed = 'move'
    event.dataTransfer.setData('text/plain', `page:${page.id}`)
  }
}

function onGroupDragStart(event: DragEvent, groupId: string) {
  if (!canReorderGroups.value) {
    event.preventDefault()
    return
  }
  closeMenu()
  dragGroupId.value = groupId
  dragPageId.value = ''
  if (event.dataTransfer) {
    event.dataTransfer.effectAllowed = 'move'
    event.dataTransfer.setData('text/plain', `group:${groupId}`)
  }
}

function rowAfter(event: DragEvent) {
  const rect = (event.currentTarget as HTMLElement).getBoundingClientRect()
  return event.clientY > rect.top + rect.height / 2
}

function onPageDragOver(event: DragEvent, page: PageItem) {
  if (!dragPageId.value) return
  event.preventDefault()
  if (event.dataTransfer) event.dataTransfer.dropEffect = 'move'
  dropHint.value = { kind: 'page-row', groupId: page.groupId, rowId: page.id, after: rowAfter(event) }
}

function onPageDrop(event: DragEvent, page: PageItem) {
  if (!dragPageId.value) return
  event.preventDefault()
  const after = rowAfter(event)
  const list = props.pages.filter(item => item.groupId === page.groupId && item.id !== dragPageId.value)
  const index = list.findIndex(item => item.id === page.id)
  const insertAt = (index < 0 ? list.length : index) + (after ? 1 : 0)
  reorderPages(dragPageId.value, page.groupId, insertAt)
  resetDrag()
}

function onGroupHeadDragOver(event: DragEvent, groupId: string) {
  if (!dragPageId.value && !dragGroupId.value) return
  event.preventDefault()
  if (dragGroupId.value) {
    dropHint.value = { kind: 'group-order', groupId, after: rowAfter(event) }
  } else {
    dropHint.value = { kind: 'page-group', groupId }
  }
}

function onGroupHeadDrop(event: DragEvent, groupId: string) {
  if (!dragPageId.value && !dragGroupId.value) return
  event.preventDefault()
  if (dragGroupId.value) {
    reorderGroups(dragGroupId.value, groupId, rowAfter(event))
  } else if (dragPageId.value) {
    movePageToGroup(dragPageId.value, groupId)
  }
  resetDrag()
}

function onGroupBodyDragOver(event: DragEvent, groupId: string) {
  if (!dragPageId.value && !dragGroupId.value) return
  event.preventDefault()
  if (dragGroupId.value) {
    const rect = (event.currentTarget as HTMLElement).getBoundingClientRect()
    dropHint.value = { kind: 'group-order', groupId, after: event.clientY > rect.top + rect.height / 2 }
  } else {
    dropHint.value = { kind: 'page-group', groupId }
  }
}

function onGroupBodyDrop(event: DragEvent, groupId: string) {
  if (!dragPageId.value && !dragGroupId.value) return
  event.preventDefault()
  if (dragGroupId.value) {
    const rect = (event.currentTarget as HTMLElement).getBoundingClientRect()
    reorderGroups(dragGroupId.value, groupId, event.clientY > rect.top + rect.height / 2)
  } else if (dragPageId.value) {
    movePageToGroup(dragPageId.value, groupId)
  }
  resetDrag()
}

/** 把页面插入目标分组指定位置；跨分组时同时重排原分组 */
function reorderPages(pageId: string, targetGroupId: string, insertAt: number) {
  const page = props.pages.find(item => item.id === pageId)
  if (!page) return
  const target = props.pages.filter(item => item.groupId === targetGroupId && item.id !== pageId)
  const index = Math.max(0, Math.min(insertAt, target.length))
  target.splice(index, 0, page)
  const patches = target.map((item, i) => ({ id: item.id, groupId: targetGroupId, sort: i }))
  if (page.groupId !== targetGroupId) {
    props.pages
      .filter(item => item.groupId === page.groupId && item.id !== pageId)
      .forEach((item, i) => patches.push({ id: item.id, groupId: page.groupId, sort: i }))
  }
  emit('pages-reordered', patches)
}

function movePageToGroup(pageId: string, groupId: string) {
  const page = props.pages.find(item => item.id === pageId)
  if (!page) return
  if (page.groupId === groupId) return
  reorderPages(pageId, groupId, Number.MAX_SAFE_INTEGER)
}

function reorderGroups(groupId: string, targetGroupId: string, after: boolean) {
  if (groupId === targetGroupId) return
  const ids = visibleGroups.value.map(group => group.id).filter(id => id !== groupId)
  const targetIndex = ids.indexOf(targetGroupId)
  if (targetIndex < 0) return
  ids.splice(targetIndex + (after ? 1 : 0), 0, groupId)
  emit(
    'groups-reordered',
    ids.map((id, index) => ({ id, sort: index }))
  )
}

function groupHintClass(groupId: string) {
  const hint = dropHint.value
  if (!hint || hint.kind !== 'group-order' || hint.groupId !== groupId) return {}
  return { 'drop-before': !hint.after, 'drop-after': hint.after }
}
</script>

<template>
  <div class="brand project-brand">
    <div class="bt">
      <b>{{ project.name }}</b>
      <span>{{ archived ? '已归档 · 只读' : `${project.pageCount} 个页面 · ${project.groupCount} 个分组` }}</span>
    </div>
    <span v-if="share" class="share-tag">只读</span>
    <button v-else-if="canManage" class="icon-btn" type="button" title="项目设置" @click="ui.openProjectSettings(project.id)">
      <AppIcon name="more" />
    </button>
  </div>

  <div class="tree-filter">
    <div class="side-search">
      <AppIcon name="search" />
      <input v-model="search" placeholder="搜索页面 / 分组" />
    </div>
  </div>

  <div class="side-sec" style="flex: 1; overflow: auto">
    <div class="side-sec-head"><span>页面与分组</span></div>
    <div class="project-tree">
      <div
        v-for="node in tree"
        :key="node.group.id"
        class="tree-group"
        :class="groupHintClass(node.group.id)"
        @dragover="onGroupBodyDragOver($event, node.group.id)"
        @drop="onGroupBodyDrop($event, node.group.id)"
      >
        <div
          class="tree-group-head"
          :class="{ collapsed: isCollapsed(node.group.id), 'drop-into': dropHint?.kind === 'page-group' && dropHint.groupId === node.group.id }"
          :draggable="canReorderGroups"
          @click="toggleGroup(node.group.id)"
          @contextmenu="openGroupMenu(node.group.id, $event)"
          @dragstart="onGroupDragStart($event, node.group.id)"
          @dragover.stop="onGroupHeadDragOver($event, node.group.id)"
          @drop.stop="onGroupHeadDrop($event, node.group.id)"
          @dragend="resetDrag"
        >
          <span class="chev"><AppIcon name="chevron" /></span>
          <span class="nm">{{ node.group.name }}</span>
          <span class="cnt">{{ node.items.length }}</span>
          <button
            v-if="canWrite && !archived"
            class="tree-add"
            type="button"
            title="向该分组导入"
            @click.stop="emit('import-group', node.group.id)"
          >
            +
          </button>
          <button
            v-if="canManage && !archived"
            class="tree-add"
            type="button"
            title="分组设置"
            @click.stop="emit('group-menu', node.group.id)"
          >
            ⋯
          </button>
        </div>
        <template v-if="!isCollapsed(node.group.id)">
          <div
            v-for="page in node.items"
            :key="page.id"
            class="tree-row"
            :class="{
              dragging: dragPageId === page.id,
              'drop-before': dropHint?.kind === 'page-row' && dropHint.rowId === page.id && !dropHint.after,
              'drop-after': dropHint?.kind === 'page-row' && dropHint.rowId === page.id && dropHint.after
            }"
            :draggable="canReorderPages"
            @dragstart="onPageDragStart($event, page)"
            @dragover.stop="onPageDragOver($event, page)"
            @drop.stop="onPageDrop($event, page)"
            @dragend="resetDrag"
          >
            <div v-if="editingPageId === page.id" class="tree-rename">
              <input
                :ref="setRenameInput"
                v-model="editingTitle"
                maxlength="120"
                @keydown.enter.prevent="commitRename"
                @keydown.esc.prevent="cancelRename"
                @blur="commitRename"
              />
            </div>
            <button
              v-else
              class="tree-page"
              :class="{ on: activeId === page.id }"
              type="button"
              :title="displayTitle(page)"
              @click="emit('open-page', page.id)"
              @contextmenu="openPageMenu(page.id, $event)"
            >
              <span class="tp-state" :class="page.state" :title="`状态：${stateLabel(page.state)}`">
                {{ stateLabel(page.state).slice(0, 1) }}
              </span>
              <span class="tp-nm">{{ displayTitle(page) }}</span>
              <span class="tp-v">v{{ page.currentRev }}</span>
            </button>
          </div>
        </template>
      </div>
      <div v-if="!groups.length" class="tree-empty">还没有分组</div>
      <div v-else-if="!tree.length" class="tree-empty">没有匹配的页面</div>
    </div>
  </div>

  <Teleport to="body">
    <div v-if="menu" class="tree-ctx" :style="{ left: `${menu.x}px`, top: `${menu.y}px` }" @contextmenu.prevent>
      <template v-if="menu.kind === 'page' && menuPage">
        <div class="ctx-title">{{ menuPage.title }}</div>
        <button type="button" @click="menuFocus">
          <AppIcon name="focus" /><span>在画布中定位</span>
        </button>
        <button v-if="canWrite && !archived" type="button" @click="menuRename">
          <AppIcon name="edit" /><span>重命名</span>
        </button>
        <template v-if="canWrite && !archived && moveTargets.length">
          <div class="ctx-title">移动到分组</div>
          <button v-for="group in moveTargets" :key="group.id" type="button" @click="menuMove(group.id)">
            <AppIcon name="layers" /><span class="ctx-ellipsis">{{ group.name }}</span>
          </button>
        </template>
        <button type="button" @click="menuPreview">
          <AppIcon name="external" /><span>新窗口预览</span>
        </button>
        <button v-if="canWrite && !archived" class="danger" type="button" @click="menuDelete">
          <AppIcon name="trash" /><span>移入回收站</span>
        </button>
      </template>

      <template v-else-if="menu.kind === 'group' && menuGroup">
        <div class="ctx-title">{{ menuGroup.name }}</div>
        <button type="button" @click="menuToggleCollapse">
          <AppIcon name="chevron" /><span>{{ isCollapsed(menuGroup.id) ? '展开分组' : '折叠分组' }}</span>
        </button>
        <button v-if="canManage && !archived" type="button" @click="menuGroupSettings">
          <AppIcon name="more" /><span>分组设置</span>
        </button>
        <button v-if="canWrite && !archived" type="button" @click="menuGroupImport">
          <AppIcon name="upload" /><span>向该分组导入</span>
        </button>
      </template>
    </div>
  </Teleport>

  <div class="side-foot">
    <span v-if="share" class="tree-foot-note">只读分享 · 可浏览与切换页面</span>
    <router-link v-else class="tree-foot-link" to="/all">← 返回所有项目</router-link>
  </div>
</template>
