<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import type { CanvasItem, Group, PageItem } from '@/api/types'
import { canvasApi, pageApi } from '@/api/resources'
import AppIcon from '@/components/base/AppIcon.vue'
import CanvasPageNode from './canvas/nodes/CanvasPageNode.vue'
import CanvasTextNode from './canvas/nodes/CanvasTextNode.vue'
import CanvasImageNode from './canvas/nodes/CanvasImageNode.vue'
import CanvasToolbar from './canvas/CanvasToolbar.vue'
import CanvasControls from './canvas/CanvasControls.vue'
import CanvasContextMenu from './canvas/CanvasContextMenu.vue'
import { useCanvasViewport } from './canvas/useCanvasViewport'
import { useCanvasSelection } from './canvas/useCanvasSelection'
import { useCanvasItems } from './canvas/useCanvasItems'
import type { AutoFrame } from './canvas/useCanvasItems'
import {
  applyCanvasSnapshot, createCanvasHistory, snapshotCanvas, snapshotEquals
} from './canvas/history'
import {
  CLIP_MIME, CLIP_PREFIX, CLIP_STORE_KEY,
  buildPayload, isEditableTarget, parsePayload
} from './canvas/clipboard'
import type { ClipboardPayload } from './canvas/clipboard'
import { minSizeOf } from './canvas/geometry'
import { imageUrl } from './canvas/item-style'
import { resolveOverlaps, tidyLayout } from './canvas/tidy'
import type { TidyItem } from './canvas/tidy'
import { computeSnap } from './canvas/snap'
import type { SnapBox } from './canvas/snap'

const props = defineProps<{
  /** 项目 id：有值时启用自由布局（读写画布元素）；分享页不传，沿用只读自动布局 */
  projectId?: string
  groups: Group[]
  pages: PageItem[]
  selectedId: string
  /** 版本查看模式：有值时对应页面卡片显示该版本（画布上直接切换，不新开页面） */
  viewRev?: number | null
  filtered: boolean
  shareToken?: string
  readonly?: boolean
  canWrite?: boolean
  canCreateShare?: boolean
}>()

const emit = defineEmits<{
  (e: 'open', id: string): void
  /** 画布内选中状态变化（含点击空白处取消选中），父级据此同步右侧属性栏 */
  (e: 'select', pageId: string): void
  (e: 'preview', id: string): void
  (e: 'share', id: string): void
  (e: 'notify', message: string, type?: 'ok' | 'err' | 'info'): void
  (e: 'page-created', id: string): void
  /** 页面节点标题重命名：页面与画布节点已更新，父级据此刷新页面树 */
  (e: 'page-renamed', id: string, title: string): void
  /** 画布上删除页面节点会连带把页面移入回收站，父级据此刷新页面树 */
  (e: 'pages-changed'): void
}>()

/** 画布提示助手：成功/失败显式映射到 toast 类型，未指定类型默认走 info */
const notifyOk = (message: string) => emit('notify', message, 'ok')
const notifyErr = (message: string) => emit('notify', message, 'err')

// 排布参数（仅用于旧版自动布局与首次物化）
const BASE_SCALE = 800 / 1440
const GAP_X = 64
const GAP_Y = 96
const GROUP_GAP = 64
const MAX_ROW_WIDTH = 1560
const LABEL_GAP = 24

/** 旧版自动布局：无画布元素时的兜底，也是首次物化的输入 */
const autoFrames = computed<AutoFrame[]>(() => {
  const frames: AutoFrame[] = []
  let y = 56
  let maxRight = 0
  props.groups.forEach(group => {
    const groupPages = props.pages.filter(page => page.groupId === group.id)
    if (!groupPages.length) return
    let x = 0
    let rowHeight = 0
    groupPages.forEach(page => {
      const width = Math.round((page.viewportW || 1440) * BASE_SCALE)
      const height = Math.round((page.viewportH || 900) * BASE_SCALE)
      if (x > 0 && x + width > MAX_ROW_WIDTH) {
        x = 0
        y += rowHeight + GAP_Y
        rowHeight = 0
      }
      frames.push({ page, left: x, top: y, width, height })
      x += width + GAP_X
      rowHeight = Math.max(rowHeight, height)
      maxRight = Math.max(maxRight, x)
    })
    y += Math.max(rowHeight, 240) + GROUP_GAP
  })
  return frames
})

function frameFor(page: PageItem): AutoFrame | undefined {
  return autoFrames.value.find(f => f.page.id === page.id)
}

function pageSrc(page: PageItem) {
  if (props.shareToken) return `/s/${encodeURIComponent(props.shareToken)}/${page.id}?embed=1`
  // 版本查看只作用于当前选中的页面节点，其它卡片保持当前版本
  const rev = props.viewRev != null && page.id === props.selectedId ? props.viewRev : page.currentRev
  return `/view/${page.id}?rev=${rev}`
}

// ---------------------------------------------------------------- 画布元素与视图状态
// 元素/连线/可见性/尺寸等由 composable 托管；首次加载与历史重置仍由下方 loadCanvas 编排
const {
  items, loading, materializing, saveTimers, imageErrorIds,
  freeLayout, visibleItems, pageMap, pageOf, pageItem, extent,
  queueSave, saveMovedItems, onImageError
} = useCanvasItems({
  projectId: () => props.projectId,
  canWrite: () => props.canWrite,
  readonly: () => props.readonly,
  pages: () => props.pages,
  filtered: () => props.filtered,
  autoFrames,
  notify: message => emit('notify', message),
  notifyErr,
  reload: () => loadCanvas(true)
})

// 多选集合 / 主选中节点 / 选中来源由 composable 托管
const {
  selectedIds, selectedItemId, selectionOwner,
  isSelected, selectOnly, toggleItemSelection, selectAllItems
} = useCanvasSelection({ items })

// 平移 / 缩放 / 视图持久化 / 滚轮与坐标换算由 composable 托管
const {
  wrap, inner,
  view, zoomPercent, stageStyle, viewportSize,
  zoomIn, zoomOut, zoomActualSize, fit, zoomToSelection,
  measureViewport, screenToWorldRaw,
  onWheelCapture, onWheel,
  applySavedView, saveViewFor, cancelViewSaveTimer
} = useCanvasViewport({
  items,
  selectedIds,
  selectedItemId,
  projectId: () => props.projectId
})

/** 页面隐藏/刷新前立刻落盘，避免 debounce 计时器来不及执行 */
function onViewPageHide() {
  cancelViewSaveTimer()
  window.clearTimeout(historyTimer)
  window.clearTimeout(nudgeTimer)
  saveViewFor(props.projectId || '')
}

// ---------------------------------------------------------------- 撤销 / 重做
const history = createCanvasHistory(80)
let historyBaseline = snapshotCanvas([])
let historyTimer: number | undefined
/** 恢复历史期间暂停自动记录，避免把回放过程再记成一条新操作 */
let historyLock = 0
const HISTORY_DEBOUNCE = 350

function resetHistory() {
  window.clearTimeout(historyTimer)
  historyTimer = undefined
  historyBaseline = snapshotCanvas(items.value)
  history.reset()
}

/** 把防抖窗口内累积的变化合并成一条历史记录 */
function flushHistory() {
  window.clearTimeout(historyTimer)
  historyTimer = undefined
  if (historyLock) return
  const current = snapshotCanvas(items.value)
  if (snapshotEquals(historyBaseline, current)) {
    historyBaseline = current
    return
  }
  history.record(historyBaseline)
  historyBaseline = current
}

watch(items, () => {
  if (historyLock || loading.value) return
  window.clearTimeout(historyTimer)
  historyTimer = window.setTimeout(flushHistory, HISTORY_DEBOUNCE)
}, { deep: true })

function pruneSelection() {
  const alive = new Set(items.value.map(item => item.id))
  const next = new Set([...selectedIds.value].filter(id => alive.has(id)))
  if (next.size !== selectedIds.value.size) {
    selectedIds.value = next
    selectedItemId.value = next.has(selectedItemId.value)
      ? selectedItemId.value
      : (next.values().next().value as string || '')
  }
}

async function restoreHistorySnapshot(target: ReturnType<typeof snapshotCanvas>) {
  if (!props.projectId) return
  historyLock += 1
  window.clearTimeout(historyTimer)
  historyTimer = undefined
  try {
    const result = await applyCanvasSnapshot(props.projectId, items.value, target)
    items.value = result.items
    history.remap(result.idMap)
    pruneSelection()
    await nextTick()
    historyBaseline = snapshotCanvas(items.value)
  } catch (err) {
    notifyErr(`撤销/重做失败：${(err as Error).message}`)
    await loadCanvas(true)
  } finally {
    historyLock = Math.max(0, historyLock - 1)
  }
}

async function undoCanvas() {
  if (historyLock || loading.value || props.readonly) return
  flushHistory()
  const target = history.takeUndo(snapshotCanvas(items.value))
  if (!target) return
  await restoreHistorySnapshot(target)
}

