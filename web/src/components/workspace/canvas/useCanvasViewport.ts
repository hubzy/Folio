import { computed, reactive, ref, watch } from 'vue'
import type { Ref } from 'vue'
import type { CanvasItem } from '@/api/types'
import {
  MAX_ZOOM, MIN_ZOOM, ZOOM_BUTTON_STEP, clampZoom,
  centerOnRect, fitViewport, wheelZoomFactor, zoomAtPoint
} from './viewport'

/**
 * 画布视口状态：平移 / 缩放、按项目持久化、滚轮处理与屏幕坐标换算。
 * 只接管视图本身；节点拖动与框选仍由画布外层编排。
 */
export function useCanvasViewport(options: {
  items: Ref<CanvasItem[]>
  selectedIds: Ref<Set<string>>
  selectedItemId: Ref<string>
  /** 当前项目 id（响应式读取，项目切换时视图持久化会跟着换 key） */
  projectId: () => string | undefined
}) {
  const { items, selectedIds, selectedItemId } = options

  const wrap = ref<HTMLElement | null>(null)
  const inner = ref<HTMLElement | null>(null)

  // ---------------------------------------------------------------- 按项目持久化
  const VIEW_KEY_PREFIX = 'ah.canvas.view.'
  function viewKey(projectId: string) {
    return `${VIEW_KEY_PREFIX}${projectId}`
  }

  function readSavedView(projectId: string): { x: number; y: number; z: number } | null {
    if (!projectId) return null
    try {
      const raw = localStorage.getItem(viewKey(projectId))
      if (!raw) return null
      const data = JSON.parse(raw)
      const x = Number(data?.x)
      const y = Number(data?.y)
      const z = Number(data?.z)
      if (![x, y, z].every(Number.isFinite)) return null
      if (z < MIN_ZOOM || z > MAX_ZOOM) return null
      return { x, y, z }
    } catch {
      return null
    }
  }

  function applySavedView(projectId: string) {
    const saved = readSavedView(projectId)
    if (!saved) return false
    view.x = saved.x
    view.y = saved.y
    view.z = saved.z
    return true
  }

  function saveViewFor(projectId: string) {
    if (!projectId) return
    try {
      localStorage.setItem(viewKey(projectId), JSON.stringify({ x: view.x, y: view.y, z: view.z }))
    } catch {
      /* 存储不可用时忽略，视图仅当前会话有效 */
    }
  }

  // ---------------------------------------------------------------- 视图状态
  const initialView = readSavedView(options.projectId() || '')
  const view = reactive(initialView || { x: 24, y: 0, z: 0.9 })
  let viewSaveTimer: number | undefined

  /** 平移/缩放后短延迟落盘，避免拖动过程中频繁写 localStorage */
  watch(view, () => {
    const projectId = options.projectId()
    if (!projectId) return
    window.clearTimeout(viewSaveTimer)
    viewSaveTimer = window.setTimeout(() => saveViewFor(projectId), 200)
  })

  function cancelViewSaveTimer() {
    window.clearTimeout(viewSaveTimer)
  }

  const zoomPercent = computed(() => Math.round(view.z * 100) + '%')
  const stageStyle = computed(() => ({
    transform: `translate(${view.x}px, ${view.y}px) scale(${view.z})`
  }))

  function zoomAt(px: number, py: number, nextZ: number) {
    zoomAtPoint(view, px, py, nextZ)
  }

  /**
   * 按倍率缩放（按钮 / 快捷键）：锚点取「视口中心此刻对准的内容点」，
   * 缩放前后该内容点保持在视口中心，视角位置不漂移。
   */
  function zoomByFactor(factor: number) {
    const el = wrap.value
    if (!el) return
    const px = el.clientWidth / 2
    const py = el.clientHeight / 2
    zoomAtPoint(view, px, py, clampZoom(view.z * factor))
  }

  function zoomIn() {
    zoomByFactor(ZOOM_BUTTON_STEP)
  }

  function zoomOut() {
    zoomByFactor(1 / ZOOM_BUTTON_STEP)
  }

  /** 100% 实际大小，保持视口中心对应的内容不跳动 */
  function zoomActualSize() {
    const el = wrap.value
    if (!el) return
    zoomAt(el.clientWidth / 2, el.clientHeight / 2, 1)
  }

  /** 适应窗口：内容居中并留统一边距 */
  function fit() {
    const el = wrap.value
    const stage = inner.value
    if (!el || !stage) return
    fitViewport(
      view,
      { width: stage.offsetWidth, height: stage.offsetHeight },
      { width: el.clientWidth, height: el.clientHeight }
    )
  }

  /** 缩放到选中节点（无选中时退化为适应窗口） */
  function zoomToSelection() {
    const el = wrap.value
    if (!el) return
    const ids = selectedIds.value.size
      ? selectedIds.value
      : new Set(selectedItemId.value ? [selectedItemId.value] : [])
    const chosen = items.value.filter(item => ids.has(item.id))
    if (!chosen.length) {
      fit()
      return
    }
    const left = Math.min(...chosen.map(item => item.x))
    const top = Math.min(...chosen.map(item => item.y))
    const right = Math.max(...chosen.map(item => item.x + item.w))
    const bottom = Math.max(...chosen.map(item => item.y + item.h))
    centerOnRect(
      view,
      { x: left, y: top, w: right - left, h: bottom - top },
      { width: el.clientWidth, height: el.clientHeight }
    )
  }

  // ---------------------------------------------------------------- 屏幕坐标换算 / 滚轮
  const viewportSize = reactive({ w: 0, h: 0 })

  function measureViewport() {
    if (wrap.value) {
      viewportSize.w = wrap.value.clientWidth
      viewportSize.h = wrap.value.clientHeight
    }
  }

  function screenToWorldRaw(clientX: number, clientY: number): { x: number; y: number } {
    const el = wrap.value
    if (!el) return { x: 0, y: 0 }
    const rect = el.getBoundingClientRect()
    return {
      x: (clientX - rect.left - view.x) / view.z,
      y: (clientY - rect.top - view.y) / view.z
    }
  }

  /**
   * Ctrl/⌘ + 滚轮缩放画布。
   * 在捕获阶段处理：即使指针位于会 stopPropagation 的浮层区域，
   * 也能先阻止浏览器把 Ctrl+滚轮当成页面缩放，再统一缩放画布。
   */
  function onWheelCapture(event: WheelEvent) {
    if (!event.ctrlKey && !event.metaKey) return
    event.preventDefault()
    event.stopPropagation()
    const el = wrap.value
    if (!el) return
    let dy = event.deltaY
    if (event.deltaMode === 1) dy *= 16
    else if (event.deltaMode === 2) dy *= el.clientHeight
    const rect = el.getBoundingClientRect()
    zoomAt(event.clientX - rect.left, event.clientY - rect.top, view.z * wheelZoomFactor(dy))
  }

  function onWheel(event: WheelEvent) {
    // Ctrl/⌘ 缩放已在捕获阶段处理
    if (event.ctrlKey || event.metaKey) return
    event.preventDefault()
    const el = wrap.value
    if (!el) return
    let dx = event.deltaX
    let dy = event.deltaY
    if (event.deltaMode === 1) { dx *= 16; dy *= 16 }
    else if (event.deltaMode === 2) { dx *= el.clientWidth; dy *= el.clientHeight }
    view.x -= dx
    view.y -= dy
  }

  return {
    wrap, inner,
    view, zoomPercent, stageStyle, viewportSize,
    zoomIn, zoomOut, zoomActualSize, fit, zoomToSelection,
    measureViewport, screenToWorldRaw,
    onWheelCapture, onWheel,
    applySavedView, saveViewFor, cancelViewSaveTimer
  }
}
