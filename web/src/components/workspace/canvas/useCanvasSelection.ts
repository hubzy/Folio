import { ref } from 'vue'
import type { Ref } from 'vue'
import type { CanvasItem } from '@/api/types'

/**
 * 画布选择状态：多选集合 + 主选中节点 + 选中来源。
 * 只维护数据；框选、拖动、删除等交互仍由画布外层调用这些方法。
 */
export function useCanvasSelection(options: { items: Ref<CanvasItem[]> }) {
  const { items } = options

  /** 多选集合；selectedItemId 仍是主选中节点，供右键菜单和兼容逻辑使用 */
  const selectedIds = ref<Set<string>>(new Set())
  const selectedItemId = ref<string>('')

  /**
   * 选中的来源：canvas = 用户在画布上点/拖选出来的，external = 左侧列表（父组件）驱动的联动高亮。
   * 只有 canvas 来源才允许 Delete / 工具条删除，避免「点一下左侧列表再按退格」误删画布节点。
   */
  const selectionOwner = ref<'canvas' | 'external'>('canvas')

  function isSelected(id: string) {
    return selectedIds.value.has(id)
  }

  /** 只选中一个节点（或清空） */
  function selectOnly(id: string) {
    selectedIds.value = id ? new Set([id]) : new Set()
    selectedItemId.value = id || ''
  }

  function toggleItemSelection(id: string) {
    const next = new Set(selectedIds.value)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    selectedIds.value = next
    selectedItemId.value = next.has(id) ? id : (next.values().next().value as string || '')
  }

  /** Ctrl/⌘+A：全选画布上所有节点 */
  function selectAllItems() {
    const ids = items.value.map(item => item.id)
    selectedIds.value = new Set(ids)
    selectedItemId.value = ids[0] || ''
    selectionOwner.value = 'canvas'
  }

  return {
    selectedIds, selectedItemId, selectionOwner,
    isSelected, selectOnly, toggleItemSelection, selectAllItems
  }
}
