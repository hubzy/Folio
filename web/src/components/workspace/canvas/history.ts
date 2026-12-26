/**
 * 画布撤销 / 重做：基于「快照 + 差异」的通用历史引擎。
 *
 * 设计取舍：
 * - 快照只保存与用户操作相关的字段（位置、尺寸、文案、样式等），
 *   忽略 updatedAt 等服务端时间戳，避免自动保存产生无意义的撤销记录。
 * - 恢复时按 diff 调用画布 API：多余节点删除、缺失节点重建、变化节点批量更新。
 *   节点重建时服务端会生成新 id，因此通过 idMap 回写历史快照，
 *   保证连续撤销、重做仍然指向正确的对象。
 */
import { canvasApi } from '@/api/resources'
import type { CanvasItemPatch } from '@/api/resources'
import type { CanvasItem, CanvasItemType } from '@/api/types'

export interface CanvasItemSnapshot {
  id: string
  type: CanvasItemType
  refId: string | null
  title: string
  content: string
  x: number
  y: number
  w: number
  h: number
  z: number
  style: CanvasItem['style']
  meta: CanvasItem['meta']
}

export interface CanvasSnapshot {
  items: CanvasItemSnapshot[]
}

export interface RestoreResult {
  items: CanvasItem[]
  /** 重建节点：旧 id → 新 id */
  idMap: Map<string, string>
}

export interface CanvasHistory {
  reset(): void
  /** 记录一次操作前的状态；记录后清空重做栈 */
  record(previous: CanvasSnapshot): void
  /** 取出上一个状态，并把当前状态压入重做栈 */
  takeUndo(current: CanvasSnapshot): CanvasSnapshot | null
  /** 取出重做状态，并把当前状态压回撤销栈 */
  takeRedo(current: CanvasSnapshot): CanvasSnapshot | null
  /** 恢复过程中节点被重建后，同步历史里的 id */
  remap(itemIds: Map<string, string>): void
  readonly undoDepth: number
  readonly redoDepth: number
}

const cloneJson = <T>(value: T): T =>
  (value == null ? value : JSON.parse(JSON.stringify(value)) as T)

function itemKey(item: CanvasItem | CanvasItemSnapshot) {
  return [
    item.type,
    item.refId || '',
    item.title || '',
    item.content || '',
    item.x, item.y, item.w, item.h, item.z,
    JSON.stringify(item.style ?? null),
    JSON.stringify(item.meta ?? null)
  ].join('\u0001')
}

export function snapshotCanvas(items: CanvasItem[]): CanvasSnapshot {
  return {
    items: items.map(item => ({
      id: item.id,
      type: item.type,
      refId: item.refId ?? null,
      title: item.title || '',
      content: item.content || '',
      x: item.x,
      y: item.y,
      w: item.w,
      h: item.h,
      z: item.z,
      style: cloneJson(item.style ?? null),
      meta: cloneJson(item.meta ?? null)
    }))
  }
}

export function snapshotEquals(a: CanvasSnapshot, b: CanvasSnapshot): boolean {
  if (a.items.length !== b.items.length) return false
  const itemsB = new Map(b.items.map(item => [item.id, item]))
  for (const item of a.items) {
    const other = itemsB.get(item.id)
    if (!other || itemKey(item) !== itemKey(other)) return false
  }
  return true
}

/** 只挑出真正变化的字段，减少批量更新体积 */
function itemPatch(current: CanvasItem | CanvasItemSnapshot, target: CanvasItemSnapshot): CanvasItemPatch | null {
  const patch: CanvasItemPatch = {}
  if (current.x !== target.x) patch.x = target.x
  if (current.y !== target.y) patch.y = target.y
  if (current.w !== target.w) patch.w = target.w
  if (current.h !== target.h) patch.h = target.h
  if (current.z !== target.z) patch.z = target.z
  if ((current.title || '') !== target.title) patch.title = target.title
  if ((current.content || '') !== target.content) patch.content = target.content
  if (JSON.stringify(current.style ?? null) !== JSON.stringify(target.style ?? null)) patch.style = target.style
  if (JSON.stringify(current.meta ?? null) !== JSON.stringify(target.meta ?? null)) patch.meta = target.meta
  return Object.keys(patch).length ? patch : null
}

/** 把目标快照应用到服务端与本地数组，返回最新数组与 id 映射 */
export async function applyCanvasSnapshot(
  projectId: string,
  liveItems: CanvasItem[],
  target: CanvasSnapshot
): Promise<RestoreResult> {
  const targetItemIds = new Set(target.items.map(item => item.id))
  const liveItemMap = new Map(liveItems.map(item => [item.id, item]))
  const idMap = new Map<string, string>()

  // 1. 删除目标快照里不存在的节点
  for (const item of liveItems) {
    if (!targetItemIds.has(item.id)) await canvasApi.removeItem(item.id)
  }
  let items = liveItems.filter(item => targetItemIds.has(item.id))

  // 2. 重建目标快照里缺失的节点（典型场景：撤销删除）
  for (const item of target.items) {
    if (liveItemMap.has(item.id)) continue
    const res = await canvasApi.createItem({
      projectId,
      type: item.type,
      refId: item.refId,
      title: item.title,
      content: item.content,
      x: item.x,
      y: item.y,
      w: item.w,
      h: item.h,
      z: item.z,
      style: item.style,
      meta: item.meta
    })
    idMap.set(item.id, res.item.id)
    items.push(res.item)
  }

  // 3. 更新仍然存在的节点：一次批量提交，冲突时不强行覆盖其他协作者
  const updates: Array<CanvasItemPatch & { id: string }> = []
  for (const targetItem of target.items) {
    const current = liveItemMap.get(targetItem.id)
    if (!current) continue
    const patch = itemPatch(current, targetItem)
    if (patch) updates.push({ id: current.id, ...patch })
  }
  if (updates.length) {
    const res = await canvasApi.batch(projectId, updates)
    const byId = new Map(res.items.map(item => [item.id, item]))
    items = items.map(item => byId.get(item.id) || item)
  }

  return { items, idMap }
}

function remapSnapshotInPlace(
  snapshot: CanvasSnapshot,
  itemIds: Map<string, string>
) {
  for (const item of snapshot.items) {
    item.id = itemIds.get(item.id) || item.id
  }
}

/** 固定容量的快照历史栈 */
export function createCanvasHistory(limit = 80): CanvasHistory {
  const undoStack: CanvasSnapshot[] = []
  const redoStack: CanvasSnapshot[] = []

  const push = (stack: CanvasSnapshot[], snapshot: CanvasSnapshot) => {
    stack.push(snapshot)
    if (stack.length > limit) stack.shift()
  }

  return {
    reset() {
      undoStack.length = 0
      redoStack.length = 0
    },
    record(previous) {
      push(undoStack, previous)
      redoStack.length = 0
    },
    takeUndo(current) {
      const target = undoStack.pop()
      if (!target) return null
      push(redoStack, current)
      return target
    },
    takeRedo(current) {
      const target = redoStack.pop()
      if (!target) return null
      push(undoStack, current)
      return target
    },
    remap(itemIds) {
      if (!itemIds.size) return
      for (const snapshot of [...undoStack, ...redoStack]) {
        remapSnapshotInPlace(snapshot, itemIds)
      }
    },
    get undoDepth() {
      return undoStack.length
    },
    get redoDepth() {
      return redoStack.length
    }
  }
}