async function redoCanvas() {
  if (historyLock || loading.value || props.readonly) return
  flushHistory()
  const target = history.takeRedo(snapshotCanvas(items.value))
  if (!target) return
  await restoreHistorySnapshot(target)
}

/** 方向键微移选中节点：与拖动一致，结束后批量保存位置 */
let nudgeTimer: number | undefined
function nudgeSelection(dx: number, dy: number) {
  if (!props.canWrite || props.readonly) return
  const ids = selectedIds.value.size
    ? [...selectedIds.value]
    : (selectedItemId.value ? [selectedItemId.value] : [])
  if (!ids.length) return
  const moved: string[] = []
  for (const id of ids) {
    const item = items.value.find(it => it.id === id)
    if (!item) continue
    item.x += dx
    item.y += dy
    moved.push(id)
  }
  if (!moved.length) return
  window.clearTimeout(nudgeTimer)
  nudgeTimer = window.setTimeout(() => { void saveMovedItems(moved) }, 400)
}

async function loadCanvas(preserveView = false) {
  if (!props.projectId || props.readonly) return
  loading.value = true
  try {
    const data = await canvasApi.get(props.projectId)
    items.value = data.items || []
    // 首次进入：把旧版自动布局物化为可拖动元素（幂等，服务端保证不重复）
    if (!items.value.length && autoFrames.value.length && props.canWrite) {
      materializing.value = true
      try {
        const created = await canvasApi.materialize(
          props.projectId,
          autoFrames.value.map((f, i) => ({
            refId: f.page.id, title: f.page.title,
            x: f.left, y: f.top, w: f.width, h: f.height, z: i
          }))
        )
        items.value = created.items || []
      } finally {
        materializing.value = false
      }
    }
    await nextTick()
    // 刷新/重新进入：恢复上次视图；没有记录的项目才自动适应窗口
    if (!preserveView && !applySavedView(props.projectId)) fit()
    // 画布来自服务端时重置历史基准，避免跨数据源撤销
    resetHistory()
    // 元素刚加载完：把父级已选中的页面同步成高亮态（首次进入带 ?page= 时也能对上）
    if (props.selectedId) focusPage(props.selectedId)
  } catch (err) {
    notifyErr(`加载画布失败：${(err as Error).message}`)
  } finally {
    loading.value = false
  }
}

// 项目切换的 watch 放在选择状态声明之后（见下方），避免初始化顺序问题



// ---------------------------------------------------------------- 选择与元素拖动（框选 / 多选）
// 多选集合与主选中节点（selectedItemId）已提前声明，供视图与右键菜单共用

// ---------------------------------------------------------------- 页面标题行内重命名
const editingTitleId = ref('')
const editingTitle = ref('')

function startTitleEdit(item: CanvasItem) {
  if (!props.canWrite || props.readonly || item.type !== 'page') return
  editingTitleId.value = item.id
  editingTitle.value = item.title || ''
}

function cancelTitleEdit() {
  editingTitleId.value = ''
  editingTitle.value = ''
}

/** 同时更新画布节点标题与页面标题，保持左侧页面树和分享信息一致 */
async function commitTitleEdit() {
  const id = editingTitleId.value
  if (!id) return
  const item = items.value.find(it => it.id === id)
  const next = editingTitle.value.trim().slice(0, 120)
  editingTitleId.value = ''
  editingTitle.value = ''
  if (!item || !next || next === item.title) return
  const prev = item.title
  item.title = next
  try {
    await canvasApi.patchItem(item.id, { title: next })
    const page = pageOf(item)
    if (page) {
      await pageApi.patch(page.id, { title: next })
      emit('page-renamed', page.id, next)
    }
  } catch (err) {
    item.title = prev
    notifyErr(`修改标题失败：${(err as Error).message}`)
  }
}

/**
 * 左侧列表重命名：同时更新画布节点标题与页面标题，保持两处一致。
 * 极端情况下节点不在画布上，则退化为只改页面标题。
 */
async function renamePageTitle(pageId: string, title: string) {
  const next = title.trim().slice(0, 120)
  if (!next) return
  const item = pageItem(pageId)
  const page = props.pages.find(p => p.id === pageId)
  if (!item && !page) return
  if (!item) {
    await pageApi.patch(pageId, { title: next })
    emit('page-renamed', pageId, next)
    return
  }
  if (next === item.title) return
  const prev = item.title
  item.title = next
  try {
    await canvasApi.patchItem(item.id, { title: next })
    await pageApi.patch(pageId, { title: next })
    emit('page-renamed', pageId, next)
  } catch (err) {
    item.title = prev
    throw err
  }
}

/** 左侧列表删除：删除画布节点会连带把页面移入回收站（服务端级联） */
async function trashPage(pageId: string) {
  const item = pageItem(pageId)
  if (!item) {
    await pageApi.remove(pageId)
  } else {
    await canvasApi.removeItem(item.id)
    if (selectedItemId.value === item.id) selectOnly('')
    await loadCanvas(true)
  }
  emit('pages-changed')
}

interface GroupDragState {
  startX: number
  startY: number
  primaryId: string
  origins: Map<string, { x: number; y: number }>
  moved: boolean
  /** 拖动开始时各节点的包围盒（世界坐标），供吸附计算参考位置 */
  boxes: Map<string, SnapBox>
}
let itemDrag: GroupDragState | null = null

/** 拖动吸附参考线（世界坐标）：非 null 时画布上画出虚线对齐参考线，松手清除 */
const snapGuides = reactive<{ v: number | null; h: number | null }>({ v: null, h: null })
/** 吸附阈值：屏幕 4px 按当前缩放换算成世界坐标 */
const SNAP_SCREEN_PX = 4
function snapThreshold(): number {
  return SNAP_SCREEN_PX / Math.max(view.z, 0.01)
}

// 项目切换：先保存离开项目的视图，清空元素与选择后再加载新项目
watch(() => props.projectId, (nextId, prevId) => {
  if (prevId) {
    cancelViewSaveTimer()
    saveViewFor(prevId)
  }
  items.value = []
  selectOnly('')
  resetHistory()
  if (nextId) void loadCanvas()
}, { immediate: true })

// ---------------------------------------------------------------- 与左侧页面列表的双向联动
/** 把节点平移进视口：只做最小位移，用户手动摆好的视图不会被重置 */
function ensureItemVisible(item: CanvasItem) {
  const el = wrap.value
  if (!el) return
  const w = el.clientWidth
  const h = el.clientHeight
  const pad = 40
  const z = view.z
  const itemW = item.w * z
  const itemH = item.h * z
  /** 返回该轴上需要的平移量（只够让它露出来） */
  const shift = (start: number, size: number, viewport: number) => {
    if (start + size > viewport - pad) return viewport - pad - (start + size)
    if (start < pad) return pad - start
    return 0
  }
  // 节点比视口还大：左/上对齐，避免两边同时越界来回跳
  view.x += itemW > w - pad * 2 ? pad - (item.x * z + view.x) : shift(item.x * z + view.x, itemW, w)
  view.y += itemH > h - pad * 2 ? pad - (item.y * z + view.y) : shift(item.y * z + view.y, itemH, h)
}

/**
 * 新建节点时不要为了「露出节点」而平移视图：节点本来就落在点击处，视图一跳反而像位置错了。
 * 只吃掉紧接着的那一次联动，后续左侧列表点击照常定位。
 */
let skipRevealOnce = false
/** 刚被主动居中过的页面，跳过紧随其后的最小露出补偿 */
let skipRevealForId: string | null = null

/**
 * 让画布跟随一个页面：高亮对应节点、必要时把它带回视口。
 * 左侧列表点击、路由 ?page= 入口与导入新建页面都会走这里。
 * center=true 时把节点平移到视口正中间（左侧列表点击），保持当前缩放。
 */
function focusPage(pageId: string, options: { center?: boolean } = {}) {
  const item = pageItem(pageId)
  if (!item) {
    // 父级取消选中：只有当前高亮是页面节点时才清空，文字/图片的选中不受影响
    const cur = items.value.find(it => it.id === selectedItemId.value)
    if (!pageId && cur?.type === 'page') {
      selectOnly('')
      selectionOwner.value = 'external'
    }
    return
  }
  // 节点本来就是用户自己点中的（例如画布点击后回调父级），保持 canvas 来源，不抢走删除权限
  if (selectedItemId.value !== item.id) selectionOwner.value = 'external'
  // 画布内点选后的父级回传：节点必然已在视口里，一律不平移视图
  const fromCanvas = selectionOwner.value === 'canvas'
  selectOnly(item.id)
  if (options.center) {
    centerItemInViewport(item)
    // 紧接着由 selectedId 联动触发的 focusPage 不要再补一次「最小露出」，否则会覆盖居中
    skipRevealForId = item.id
  } else if (skipRevealForId === item.id) {
    skipRevealForId = null
  } else if (skipRevealOnce || fromCanvas) {
    skipRevealOnce = false
  } else {
    ensureItemVisible(item)
  }
}

