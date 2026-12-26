/**
 * 画布视口（平移 / 缩放）的纯函数工具。
 *
 * 与 DOM 无关，只接收数值，便于单测与复用；ProjectCanvas 负责提供容器尺寸。
 * 统一约定：x/y 是画布内容相对视口的像素偏移，z 是缩放倍率。
 */

export interface CanvasViewport {
  x: number
  y: number
  z: number
}

export interface ViewSize {
  width: number
  height: number
}

export interface ViewRect {
  x: number
  y: number
  w: number
  h: number
}

/** 通用缩放范围：与 Figma / Miro 接近的 10%–800% */
export const MIN_ZOOM = 0.1
export const MAX_ZOOM = 8
/** 滚轮缩放每档倍率（乘性缩放，避免高倍时步进过小） */
export const ZOOM_WHEEL_STEP = 1.1
/** 放大/缩小按钮的倍率 */
export const ZOOM_BUTTON_STEP = 1.2
/** 「适应窗口」允许的最大缩放，避免小画布被放得过大 */
export const MAX_FIT_ZOOM = 1.2

export function clampZoom(value: number): number {
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, value))
}

/** 以视口内某点为锚点缩放：缩放前后该点对应的世界坐标保持不变 */
export function zoomAtPoint(
  view: CanvasViewport,
  px: number,
  py: number,
  nextZoom: number
): CanvasViewport {
  const z = clampZoom(nextZoom)
  const worldX = (px - view.x) / view.z
  const worldY = (py - view.y) / view.z
  view.z = z
  view.x = px - worldX * z
  view.y = py - worldY * z
  return view
}

/** 滚轮增量转缩放倍率：按幅度平滑缩放，兼容触控板捏合（浏览器映射为 ctrl+wheel） */
export function wheelZoomFactor(deltaY: number): number {
  return Math.exp(-deltaY * 0.002)
}

/** 内容居中显示并留出统一边距 */
export function fitViewport(
  view: CanvasViewport,
  content: ViewSize,
  viewport: ViewSize,
  options: { padding?: number; maxZoom?: number } = {}
): CanvasViewport {
  const padding = options.padding ?? 48
  const maxZoom = options.maxZoom ?? MAX_FIT_ZOOM
  const width = Math.max(1, content.width)
  const height = Math.max(1, content.height)
  const fit = Math.min(
    (viewport.width - padding * 2) / width,
    (viewport.height - padding * 2) / height
  )
  view.z = Math.min(clampZoom(fit), maxZoom)
  view.x = (viewport.width - width * view.z) / 2
  view.y = (viewport.height - height * view.z) / 2
  return view
}

/** 把指定世界坐标区域居中显示（用于「缩放到选中」） */
export function centerOnRect(
  view: CanvasViewport,
  rect: ViewRect,
  viewport: ViewSize,
  options: { padding?: number; maxZoom?: number } = {}
): CanvasViewport {
  const padding = options.padding ?? 64
  const maxZoom = options.maxZoom ?? 2
  const width = Math.max(1, rect.w)
  const height = Math.max(1, rect.h)
  const fit = Math.min(
    (viewport.width - padding * 2) / width,
    (viewport.height - padding * 2) / height
  )
  view.z = Math.min(clampZoom(fit), maxZoom)
  view.x = viewport.width / 2 - (rect.x + rect.w / 2) * view.z
  view.y = viewport.height / 2 - (rect.y + rect.h / 2) * view.z
  return view
}
