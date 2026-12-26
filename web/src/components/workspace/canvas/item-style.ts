/**
 * 画布元素的内联样式换算：把节点上的 CanvasStyle 转成 CSS 对象。
 *
 * 纯映射，无 DOM 依赖；页面节点的 iframe 视口换算也集中在这里，
 * 方便节点展示组件直接复用。
 */
import type { CanvasItem, CanvasStyle, PageItem } from '@/api/types'

export function styleOf(item: CanvasItem): Record<string, string> {
  const s: CanvasStyle = item.style || {}
  const out: Record<string, string> = {}
  if (s.color) out.color = String(s.color)
  if (s.fontSize) out.fontSize = `${s.fontSize}px`
  if (s.fontWeight) out.fontWeight = String(s.fontWeight)
  if (s.textAlign) out.textAlign = s.textAlign
  if (s.background) out.background = String(s.background)
  if (s.radius) out.borderRadius = `${s.radius}px`
  if (s.objectFit) out.objectFit = s.objectFit
  return out
}

/**
 * 页面节点里的 iframe 呈现：缩放比由节点宽度决定，
 * 视口高度则跟随节点高度（节点高 / 缩放比）—— 于是自由调整宽高比时，
 * 页面会像在真实浏览器里那样按新视口重新铺满，而不是被裁掉一块或底部留白。
 */
export function pageIframeStyle(item: CanvasItem, page: PageItem) {
  const vw = page.viewportW || 1440
  const scale = Math.max(0.01, item.w / vw)
  return {
    width: `${vw}px`,
    height: `${Math.max(120, Math.round(item.h / scale))}px`,
    transform: `scale(${scale})`,
    pointerEvents: 'none' as const
  }
}

export function imageUrl(content: string) {
  return content || ''
}