/** 把节点平移到视口正中间，不改缩放 */
function centerItemInViewport(item: CanvasItem) {
  const el = wrap.value
  if (!el) return
  view.x = el.clientWidth / 2 - (item.x + item.w / 2) * view.z
  view.y = el.clientHeight / 2 - (item.y + item.h / 2) * view.z
}

watch(() => props.selectedId, id => focusPage(id || ''), { flush: 'post' })

/**
 * 画布内选中 → 父级同步：点中页面节点时通知父级选中该页；
 * 点空白处取消选中（或选中的是文字/图片节点）时通知父级清空，
 * 右侧属性栏随之隐藏。
 */
watch(selectedItemId, id => {
  if (selectionOwner.value !== 'canvas') return
  const item = items.value.find(it => it.id === id)
  // 画布内点中的节点必然已在视口里：标记一次跳过，父级回传选中时不要再平移视图
  skipRevealOnce = true
  emit('select', item?.type === 'page' ? (item.refId || '') : '')
})

function onItemMouseDown(event: MouseEvent, item: CanvasItem) {
  canvasActive.value = true
  if (contextMenu.show) closeContextMenu()
  if (event.button !== 0) return
  // 编辑态不拦截（让 textarea 正常聚焦/选词）
  if ((event.target as HTMLElement).closest('.canvas-text-editor')) return
  event.stopPropagation()
  if (!props.canWrite || props.readonly) {
    // 只读模式：页面卡片仍可点击打开
    if (item.type === 'page' && item.refId) emit('open', item.refId)
    return
  }
  // Ctrl/⌘/Shift 点击：切换该节点的选中状态，不进入拖动
  if (event.ctrlKey || event.metaKey || event.shiftKey) {
    toggleItemSelection(item.id)
    return
  }
  // 点在已选中的节点上：保留整组选择，一起拖动
  if (!selectedIds.value.has(item.id)) selectOnly(item.id)
  selectedItemId.value = item.id
  selectionOwner.value = 'canvas'
  clearSelection()
  // 阻止浏览器对节点内图片/文字/iframe 启动原生拖放：原生 dragstart 会派发
  // copy 事件以填充 dataTransfer，被全局 onCopy 误判成主动复制并弹出「已复制 N 个节点」。
  // 这里不阻止后续 click（打开节点/工具按钮）与 dblclick（编辑），文字编辑态已在上方 return。
  event.preventDefault()
  const origins = new Map<string, { x: number; y: number }>()
  const boxes = new Map<string, SnapBox>()
  for (const it of items.value) {
    if (selectedIds.value.has(it.id)) {
      origins.set(it.id, { x: it.x, y: it.y })
      boxes.set(it.id, boxOf(it))
    }
  }
  if (!origins.has(item.id)) {
    origins.set(item.id, { x: item.x, y: item.y })
    boxes.set(item.id, boxOf(item))
  }
  itemDrag = {
    startX: event.clientX, startY: event.clientY,
    primaryId: item.id, origins, moved: false, boxes
  }
}

// ---------------------------------------------------------------- 元素缩放（右下角把手）
interface ResizeState {
  id: string
  type: CanvasItem['type']
  startX: number
  startY: number
  originW: number
  originH: number
  /** 起始宽高比，等比缩放时保持 */
  ratio: number
  moved: boolean
  /** 缩放期间其他节点的包围盒快照（世界坐标），供右/下边缘吸附参考 */
  others: SnapBox[]
}
let itemResize: ResizeState | null = null

function startResize(event: MouseEvent, item: CanvasItem) {
  if (event.button !== 0 || !props.canWrite || props.readonly) return
  event.stopPropagation()
  event.preventDefault()
  closeContextMenu()
  selectOnly(item.id)
  selectionOwner.value = 'canvas'
  itemResize = {
    id: item.id,
    type: item.type,
    startX: event.clientX,
    startY: event.clientY,
    originW: item.w,
    originH: item.h,
    ratio: item.w / Math.max(1, item.h),
    moved: false,
    others: items.value
      .filter(it => it.id !== item.id)
      .map(it => ({ x: it.x, y: it.y, w: it.w, h: it.h }))
  }
  document.body.classList.add('canvas-resizing')
}

/** 鼠标位移在 resize 期间换算成宽高：默认两轴自由调整，按住 Shift 才等比缩放 */
function onResizeMove(event: MouseEvent) {
  if (!itemResize) return
  const item = items.value.find(i => i.id === itemResize!.id)
  if (!item) return
  const state = itemResize
  const min = minSizeOf(state.type)
  const dx = (event.clientX - state.startX) / view.z
  const dy = (event.clientY - state.startY) / view.z
  const lock = event.shiftKey
  let w = Math.max(min.w, state.originW + dx)
  let h = Math.max(min.h, state.originH + dy)
  if (lock) {
    // 哪个方向拖得更明显，就以该方向为主，另一方向按比例跟随
    if (Math.abs(dx) * state.originH >= Math.abs(dy) * state.originW) h = w / state.ratio
    else w = h * state.ratio
    if (w < min.w) { w = min.w; h = w / state.ratio }
    if (h < min.h) { h = min.h; w = h * state.ratio }
  }
  // 右边缘 / 下边缘吸附：把手拖近其他节点的右/下边缘或中线时对齐并显示参考线
  const threshold = snapThreshold()
  const rightEdge = item.x + w
  const bottomEdge = item.y + h
  const vTarget = nearestEdge(state.others.map(b => b.x + b.w), rightEdge, threshold)
  const vCenter = nearestEdge(state.others.map(b => b.x + b.w / 2), rightEdge, threshold)
  if (vCenter != null && (vTarget == null || Math.abs(vCenter - rightEdge) < Math.abs(vTarget - rightEdge))) {
    w = Math.max(min.w, Math.round(vCenter - item.x))
    snapGuides.v = vCenter
  } else if (vTarget != null) {
    w = Math.max(min.w, Math.round(vTarget - item.x))
    snapGuides.v = vTarget
  } else {
    snapGuides.v = null
  }
  const hTarget = nearestEdge(state.others.map(b => b.y + b.h), bottomEdge, threshold)
  const hCenter = nearestEdge(state.others.map(b => b.y + b.h / 2), bottomEdge, threshold)
  if (hCenter != null && (hTarget == null || Math.abs(hCenter - bottomEdge) < Math.abs(hTarget - bottomEdge))) {
    h = Math.max(min.h, Math.round(hCenter - item.y))
    snapGuides.h = hCenter
  } else if (hTarget != null) {
    h = Math.max(min.h, Math.round(hTarget - item.y))
    snapGuides.h = hTarget
  } else {
    snapGuides.h = null
  }
  item.w = Math.round(w)
  item.h = Math.round(h)
  state.moved = true
}

/** 在候选参考线中找与当前值距离阈值内最近的一条；无命中返回 null */
function nearestEdge(lines: number[], value: number, threshold: number): number | null {
  let best: number | null = null
  let bestDist = Infinity
  for (const line of lines) {
    const dist = Math.abs(line - value)
    if (dist <= threshold && dist < bestDist) {
      best = line
      bestDist = dist
    }
  }
  return best
}

function finishResize() {
  if (!itemResize) return
  const state = itemResize
  itemResize = null
  snapGuides.v = null
  snapGuides.h = null
  document.body.classList.remove('canvas-resizing')
  if (!state.moved) return
  const item = items.value.find(i => i.id === state.id)
  if (item) queueSave(item, { w: item.w, h: item.h }, 200)
}

function onItemDblClick(item: CanvasItem) {
  if (props.readonly) return
  // 双击页面节点：在新标签页打开实时预览（不再进入页面编辑器）
  if (item.type === 'page' && item.refId) {
    emit('preview', item.refId)
    return
  }
  if (!props.canWrite) return
  if (item.type === 'text') {
    editingTextId.value = item.id
    editingText.value = item.content || ''
  }
}

// ---------------------------------------------------------------- 新增 / 编辑 / 删除元素
const editingTextId = ref<string>('')
const editingText = ref('')
const imageInput = ref<HTMLInputElement | null>(null)

function viewportCenterWorld(): { x: number; y: number } {
  const el = wrap.value
  if (!el) return { x: 80, y: 80 }
  return {
    x: Math.max(0, (el.clientWidth / 2 - view.x) / view.z - 160),
    y: Math.max(0, (el.clientHeight / 2 - view.y) / view.z - 80)
  }
}

async function addText() {
  if (!props.projectId || !props.canWrite) return
  const pos = viewportCenterWorld()
  try {
    const res = await canvasApi.createItem({
      projectId: props.projectId, type: 'text', title: '文字',
      content: '双击编辑文字', x: pos.x, y: pos.y, w: 200, h: 72,
      z: items.value.length, style: { color: '#1d2733', fontSize: 14, fontWeight: 500, textAlign: 'left' }
    })
    items.value.push(res.item)
    selectOnly(res.item.id)
    selectionOwner.value = 'canvas'
    editingTextId.value = res.item.id
    editingText.value = res.item.content
  } catch (err) {
    notifyErr(`添加文字失败：${(err as Error).message}`)
  }
}

