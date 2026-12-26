import { computed, ref } from 'vue'
import type { ComputedRef } from 'vue'
import type { CanvasItem, PageItem } from '@/api/types'
import { canvasApi } from '@/api/resources'

export interface AutoFrame {
  page: PageItem
  left: number
  top: number
  width: number
  height: number
}

/**
 * 画布元素状态：元素/连线列表、可见性、页面映射、内容尺寸与常用持久化。
 * 首次加载、物化与历史重置仍由画布外层编排（loadCanvas），避免与撤销入口耦合。
 */
export function useCanvasItems(options: {
  projectId: () => string | undefined
  canWrite: () => boolean | undefined
  readonly: () => boolean | undefined
  pages: () => PageItem[]
  filtered: () => boolean
  autoFrames: ComputedRef<AutoFrame[]>
  notify: (message: string) => void
  notifyErr: (message: string) => void
  /** 位置批量保存出现冲突时重新加载画布 */
  reload: () => void
}) {
  const items = ref<CanvasItem[]>([])
  const loading = ref(false)
  const materializing = ref(false)
  /** 每个元素的保存节流计时器 */
  const saveTimers = new Map<string, number>()
  /** 图片加载失败的元素：显示占位，支持就地重新上传 */
  const imageErrorIds = ref<Set<string>>(new Set())

  const freeLayout = computed(() => Boolean(options.projectId()) && items.value.length > 0)

  /** 元素可见性：筛选模式下只显示匹配页面的 page 元素，文字/图片始终显示 */
  const visibleItems = computed(() => {
    if (!options.filtered()) return items.value
    const pageIds = new Set(options.pages().map(p => p.id))
    return items.value.filter(it => it.type !== 'page' || (it.refId && pageIds.has(it.refId)))
  })

  const pageMap = computed(() => new Map(options.pages().map(p => [p.id, p])))

  function pageOf(item: CanvasItem): PageItem | undefined {
    return item.refId ? pageMap.value.get(item.refId) : undefined
  }

  /** 某个页面在画布上对应的元素（type=page） */
  function pageItem(pageId: string): CanvasItem | undefined {
    if (!pageId) return undefined
    return items.value.find(it => it.type === 'page' && it.refId === pageId)
  }

  /** 画布内容尺寸：由元素范围决定，留出空白便于拖到边界外 */
  const extent = computed(() => {
    if (!freeLayout.value && !options.autoFrames.value.length) return { w: 1000, h: 600 }
    if (!freeLayout.value) {
      const frames = options.autoFrames.value
      const maxX = Math.max(0, ...frames.map(f => f.left + f.width))
      const maxY = Math.max(0, ...frames.map(f => f.top + f.height))
      return { w: Math.max(1000, maxX + 60), h: Math.max(600, maxY + 60) }
    }
    const maxX = Math.max(0, ...items.value.map(it => it.x + it.w))
    const maxY = Math.max(0, ...items.value.map(it => it.y + it.h))
    return { w: Math.max(1000, maxX + 160), h: Math.max(600, maxY + 160) }
  })

  function queueSave(item: CanvasItem, patch: Record<string, unknown>, delay = 500) {
    const prev = saveTimers.get(item.id)
    if (prev) window.clearTimeout(prev)
    const timer = window.setTimeout(async () => {
      saveTimers.delete(item.id)
      try {
        const res = await canvasApi.patchItem(item.id, { ...patch, expectedUpdatedAt: item.updatedAt })
        item.updatedAt = res.item.updatedAt
      } catch (err) {
        options.notifyErr(`保存失败：${(err as Error).message}`)
      }
    }, delay)
    saveTimers.set(item.id, timer)
  }

  /** 批量保存多选拖动后的位置：一次请求，各自携带乐观锁时间戳 */
  async function saveMovedItems(ids: string[]) {
    const projectId = options.projectId()
    if (!projectId) return
    const payload = ids
      .map(id => {
        const item = items.value.find(i => i.id === id)
        return item ? { id, x: item.x, y: item.y, expectedUpdatedAt: item.updatedAt } : null
      })
      .filter((entry): entry is { id: string; x: number; y: number; expectedUpdatedAt: string } => Boolean(entry))
    if (!payload.length) return
    try {
      const res = await canvasApi.batch(projectId, payload)
      const byId = new Map(res.items.map(item => [item.id, item]))
      for (const entry of payload) {
        const local = items.value.find(i => i.id === entry.id)
        const server = byId.get(entry.id)
        if (local && server) local.updatedAt = server.updatedAt
      }
      if (res.conflicts?.length) {
        options.notify(`${res.conflicts.length} 个节点已被其他操作更新，位置以服务器为准`)
        options.reload()
      }
    } catch (err) {
      options.notifyErr(`保存位置失败：${(err as Error).message}`)
    }
  }

  function onImageError(id: string) {
    if (imageErrorIds.value.has(id)) return
    const next = new Set(imageErrorIds.value)
    next.add(id)
    imageErrorIds.value = next
  }

  return {
    items, loading, materializing, saveTimers, imageErrorIds,
    freeLayout, visibleItems, pageMap, pageOf, pageItem, extent,
    queueSave, saveMovedItems, onImageError
  }
}
