import { describe, expect, it } from 'vitest'
import type { CanvasItem } from '@/api/types'
import { createCanvasHistory, snapshotCanvas, snapshotEquals } from '../history'

function item(id: string, patch: Partial<CanvasItem> = {}): CanvasItem {
  return {
    id, type: 'text', refId: null, title: '文字', content: '内容',
    x: 0, y: 0, w: 100, h: 80, z: 1, style: null, meta: null,
    ...patch
  } as unknown as CanvasItem
}

describe('snapshotCanvas / snapshotEquals', () => {
  it('忽略 updatedAt 等服务端时间戳', () => {
    const a = snapshotCanvas([item('i1', { updatedAt: '2026-01-01' } as Partial<CanvasItem>)])
    const b = snapshotCanvas([item('i1', { updatedAt: '2026-02-02' } as Partial<CanvasItem>)])
    expect(snapshotEquals(a, b)).toBe(true)
  })

  it('位置、尺寸、文案变化会被识别', () => {
    const base = snapshotCanvas([item('i1')])
    expect(snapshotEquals(base, snapshotCanvas([item('i1', { x: 12 })]))).toBe(false)
    expect(snapshotEquals(base, snapshotCanvas([item('i1', { w: 101 })]))).toBe(false)
    expect(snapshotEquals(base, snapshotCanvas([item('i1', { content: '改了' })]))).toBe(false)
  })

  it('数量不同不相等', () => {
    const one = snapshotCanvas([item('i1')])
    const two = snapshotCanvas([item('i1'), item('i2')])
    expect(snapshotEquals(one, two)).toBe(false)
  })

  it('样式与 meta 深拷贝，快照不受后续修改影响', () => {
    const source = item('i1', { style: { color: '#000' } as CanvasItem['style'] })
    const snap = snapshotCanvas([source])
    source.style = { color: '#fff' } as CanvasItem['style']
    expect(snap.items[0].style).toEqual({ color: '#000' })
  })
})

describe('createCanvasHistory', () => {
  const s0 = snapshotCanvas([item('i1', { x: 0 })])
  const s1 = snapshotCanvas([item('i1', { x: 10 })])
  const s2 = snapshotCanvas([item('i1', { x: 20 })])

  it('记录后可撤销并进入重做栈', () => {
    const history = createCanvasHistory(10)
    history.record(s0)
    expect(history.undoDepth).toBe(1)
    const target = history.takeUndo(s1)
    expect(target).toBe(s0)
    expect(history.undoDepth).toBe(0)
    expect(history.redoDepth).toBe(1)
    expect(history.takeRedo(s0)).toBe(s1)
    expect(history.redoDepth).toBe(0)
    expect(history.undoDepth).toBe(1)
  })

  it('新操作会清空重做栈', () => {
    const history = createCanvasHistory(10)
    history.record(s0)
    history.takeUndo(s1)
    expect(history.redoDepth).toBe(1)
    history.record(s2)
    expect(history.redoDepth).toBe(0)
  })

  it('超出容量时丢弃最旧的记录', () => {
    const history = createCanvasHistory(2)
    history.record(s0)
    history.record(s1)
    history.record(s2)
    expect(history.undoDepth).toBe(2)
    // 保留最新的两条（s1、s2），最早的 s0 已被丢弃
    expect(history.takeUndo(s2)).toBe(s2)
    expect(history.takeUndo(s1)).toBe(s1)
    expect(history.undoDepth).toBe(0)
  })

  it('reset 清空两个栈', () => {
    const history = createCanvasHistory(10)
    history.record(s0)
    history.takeUndo(s1)
    history.reset()
    expect(history.undoDepth).toBe(0)
    expect(history.redoDepth).toBe(0)
  })

  it('remap 同步历史快照里的节点 id', () => {
    const history = createCanvasHistory(10)
    const before = snapshotCanvas([item('old')])
    history.record(before)
    history.remap(new Map([['old', 'new'], ['other', 'other2']]))
    const target = history.takeUndo(snapshotCanvas([]))
    expect(target?.items[0].id).toBe('new')
  })

  it('空栈取撤销/重做返回 null', () => {
    const history = createCanvasHistory(10)
    expect(history.takeUndo(s0)).toBeNull()
    expect(history.takeRedo(s0)).toBeNull()
  })
})