function onImagePicked(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file || !props.projectId) return
  const targetId = pendingImageId.value
  pendingImageId.value = ''
  void (async () => {
    try {
      const uploaded = await canvasApi.uploadImage(file)
      const size = await imageFitSize(uploaded.url)
      if (targetId) {
        // 右键已创建占位元素：上传后回填内容
        const item = items.value.find(i => i.id === targetId)
        if (item) {
          const res = await canvasApi.patchItem(targetId, {
            content: uploaded.url, title: file.name, w: size.w, h: size.h,
            expectedUpdatedAt: item.updatedAt
          })
          item.content = res.item.content
          item.title = res.item.title
          item.updatedAt = res.item.updatedAt
          item.w = res.item.w
          item.h = res.item.h
          if (imageErrorIds.value.has(targetId)) {
            const next = new Set(imageErrorIds.value)
            next.delete(targetId)
            imageErrorIds.value = next
          }
        }
      } else {
        const pos = viewportCenterWorld()
        const res = await canvasApi.createItem({
          projectId: props.projectId!, type: 'image', title: file.name,
          content: uploaded.url, x: pos.x, y: pos.y, w: size.w, h: size.h,
          z: items.value.length, style: { objectFit: 'contain', radius: 8 }
        })
        items.value.push(res.item)
        selectOnly(res.item.id)
        selectionOwner.value = 'canvas'
      }
    } catch (err) {
      notifyErr(`添加图片失败：${(err as Error).message}`)
    }
  })()
}

function onTextInput() {
  const item = items.value.find(i => i.id === editingTextId.value)
  if (!item) return
  item.content = editingText.value
  queueSave(item, { content: item.content }, 600)
}

/** 文本节点组件回传输入：先同步草稿再走原有的保存节流 */
function onTextEdit(value: string) {
  editingText.value = value
  onTextInput()
}

function finishTextEdit() {
  const item = items.value.find(i => i.id === editingTextId.value)
  editingTextId.value = ''
  if (item) queueSave(item, { content: item.content }, 0)
}

async function removeSelected() {
  if (!props.canWrite || props.readonly) return
  const ids = selectedIds.value.size
    ? [...selectedIds.value]
    : (selectedItemId.value ? [selectedItemId.value] : [])
  if (!ids.length) return
  let failed = ''
  let trashedPages = 0
  for (const id of ids) {
    try {
      const res = await canvasApi.removeItem(id)
      if (res.pageTrashed) trashedPages += 1
      items.value = items.value.filter(i => i.id !== id)
      if (editingTextId.value === id) editingTextId.value = ''
    } catch (err) {
      failed = (err as Error).message
    }
  }
  selectOnly('')
  if (trashedPages) {
    notifyOk(trashedPages > 1 ? `${trashedPages} 个页面已移入回收站` : '页面已移入回收站')
    emit('pages-changed')
  }
  if (failed) notifyErr(`删除失败：${failed}`)
  else if (ids.length > 1) notifyOk(`已删除 ${ids.length} 个节点`)
}

/** 按原图比例计算节点尺寸（限制上限，避免撑爆画布） */
function imageFitSize(url: string, maxW = 460, maxH = 340): Promise<{ w: number; h: number }> {
  return new Promise(resolve => {
    const img = new Image()
    img.onload = () => {
      const scale = Math.min(1, maxW / (img.naturalWidth || 1), maxH / (img.naturalHeight || 1))
      resolve({
        w: Math.max(80, Math.round(img.naturalWidth * scale)),
        h: Math.max(60, Math.round(img.naturalHeight * scale))
      })
    }
    img.onerror = () => resolve({ w: 360, h: 240 })
    img.src = url
  })
}

async function fitImageToOriginal(item: CanvasItem) {
  if (!props.canWrite || props.readonly || !item.content) return
  const size = await imageFitSize(imageUrl(item.content))
  try {
    const res = await canvasApi.patchItem(item.id, {
      w: size.w, h: size.h, expectedUpdatedAt: item.updatedAt
    })
    item.w = res.item.w
    item.h = res.item.h
    item.updatedAt = res.item.updatedAt
  } catch (err) {
    notifyErr(`调整图片尺寸失败：${(err as Error).message}`)
  }
}

function reuploadImage(item: CanvasItem) {
  selectOnly(item.id)
  selectionOwner.value = 'canvas'
  pendingImageId.value = item.id
  imageInput.value?.click()
}

function onKeyDown(event: KeyboardEvent) {
  // 拖动中按 Esc：整组恢复到起点并结束拖动（吸附参考线一并清除）
  if (itemDrag && event.key === 'Escape') {
    event.preventDefault()
    const drag = itemDrag
    itemDrag = null
    snapGuides.v = null
    snapGuides.h = null
    document.body.classList.remove('canvas-node-dragging')
    for (const [id, origin] of drag.origins) {
      const item = items.value.find(i => i.id === id)
      if (!item) continue
      item.x = origin.x
      item.y = origin.y
    }
    return
  }
  // 文字编辑中：Esc（或 ⌘/Ctrl+Enter）直接结束编辑，不必再去点空白
  if (editingTextId.value && (event.key === 'Escape' || (event.key === 'Enter' && (event.metaKey || event.ctrlKey)))) {
    event.preventDefault()
    finishTextEdit()
    return
  }
  const t = event.target as HTMLElement | null
  const editing = Boolean(t && (t.tagName === 'TEXTAREA' || t.tagName === 'INPUT' || t.isContentEditable))
  // 画布视图 / 编辑快捷键：只在画布获得焦点且不在输入框中时生效
  if (!editing && canvasActive.value) {
    const mod = event.metaKey || event.ctrlKey
    const key = event.key
    if (mod && !event.altKey) {
      if (key.toLowerCase() === 'a' && !event.shiftKey) {
        event.preventDefault()
        selectAllItems()
        return
      }
      if (key === '0') {
        event.preventDefault()
        zoomActualSize()
        return
      }
      if (key === '=' || key === '+') {
        event.preventDefault()
        zoomIn()
        return
      }
      if (key === '-' || key === '_') {
        event.preventDefault()
        zoomOut()
        return
      }
      if (key.toLowerCase() === 'z') {
        event.preventDefault()
        void (event.shiftKey ? redoCanvas() : undoCanvas())
        return
      }
      if (key.toLowerCase() === 'y') {
        event.preventDefault()
        void redoCanvas()
        return
      }
    }
    // Shift+1 适应窗口（部分键盘布局下 shift 后 key 变成 !）
    if (!mod && event.shiftKey && (key === '1' || key === '!')) {
      event.preventDefault()
      fit()
      return
    }
    // Shift+2 缩放到选中
    if (!mod && event.shiftKey && (key === '2' || key === '@')) {
      event.preventDefault()
      zoomToSelection()
      return
    }
    if (!mod && !event.altKey && key.startsWith('Arrow')) {
      const active = selectedIds.value.size || selectedItemId.value
      if (active) {
        const step = event.shiftKey ? 10 : 1
        const deltaX = key === 'ArrowLeft' ? -step : key === 'ArrowRight' ? step : 0
        const deltaY = key === 'ArrowUp' ? -step : key === 'ArrowDown' ? step : 0
        event.preventDefault()
        nudgeSelection(deltaX, deltaY)
        return
      }
    }
  }
  // 空格 + 左键拖动平移；输入框内保持原生的空格输入
  if (event.code === 'Space' && !editing) {
    if (canvasActive.value) {
      spaceDown.value = true
      wrap.value?.classList.add('space-pan')
      event.preventDefault()
    }
    return
  }
  if (event.key === 'Escape' && !editing && selectedIds.value.size) {
    event.preventDefault()
    selectOnly('')
    return
  }
  if (event.key !== 'Delete' && event.key !== 'Backspace') return
  if (editing) return
  if ((selectedIds.value.size || selectedItemId.value) && selectionOwner.value === 'canvas' && props.canWrite && !props.readonly) {
    // 只删「在画布上选中」的元素：左侧列表联动的高亮不响应退格，避免误删节点
    event.preventDefault()
    void removeSelected()
  }
}

// ---------------------------------------------------------------- 右键菜单（工作流式节点创建）
interface ContextMenuState {
  show: boolean
  left: number
  top: number
  worldX: number
  worldY: number
  itemId: string | null
}
const contextMenu = reactive<ContextMenuState>({ show: false, left: 0, top: 0, worldX: 0, worldY: 0, itemId: null })

/** 屏幕坐标 -> 画布世界坐标 */
function screenToWorld(clientX: number, clientY: number): { x: number; y: number } {
  const el = wrap.value
  if (!el) return { x: 0, y: 0 }
  const rect = el.getBoundingClientRect()
  return {
    x: Math.max(0, Math.round((clientX - rect.left - view.x) / view.z)),
    y: Math.max(0, Math.round((clientY - rect.top - view.y) / view.z))
  }
}

