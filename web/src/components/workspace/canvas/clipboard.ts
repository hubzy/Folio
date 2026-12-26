/**
 * 画布复制 / 粘贴载荷。
 *
 * 只保存节点引用（类型、位置、尺寸），不携带页面 HTML，
 * 粘贴时由服务端 clone 出一份新节点。系统剪贴板与会话内兜底存储共用同一份格式。
 */
import type { CanvasItem } from '@/api/types'

export const CLIP_MIME = 'application/x-asset-hub-canvas'
export const CLIP_PREFIX = 'ASSET_HUB_CANVAS_V1:'
/** 无法写系统剪贴板时的会话内兜底（例如浏览器权限受限） */
export const CLIP_STORE_KEY = 'ah.canvas.clipboard'

export interface ClipboardPayloadItem {
  id: string
  type: string
  refId: string | null
  x: number
  y: number
  w: number
  h: number
}

export interface ClipboardPayload {
  kind: 'canvas'
  v: 1
  sourceProjectId: string
  items: ClipboardPayloadItem[]
}

/** 当前选择的复制载荷：只含节点引用 */
export function buildPayload(
  projectId: string,
  items: CanvasItem[],
  selectedIds: Set<string>
): ClipboardPayload | null {
  if (!projectId || !selectedIds.size) return null
  const chosen = items.filter(it => selectedIds.has(it.id))
  if (!chosen.length) return null
  return {
    kind: 'canvas',
    v: 1,
    sourceProjectId: projectId,
    items: chosen.map(it => ({
      id: it.id, type: it.type, refId: it.refId || null,
      x: it.x, y: it.y, w: it.w, h: it.h
    }))
  }
}

/** 解析剪贴板文本：非本应用格式、版本不符或结构异常时返回 null */
export function parsePayload(raw: string): ClipboardPayload | null {
  if (!raw) return null
  const json = raw.startsWith(CLIP_PREFIX) ? raw.slice(CLIP_PREFIX.length) : raw
  try {
    const data = JSON.parse(json)
    if (!data || data.kind !== 'canvas' || data.v !== 1) return null
    if (typeof data.sourceProjectId !== 'string' || !data.sourceProjectId) return null
    if (!Array.isArray(data.items)) return null
    const items: ClipboardPayloadItem[] = data.items
      .filter((it: any) => it && typeof it.id === 'string' && typeof it.type === 'string')
      .slice(0, 100)
      .map((it: any) => ({
        id: it.id,
        type: it.type,
        refId: typeof it.refId === 'string' ? it.refId : null,
        x: Number(it.x) || 0,
        y: Number(it.y) || 0,
        w: Number(it.w) || 320,
        h: Number(it.h) || 200
      }))
    if (!items.length) return null
    return { kind: 'canvas', v: 1, sourceProjectId: data.sourceProjectId, items }
  } catch {
    return null
  }
}

/** 输入框 / 可编辑区域内不接管复制粘贴，保留原生行为 */
export function isEditableTarget(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null
  if (!el) return false
  if (el.isContentEditable) return true
  return Boolean(el.closest('input, textarea, [contenteditable="true"]'))
}