function onCanvasContextMenu(event: MouseEvent) {
  event.preventDefault()
  if (!props.canWrite || props.readonly || !props.projectId) return
  const el = wrap.value
  if (!el) return
  const rect = el.getBoundingClientRect()
  const target = event.target as HTMLElement
  const itemEl = target.closest('.canvas-item') as HTMLElement | null
  const itemId = itemEl?.dataset?.itemId || null
  const world = screenToWorld(event.clientX, event.clientY)
  const left = event.clientX - rect.left
  const top = event.clientY - rect.top
  contextMenu.show = true
  contextMenu.left = left
  contextMenu.top = top
  contextMenu.worldX = world.x
  contextMenu.worldY = world.y
  contextMenu.itemId = itemId
  if (itemId) {
    // 右键已选中的节点（比如框选后的组）：保留整组选择，菜单操作作用于全部选中项；
    // 右键未选中的节点才把选择切换到它自己。
    if (!selectedIds.value.has(itemId)) {
      selectOnly(itemId)
    }
    selectionOwner.value = 'canvas'
  }
  // 渲染后按菜单真实尺寸收进画布：原来按固定 190/220 估算，菜单项少或画布窄时会弹到离鼠标很远的地方
  void nextTick(() => {
    const menu = wrap.value?.querySelector<HTMLElement>('.canvas-context-menu')
    if (!menu) return
    contextMenu.left = Math.max(6, Math.min(left, rect.width - menu.offsetWidth - 6))
    contextMenu.top = Math.max(6, Math.min(top, rect.height - menu.offsetHeight - 6))
  })
}

function closeContextMenu() {
  contextMenu.show = false
}

async function createPageAtPointer() {
  if (!props.projectId) return
  const size = { w: 461, h: 288 }
  // 右键点就是节点左上角；位置不准的根源是创建后视图被「露出节点」挪动过，靠 skipRevealOnce 拦住
  const pos = { x: contextMenu.worldX, y: contextMenu.worldY }
  closeContextMenu()
  try {
    const res = await canvasApi.createPage({
      projectId: props.projectId, title: '未命名页面',
      x: pos.x, y: pos.y, w: size.w, h: size.h, z: items.value.length,
      meta: { createdFrom: 'canvas-context-menu' }
    })
    items.value.push(res.item)
    selectOnly(res.item.id)
    selectionOwner.value = 'canvas'
    // 节点已经在点击处，别让父级选中回调再把视图推走
    skipRevealOnce = true
    emit('page-created', res.page.id)
    notifyOk('已在画布创建页面节点')
  } catch (err) {
    notifyErr(`创建页面失败：${(err as Error).message}`)
  }
}

function addTextAtPointer() {
  const size = { w: 200, h: 72 }
  const pos = { x: contextMenu.worldX, y: contextMenu.worldY }
  closeContextMenu()
  void (async () => {
    if (!props.projectId) return
    try {
      const res = await canvasApi.createItem({
        projectId: props.projectId, type: 'text', title: '文字',
        content: '双击编辑文字', x: pos.x, y: pos.y, w: size.w, h: size.h,
        z: items.value.length, style: { color: '#1d2733', fontSize: 14, fontWeight: 500, textAlign: 'left' }
      })
      items.value.push(res.item)
      selectOnly(res.item.id)
      selectionOwner.value = 'canvas'
    } catch (err) {
      notifyErr(`添加文字失败：${(err as Error).message}`)
    }
  })()
}

function addImageAtPointer() {
  const size = { w: 360, h: 240 }
  const pos = { x: contextMenu.worldX, y: contextMenu.worldY }
  closeContextMenu()
  void (async () => {
    if (!props.projectId) return
    try {
      const res = await canvasApi.createItem({
        projectId: props.projectId, type: 'image', title: '图片',
        content: '', x: pos.x, y: pos.y, w: size.w, h: size.h,
        z: items.value.length, style: { objectFit: 'contain', radius: 8 }
      })
      items.value.push(res.item)
      selectOnly(res.item.id)
      selectionOwner.value = 'canvas'
      // 创建后立即弹出选图
      pendingImageId.value = res.item.id
      imageInput?.value?.click()
    } catch (err) {
      notifyErr(`添加图片失败：${(err as Error).message}`)
    }
  })()
}

const pendingImageId = ref<string>('')

function openSelectedPage() {
  const item = items.value.find(i => i.id === contextMenu.itemId)
  closeContextMenu()
  if (item?.type === 'page' && item.refId) emit('open', item.refId)
}

/** 右键命中的页面（用于分组信息与移动目标） */
const contextMenuItemPage = computed(() => {
  const item = items.value.find(i => i.id === contextMenu.itemId)
  if (item?.type !== 'page' || !item.refId) return null
  return props.pages.find(p => p.id === item.refId) || null
})
/** 菜单「移动到分组」的目标：当前分组之外的所有分组 */
const contextMenuMoveTargets = computed(() => {
  const page = contextMenuItemPage.value
  if (!page) return []
  return props.groups.filter(g => g.id !== page.groupId).map(g => ({ id: g.id, name: g.name }))
})

/** 右键「重命名」：进入画布节点上的就地标题编辑（与双击标题一致） */
function renameContextMenuItem() {
  const item = items.value.find(i => i.id === contextMenu.itemId)
  closeContextMenu()
  if (!item || item.type !== 'page') return
  startTitleEdit(item)
}

/** 右键「移动到分组」：更新页面分组并同步节点标签 */
async function moveContextItemToGroup(groupId: string) {
  const item = items.value.find(i => i.id === contextMenu.itemId)
  closeContextMenu()
  if (item?.type !== 'page' || !item.refId) return
  if (!props.pages.some(p => p.id === item.refId)) return
  try {
    await pageApi.patch(item.refId, { groupId })
    emit('pages-changed')
  } catch (err) {
    emit('notify', err instanceof Error ? err.message : '移动失败', 'err')
    emit('pages-changed')
  }
}

function removeContextItem() {
  // 删除作用于当前全部选中项（框选的组一起删），不再重置为单个节点
  closeContextMenu()
  void removeSelected()
}

// ---------------------------------------------------------------- 一键整理页面节点
/** 整理间距与识别容差（世界坐标）：间距同时用于行列间隔、防重叠与画布留白 */
const TIDY_GAP = 90
const TIDY_TOL = 40
/** 整理时对齐与防重叠交替执行的最大轮数 */
const TIDY_MAX_ROUNDS = 6

/** 节点包围盒（世界坐标），供防重叠与吸附复用 */
function boxOf(item: { x: number; y: number; w: number; h: number }): SnapBox {
  return { x: item.x, y: item.y, w: item.w, h: item.h }
}

function boundsOf(boxes: SnapBox[]) {
  const minX = Math.min(...boxes.map(b => b.x))
  const minY = Math.min(...boxes.map(b => b.y))
  const maxX = Math.max(...boxes.map(b => b.x + b.w))
  const maxY = Math.max(...boxes.map(b => b.y + b.h))
  return { x: minX, y: minY, w: maxX - minX, h: maxY - minY }
}

/**
 * 一键整理：按当前摆放识别行列，用统一间距重排页面卡片（文字/图片不动），
 * 对齐与防重叠交替执行到坐标稳定；包围盒变化时重新适应窗口。
 */
async function tidyPages() {
  closeContextMenu()
  if (!props.projectId || !props.canWrite || props.readonly) return
  // 整理全程只用世界坐标，不读取视图平移/缩放，保证幂等
  const pages = items.value.filter(it => it.type === 'page')
  if (!pages.length) {
    notifyOk('画布上还没有页面节点')
    return
  }
  const boxes = pages.map(boxOf)
  const before = boundsOf(boxes)
  const tidyItems: TidyItem[] = pages.map(it => ({ id: it.id, x: it.x, y: it.y, w: it.w, h: it.h }))
  const opts = { gap: TIDY_GAP, colTol: TIDY_TOL, rowTol: TIDY_TOL }
  // 对齐和防重叠交替执行到坐标稳定：防重叠推开个别卡片后若不再对齐，
  // 下次整理会继续挪同一张卡片，看起来就是"连按间距越来越大"。
  let last = ''
  for (let round = 0; round < TIDY_MAX_ROUNDS; round++) {
    if (!tidyLayout(tidyItems, opts)) break
    resolveOverlaps(tidyItems, { gap: TIDY_GAP })
    const now = tidyItems.map(it => `${it.x},${it.y}`).join('|')
    if (now === last) break
    last = now
  }
  const moved = tidyItems.filter(t => {
    const item = pages.find(p => p.id === t.id)
    return item && (item.x !== t.x || item.y !== t.y)
  })
  if (!moved.length) {
    notifyOk('已按统一间距整理')
    return
  }
  // 先更新本地坐标，再批量落盘（一次请求，各自带乐观锁时间戳）
  for (const t of moved) {
    const item = pages.find(p => p.id === t.id)!
    item.x = t.x
    item.y = t.y
  }
  await saveMovedItems(moved.map(t => t.id))
  const after = boundsOf(pages.map(boxOf))
  const changed = Math.abs(before.x - after.x) > 0.5 || Math.abs(before.y - after.y) > 0.5
    || Math.abs(before.w - after.w) > 0.5 || Math.abs(before.h - after.h) > 0.5
  // 坐标没变化时不重新 fit，避免连按整理时相机被反复微调
  if (changed) void nextTick(() => fit())
  notifyOk('已按统一间距整理')
}

// ---------------------------------------------------------------- 画布平移（保留原逻辑）
function clearSelection() {
  const selection = window.getSelection && window.getSelection()
  if (selection && selection.rangeCount) selection.removeAllRanges()
}

let panning = false
let startX = 0
let startY = 0
let originX = 0
let originY = 0

function startPan(event: MouseEvent) {
  event.preventDefault()
  clearSelection()
  panning = true
  wrap.value?.classList.add('panning')
  document.body.classList.add('canvas-dragging')
  startX = event.clientX
  startY = event.clientY
  originX = view.x
  originY = view.y
}

/**
 * 画布内默认禁止选中文字（拖动画布/节点时不会出现蓝色选区）。
 * 例外：表单控件放行原生选词 —— 文字节点的编辑框也在画布内，
 * 之前这里一并 .prevent 掉了，导致里面长按左键选不了字。
 */
function onSelectStart(event: Event) {
  const el = event.target as HTMLElement | null
  if (el?.closest('input, textarea, [contenteditable="true"]')) return
  event.preventDefault()
}

// ---------------------------------------------------------------- 框选（空白处左键拖出选框）
interface MarqueeState {
  startX: number
  startY: number
  curX: number
  curY: number
  additive: boolean
  moved: boolean
  base: Set<string>
}
let marquee: MarqueeState | null = null
const marqueeRect = ref<{ left: number; top: number; width: number; height: number } | null>(null)

/** 空格键按下时，左键拖动改为平移（与设计工具一致） */
const spaceDown = ref(false)
/** 最近一次指针所在的画布世界坐标，粘贴时作为落点 */
let lastPointerWorld: { x: number; y: number } | null = null
/** 画布是否活跃：决定是否接管系统复制/粘贴，避免影响其他区域的原生操作 */
const canvasActive = ref(false)

function marqueeWorldRect(state: MarqueeState) {
  const a = screenToWorldRaw(state.startX, state.startY)
  const b = screenToWorldRaw(state.curX, state.curY)
  return {
    left: Math.min(a.x, b.x),
    right: Math.max(a.x, b.x),
    top: Math.min(a.y, b.y),
    bottom: Math.max(a.y, b.y)
  }
}

/** 实时把与选框相交的可见节点并入选择；按住 Shift/Ctrl 时在原选择上追加 */
function updateMarqueeSelection(state: MarqueeState) {
  const r = marqueeWorldRect(state)
  const hits = visibleItems.value
    .filter(it => it.x < r.right && it.x + it.w > r.left && it.y < r.bottom && it.y + it.h > r.top)
    .map(it => it.id)
  const next = state.additive ? new Set([...state.base, ...hits]) : new Set(hits)
  selectedIds.value = next
  selectedItemId.value = hits[0] || (state.additive ? (state.base.values().next().value as string || '') : '')
  // 框选属于画布内选中：标记来源，否则 Delete 键会因 owner 还是 external 而不生效
  selectionOwner.value = 'canvas'
}

function startMarquee(event: MouseEvent, additive: boolean) {
  const el = wrap.value
  if (!el) return
  const rect = el.getBoundingClientRect()
  marquee = {
    startX: event.clientX, startY: event.clientY,
    curX: event.clientX, curY: event.clientY,
    additive, moved: false, base: new Set(additive ? selectedIds.value : [])
  }
  marqueeRect.value = { left: event.clientX - rect.left, top: event.clientY - rect.top, width: 0, height: 0 }
  el.classList.add('marquee-active')
  if (!additive) selectOnly('')
  event.preventDefault()
}

function finishMarquee() {
  if (!marquee) return
  const wasAdditive = marquee.additive
  const moved = marquee.moved
  marquee = null
  marqueeRect.value = null
  wrap.value?.classList.remove('marquee-active')
  if (!moved && !wasAdditive) selectOnly('')
}

function onMouseDown(event: MouseEvent) {
  if (contextMenu.show) closeContextMenu()
  if (event.button !== 0) return
  canvasActive.value = true
  const target = event.target as HTMLElement
  if (
    target.closest('.canvas-item') || target.closest('.canvas-controls') ||
    target.closest('.canvas-toolbar') || target.closest('.canvas-context-menu')
  ) return
  // 结束文字编辑：startPan/画布 mousedown 会 preventDefault，浏览器不会自动移焦，
  // 编辑框的 blur 也就不会触发 —— 不主动结束会一直卡在编辑态
  if (editingTextId.value) finishTextEdit()
  // 平移只保留空格 + 左键和中键拖动（滚轮平移在 onWheel 处理）；左键空白拖动一律框选
  if (spaceDown.value) {
    selectOnly('')
    startPan(event)
    return
  }
  startMarquee(event, event.shiftKey || event.ctrlKey || event.metaKey)
}

function onMiddleMouseDown(event: MouseEvent) {
  if (event.button !== 1) return
  const el = wrap.value
  if (!el) return
  const rect = el.getBoundingClientRect()
  if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) return
  startPan(event)
}

function onMouseMove(event: MouseEvent) {
  // 记录画布内最近一次指针位置：粘贴节点时以它为落点
  const el = wrap.value
  if (el) {
    const rect = el.getBoundingClientRect()
    if (
      event.clientX >= rect.left && event.clientX <= rect.right &&
      event.clientY >= rect.top && event.clientY <= rect.bottom
    ) {
      lastPointerWorld = screenToWorldRaw(event.clientX, event.clientY)
    }
  }
  // 缩放把手优先：resize 期间不再处理拖动/平移
  if (itemResize) {
    onResizeMove(event)
    return
  }
  // 框选：更新选框矩形，并实时刷新命中的节点
  if (marquee) {
    const state = marquee
    const dx = event.clientX - state.startX
    const dy = event.clientY - state.startY
    if (Math.abs(dx) > 2 || Math.abs(dy) > 2) state.moved = true
    state.curX = event.clientX
    state.curY = event.clientY
    const rect = el?.getBoundingClientRect()
    if (rect) {
      marqueeRect.value = {
        left: Math.min(state.startX, state.curX) - rect.left,
        top: Math.min(state.startY, state.curY) - rect.top,
        width: Math.abs(state.curX - state.startX),
        height: Math.abs(state.curY - state.startY)
      }
    }
    if (state.moved) updateMarqueeSelection(state)
    return
  }
  // 元素拖动：屏幕位移换算到世界坐标（除以视图缩放），多选时整组同步移动
  if (itemDrag) {
    const rawDx = (event.clientX - itemDrag.startX) / view.z
    const rawDy = (event.clientY - itemDrag.startY) / view.z
    if (Math.abs(rawDx) > 2 || Math.abs(rawDy) > 2) {
      itemDrag.moved = true
      document.body.classList.add('canvas-node-dragging')
    }
    // 吸附：以组包围盒（多选时）对参考节点做边缘/中线对齐，命中时叠加偏移并画参考线。
    // computeSnap 以"包围盒左上角 + 位移"为拖动矩形，因此位移直接传原始位移。
    const dragged = [...itemDrag.boxes.values()]
    const groupBox: SnapBox = dragged.length
      ? boundsOf(dragged)
      : { x: 0, y: 0, w: 0, h: 0 }
    const others = items.value
      .filter(it => !itemDrag!.origins.has(it.id))
      .map(boxOf)
    const snap = computeSnap(groupBox, others, snapThreshold(), rawDx, rawDy)
    // 整组以同一偏移平移，组内相对位置不变；参考线即吸附后的组包围盒边缘位置
    const baseDx = snap.dx
    const baseDy = snap.dy
    snapGuides.v = snap.guideV ?? null
    snapGuides.h = snap.guideH ?? null
    for (const [id, origin] of itemDrag.origins) {
      const item = items.value.find(i => i.id === id)
      if (!item) continue
      item.x = Math.round(origin.x + baseDx)
      item.y = Math.round(origin.y + baseDy)
    }
    return
  }
  if (!panning) return
  if (event.cancelable) event.preventDefault()
  view.x = originX + (event.clientX - startX)
  view.y = originY + (event.clientY - startY)
}

function onMouseUp() {
  if (itemResize) {
    finishResize()
    return
  }
  if (marquee) {
    finishMarquee()
    return
  }
  if (itemDrag) {
    const drag = itemDrag
    itemDrag = null
    snapGuides.v = null
    snapGuides.h = null
    document.body.classList.remove('canvas-node-dragging')
    if (drag.moved) {
      void saveMovedItems([...drag.origins.keys()])
    } else if (selectedIds.value.size <= 1) {
      const item = items.value.find(i => i.id === drag.primaryId)
      if (item?.type === 'page' && item.refId) {
        emit('open', item.refId)
      }
    }
  }
  if (!panning) return
  panning = false
  wrap.value?.classList.remove('panning')
  document.body.classList.remove('canvas-dragging')
  clearSelection()
}

// ---------------------------------------------------------------- 复制 / 粘贴
/** 连续粘贴逐步偏移，避免节点完全重叠 */
let pasteStep = 24

function onCopy(event: ClipboardEvent) {
  if (!canvasActive.value || isEditableTarget(event.target)) return
  // 拖动节点时浏览器可能派发 copy 事件（原生拖放/文本选择的副产物），
  // 此时并非用户主动复制，忽略以免误弹「已复制 N 个节点」
  if (itemDrag?.moved) return
  const payload = buildPayload(props.projectId || '', items.value, selectedIds.value)
  if (!payload) return
  const text = CLIP_PREFIX + JSON.stringify(payload)
  event.clipboardData?.setData(CLIP_MIME, JSON.stringify(payload))
  event.clipboardData?.setData('text/plain', text)
  try { sessionStorage.setItem(CLIP_STORE_KEY, JSON.stringify(payload)) } catch { /* 忽略存储失败 */ }
  event.preventDefault()
  notifyOk(`已复制 ${payload.items.length} 个节点`)
}

/** 粘贴落点：优先最近一次指针位置，否则视口中心；每次粘贴递增偏移 */
function pasteAnchor(): { x: number; y: number } {
  const base = lastPointerWorld
    ? { x: Math.round(lastPointerWorld.x), y: Math.round(lastPointerWorld.y) }
    : viewportCenterWorld()
  const step = pasteStep
  pasteStep = pasteStep >= 120 ? 24 : pasteStep + 24
  return { x: Math.max(0, base.x) + step, y: Math.max(0, base.y) + step }
}

async function pastePayload(payload: ClipboardPayload) {
  if (!props.projectId) return
  const minX = Math.min(...payload.items.map(it => it.x))
  const minY = Math.min(...payload.items.map(it => it.y))
  const anchor = pasteAnchor()
  const entries = payload.items.map(it => ({
    id: it.id,
    x: Math.round(anchor.x + (it.x - minX)),
    y: Math.round(anchor.y + (it.y - minY))
  }))
  try {
    const res = await canvasApi.clone({
      sourceProjectId: payload.sourceProjectId,
      targetProjectId: props.projectId,
      items: entries
    })
    items.value.push(...res.items)
    const ids = res.items.map(it => it.id)
    selectedIds.value = new Set(ids)
    selectedItemId.value = ids[0] || ''
    if (res.pages.length) emit('page-created', res.pages[0])
    notifyOk(res.pages.length
      ? `已粘贴 ${res.items.length} 个节点，并复制 ${res.pages.length} 个页面`
      : `已粘贴 ${res.items.length} 个节点`)
  } catch (err) {
    notifyErr(`粘贴失败：${(err as Error).message}`)
  }
}

async function pasteImageFile(file: File) {
  if (!props.projectId) return
  const anchor = pasteAnchor()
  try {
    const uploaded = await canvasApi.uploadImage(file)
    const size = await imageFitSize(uploaded.url)
    const res = await canvasApi.createItem({
      projectId: props.projectId, type: 'image', title: file.name || '粘贴图片',
      content: uploaded.url, x: anchor.x, y: anchor.y, w: size.w, h: size.h,
      z: items.value.length, style: { objectFit: 'contain', radius: 8 }
    })
    items.value.push(res.item)
    selectOnly(res.item.id)
    notifyOk('已粘贴图片')
  } catch (err) {
    notifyErr(`粘贴图片失败：${(err as Error).message}`)
  }
}

async function pasteHtml(html: string) {
  if (!props.projectId) return
  const anchor = pasteAnchor()
  try {
    const res = await canvasApi.createPage({
      projectId: props.projectId, html,
      x: anchor.x, y: anchor.y, w: 461, h: 288, z: items.value.length,
      meta: { createdFrom: 'paste-html' }
    })
    items.value.push(res.item)
    selectOnly(res.item.id)
    emit('page-created', res.page.id)
    notifyOk('已根据粘贴的 HTML 创建页面')
  } catch (err) {
    notifyErr(`粘贴 HTML 失败：${(err as Error).message}`)
  }
}

async function pastePlainText(text: string) {
  if (!props.projectId) return
  const anchor = pasteAnchor()
  const content = text.slice(0, 20000)
  const lines = content.split('\n').length
  const h = Math.min(600, Math.max(60, 24 + lines * 24))
  try {
    const res = await canvasApi.createItem({
      projectId: props.projectId, type: 'text', title: '粘贴文字',
      content, x: anchor.x, y: anchor.y, w: 360, h,
      z: items.value.length, style: { color: '#1d2733', fontSize: 16, fontWeight: 400, textAlign: 'left' }
    })
    items.value.push(res.item)
    selectOnly(res.item.id)
    notifyOk('已粘贴文字')
  } catch (err) {
    notifyErr(`粘贴文字失败：${(err as Error).message}`)
  }
}

function onPaste(event: ClipboardEvent) {
  if (!canvasActive.value || isEditableTarget(event.target)) return
  if (!props.projectId || !props.canWrite || props.readonly) return
  const dt = event.clipboardData
  if (!dt) return
  // 优先级：应用内节点载荷 → 系统图片文件 → HTML → 纯文本 → 会话内兜底
  const internal = parsePayload(dt.getData(CLIP_MIME)) || parsePayload(dt.getData('text/plain'))
  if (internal) {
    event.preventDefault()
    void pastePayload(internal)
    return
  }
  const image = [...dt.files].find(file => file.type.startsWith('image/'))
  if (image) {
    event.preventDefault()
    void pasteImageFile(image)
    return
  }
  const html = dt.getData('text/html')
  if (html.trim()) {
    event.preventDefault()
    void pasteHtml(html)
    return
  }
  const text = dt.getData('text/plain')
  if (text.trim()) {
    event.preventDefault()
    void pastePlainText(text)
    return
  }
  try {
    const stored = sessionStorage.getItem(CLIP_STORE_KEY)
    const fallback = stored ? parsePayload(stored) : null
    if (fallback) {
      event.preventDefault()
      void pastePayload(fallback)
    }
  } catch { /* 忽略存储读取失败 */ }
}

function onDocMouseDown(event: MouseEvent) {
  // 标题重命名：点到输入框以外就提交。画布空白处按下会 preventDefault（拖拽/框选需要），
  // 浏览器不会转移焦点，blur 不会触发，这里兜底。
  if (editingTitleId.value && !(event.target as HTMLElement | null)?.closest('.canvas-page-title-input')) {
    void commitTitleEdit()
  }
  const target = event.target as HTMLElement
  canvasActive.value = Boolean(wrap.value?.contains(target))
}

function onKeyUp(event: KeyboardEvent) {
  if (event.code !== 'Space') return
  spaceDown.value = false
  wrap.value?.classList.remove('space-pan')
}

function onWindowBlur() {
  spaceDown.value = false
  wrap.value?.classList.remove('space-pan')
}



onMounted(() => {
  window.addEventListener('mousemove', onMouseMove)
  window.addEventListener('mouseup', onMouseUp)
  window.addEventListener('mousedown', onMiddleMouseDown, true)
  window.addEventListener('mousedown', onDocMouseDown)
  window.addEventListener('keydown', onKeyDown)
  window.addEventListener('keyup', onKeyUp)
  window.addEventListener('copy', onCopy)
  window.addEventListener('paste', onPaste)
  window.addEventListener('blur', onWindowBlur)
  window.addEventListener('resize', measureViewport)
  window.addEventListener('pagehide', onViewPageHide)
  wrap.value?.addEventListener('wheel', onWheelCapture, { passive: false, capture: true })
  wrap.value?.addEventListener('wheel', onWheel, { passive: false })
  measureViewport()
})

onBeforeUnmount(() => {
  window.removeEventListener('mousemove', onMouseMove)
  window.removeEventListener('mouseup', onMouseUp)
  window.removeEventListener('mousedown', onMiddleMouseDown, true)
  window.removeEventListener('mousedown', onDocMouseDown)
  window.removeEventListener('keydown', onKeyDown)
  window.removeEventListener('keyup', onKeyUp)
  window.removeEventListener('copy', onCopy)
  window.removeEventListener('paste', onPaste)
  window.removeEventListener('blur', onWindowBlur)
  window.removeEventListener('resize', measureViewport)
  window.removeEventListener('pagehide', onViewPageHide)
  cancelViewSaveTimer()
  saveViewFor(props.projectId || '')
  wrap.value?.removeEventListener('wheel', onWheelCapture, true)
  wrap.value?.removeEventListener('wheel', onWheel)
  for (const timer of saveTimers.values()) window.clearTimeout(timer)
  saveTimers.clear()
  wrap.value?.classList.remove('panning', 'marquee-active', 'space-pan')
  document.body.classList.remove('canvas-dragging')
  document.body.classList.remove('canvas-node-dragging')
  document.body.classList.remove('canvas-resizing')
})

defineExpose({
  reload: () => loadCanvas(true),
  focusPage,
  renamePage: renamePageTitle,
  trashPage
})
</script>

<template>
  <div
    id="canvasWrap"
    ref="wrap"
    class="canvas-wrap"
    :class="{ editable: canWrite && !readonly }"
    @mousedown="onMouseDown"
    @contextmenu="onCanvasContextMenu"
    @selectstart="onSelectStart"
    @dragstart.prevent
  >
    <!-- 空项目直接留出纯画布，避免空状态文字压住右键菜单；筛选无结果 / 只读分享仍保留轻提示 -->
    <div v-if="!pages.length && !items.length && (filtered || readonly)" class="canvas-empty">
      <h3>{{ filtered ? '没有符合条件的页面' : '暂无页面' }}</h3>
      <p v-if="filtered">调整左侧状态筛选，或清空筛选。</p>
      <p v-else>该分享暂无可浏览的页面。</p>
    </div>

    <!-- 可编辑的空画布：给出创建入口提示，不拦截右键/拖拽 -->
    <div v-else-if="!pages.length && !items.length" class="canvas-empty canvas-empty--hint">
      <h3>画布还是空的</h3>
      <p>在空白处右键可新建页面；左下角工具栏可添加文字或图片。</p>
      <p>也可以按 Ctrl/⌘+V 粘贴已复制的节点。</p>
    </div>
    <div
      v-if="pages.length || items.length"
      id="canvasInner"
      ref="inner"
      class="canvas-inner"
      :style="{ width: `${extent.w}px`, height: `${extent.h}px`, ...stageStyle, '--canvas-inv-scale': String(1 / view.z) }"
    >
        <!-- 拖动吸附对齐参考线：画布世界坐标，随画布缩放；松手后消失 -->
        <svg
          v-if="snapGuides.v != null || snapGuides.h != null"
          class="canvas-snap-guides"
          :width="extent.w"
          :height="extent.h"
          aria-hidden="true"
        >
          <line
            v-if="snapGuides.v != null"
            :x1="snapGuides.v" :y1="0" :x2="snapGuides.v" :y2="extent.h"
          />
          <line
            v-if="snapGuides.h != null"
            :x1="0" :y1="snapGuides.h" :x2="extent.w" :y2="snapGuides.h"
          />
        </svg>

        <!-- 自由布局：统一渲染元素 -->
        <template v-if="freeLayout">
          <div
            v-for="item in visibleItems"
            :key="item.id"
            class="canvas-item"
            :class="[`canvas-item--${item.type}`, { on: isSelected(item.id) }]"
            :data-item-id="item.id"
            :style="{
              left: `${item.x}px`, top: `${item.y}px`,
              width: `${item.w}px`, height: `${item.h}px`, zIndex: item.z || 1
            }"
            @mousedown="onItemMouseDown($event, item)"
            @dblclick="onItemDblClick(item)"
          >
            <!-- 页面卡片 -->
            <CanvasPageNode
              v-if="item.type === 'page'"
              :item="item"
              :page="pageOf(item)"
              :src="pageOf(item) ? pageSrc(pageOf(item)!) : ''"
              :can-write="canWrite"
              :can-create-share="canCreateShare"
              :readonly="readonly"
              :title-editing="editingTitleId === item.id"
              :title-draft="editingTitle"
              @update:title-draft="editingTitle = $event"
              @commit-title="commitTitleEdit"
              @cancel-title="cancelTitleEdit"
              @start-title-edit="startTitleEdit(item)"
            />

            <!-- 文字：长按拖动移动整块，双击进入编辑后才能选词 -->
            <CanvasTextNode
              v-else-if="item.type === 'text'"
              :item="item"
              :editing="editingTextId === item.id"
              :draft="editingText"
              @edit="onTextEdit"
              @finish="finishTextEdit"
            />

            <!-- 图片：加载失败时提供就地重新上传入口 -->
            <CanvasImageNode
              v-else-if="item.type === 'image'"
              :item="item"
              :can-write="canWrite"
              :readonly="readonly"
              :failed="imageErrorIds.has(item.id)"
              @error="onImageError(item.id)"
              @reupload="reuploadImage(item)"
              @fit="fitImageToOriginal(item)"
            />
            <!-- 右下角缩放把手：自由调整宽高，按住 Shift 等比 -->
            <button
              v-if="canWrite && !readonly"
              class="canvas-resize"
              type="button"
              title="拖动调整大小（按住 Shift 等比缩放）"
              @mousedown.stop="startResize($event, item)"
              @click.stop
            ></button>
          </div>
        </template>

        <!-- 自动布局（分享页或未物化时的只读兜底） -->
        <template v-else>
          <span
            v-for="frame in autoFrames"
            :key="`label-${frame.page.id}`"
            class="canvas-page-label"
            :class="{ on: selectedId === frame.page.id }"
            :title="frame.page.title"
            :style="{
              left: `${frame.left}px`,
              top: `calc(${frame.top}px - ${LABEL_GAP}px * var(--canvas-inv-scale, 1))`,
              maxWidth: `calc(${frame.width}px / var(--canvas-inv-scale, 1))`
            }"
          >
            {{ frame.page.title }}
          </span>
          <div
            v-for="frame in autoFrames"
            :key="frame.page.id"
            class="canvas-item canvas-item--page"
            :class="{ on: selectedId === frame.page.id }"
            :title="`选中页面：${frame.page.title}`"
            :style="{ left: `${frame.left}px`, top: `${frame.top}px`, width: `${frame.width}px`, height: `${frame.height}px`, zIndex: 1 }"
            @mousedown.stop
            @click="emit('open', frame.page.id)"
          >
            <iframe
              sandbox="allow-scripts"
              loading="lazy"
              scrolling="no"
              :src="pageSrc(frame.page)"
              :style="{
                width: `${frame.page.viewportW || 1440}px`,
                height: `${frame.page.viewportH || 900}px`,
                transform: `scale(${BASE_SCALE})`,
                pointerEvents: 'none'
              }"
            ></iframe>
          </div>
        </template>
      </div>

      <!-- 框选矩形：屏幕坐标，不随画布缩放 -->
      <div
        v-if="marqueeRect"
        class="canvas-marquee"
        :style="{
          left: `${marqueeRect.left}px`, top: `${marqueeRect.top}px`,
          width: `${marqueeRect.width}px`, height: `${marqueeRect.height}px`
        }"
        aria-hidden="true"
      ></div>

      <div class="canvas-hint">
        {{ freeLayout ? `共 ${visibleItems.length} 个元素${selectedIds.size > 1 ? ` · 已选 ${selectedIds.size}` : ''}` : `共 ${pages.length} 个页面` }}
        · 左键框选 / Ctrl·⌘·Shift 点击多选 / Ctrl/⌘+A 全选 · 空格或中键拖动平移 · Ctrl/⌘ + 滚轮缩放<template v-if="freeLayout && canWrite"> · 拖右下角调整大小（Shift 等比） · 选中后可复制粘贴</template>
      </div>

      <!-- 新增元素工具条（仅可编辑的自由布局） -->
      <template v-if="canWrite && !readonly && projectId">
        <CanvasToolbar
          :selected-count="selectedIds.size"
          :show-delete="Boolean(selectedIds.size) && selectionOwner === 'canvas'"
          @add-text="addText"
          @pick-image="imageInput?.click()"
          @remove-selected="removeSelected"
        />
        <input ref="imageInput" type="file" accept="image/*" hidden @change="onImagePicked" />
      </template>

      <div v-if="materializing" class="canvas-materializing">正在准备画布…</div>

      <CanvasControls
        :zoom-percent="zoomPercent"
        @zoom-out="zoomOut"
        @zoom-in="zoomIn"
        @fit="fit"
      />

      <!-- 右键菜单：工作流式节点创建 -->
      <CanvasContextMenu
        :show="contextMenu.show"
        :left="contextMenu.left"
        :top="contextMenu.top"
        :has-item="Boolean(contextMenu.itemId)"
        :item-type="(items.find(item => item.id === contextMenu.itemId)?.type as 'page' | 'text' | 'image' | undefined) || null"
        :page-group-id="contextMenuItemPage?.groupId"
        :move-targets="contextMenuMoveTargets"
        @open-page="openSelectedPage"
        @rename="renameContextMenuItem"
        @move-to-group="moveContextItemToGroup"
        @remove-node="removeContextItem"
        @tidy="tidyPages"
        @create-page="createPageAtPointer"
        @create-text="addTextAtPointer"
        @create-image="addImageAtPointer"
      />

  </div>
</template>
