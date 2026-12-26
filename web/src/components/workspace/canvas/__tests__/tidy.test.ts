import { describe, expect, it } from 'vitest'
import { resolveOverlaps, tidyLayout } from '../tidy'
import type { TidyItem } from '../tidy'

const GAP = 90
const opts = { gap: GAP, colTol: 40, rowTol: 40 }

function box(id: string, x: number, y: number, w = 100, h = 80): TidyItem {
  return { id, x, y, w, h }
}

describe('tidyLayout', () => {
  it('按 x 容差识别列：容差内的节点归入同一列', () => {
    // A(x=0) 与 B(x=30) 差 30 ≤ 40 → 同一列；C(x=300) 是新列
    const items = [box('a', 0, 0), box('b', 30, 200), box('c', 300, 0)]
    expect(tidyLayout(items, opts)).toBe(true)
    // 同列节点整理后 x 相同
    expect(items[0].x).toBe(items[1].x)
    // 不同列节点错开
    expect(items[2].x).not.toBe(items[0].x)
  })

  it('按 y 容差识别行：容差内的节点归入同一行', () => {
    const items = [box('a', 0, 0), box('b', 200, 20), box('c', 0, 400)]
    expect(tidyLayout(items, opts)).toBe(true)
    expect(items[0].y).toBe(items[1].y)
    expect(items[2].y).not.toBe(items[0].y)
  })

  it('列从 gap 起点开始，列间距为统一 gap，列宽取该列最宽节点', () => {
    // 第一列有宽 200 的节点，第二列宽 100
    const items = [box('wide', 0, 0, 200, 80), box('thin', 300, 0, 100, 80)]
    tidyLayout(items, opts)
    expect(items[0].x).toBe(GAP)
    // 第二列起点 = gap + 第一列最宽 200 + gap
    expect(items[1].x).toBe(GAP + 200 + GAP)
  })

  it('行从 gap 起点开始，行间距为统一 gap，行高取该行最高节点', () => {
    const items = [box('tall', 0, 0, 100, 300), box('short', 0, 500, 100, 80)]
    tidyLayout(items, opts)
    expect(items[0].y).toBe(GAP)
    expect(items[1].y).toBe(GAP + 300 + GAP)
  })

  it('重复整理幂等：坐标不再变化', () => {
    const items = [box('a', 5, 7, 120, 90), box('b', 260, 3, 120, 90), box('c', 12, 320, 120, 90)]
    tidyLayout(items, opts)
    const snapshot = items.map(i => ({ x: i.x, y: i.y }))
    tidyLayout(items, opts)
    expect(items.map(i => ({ x: i.x, y: i.y }))).toEqual(snapshot)
  })

  it('取整不累积误差：小数尺寸的卡片反复整理结果稳定', () => {
    const items = [box('a', 0, 0, 100.6, 80.4), box('b', 300, 0, 100.6, 80.4)]
    tidyLayout(items, opts)
    const snapshot = items.map(i => ({ x: i.x, y: i.y }))
    for (let i = 0; i < 5; i++) tidyLayout(items, opts)
    expect(items.map(i => ({ x: i.x, y: i.y }))).toEqual(snapshot)
    expect(Number.isInteger(snapshot[0].x)).toBe(true)
  })

  it('空数组返回 false 且不抛错', () => {
    expect(tidyLayout([], opts)).toBe(false)
  })
})

describe('resolveOverlaps', () => {
  it('行内重叠：靠右的节点被推到 gap 间距之外', () => {
    // 同一行 y 相同，b 压在 a 上
    const items = [box('a', 0, 0, 100, 80), box('b', 50, 0, 100, 80)]
    resolveOverlaps(items, { gap: GAP })
    // b 应被推到 a 右缘 + gap
    expect(items[1].x).toBe(0 + 100 + GAP)
    // a 不动
    expect(items[0].x).toBe(0)
  })

  it('行带重叠：下一行整体下推到 gap 间距之外', () => {
    // 第一行高 80，第二行 y=100 侵入第一行下方
    const items = [box('a', 0, 0, 100, 80), box('b', 0, 100, 100, 80)]
    resolveOverlaps(items, { gap: GAP })
    expect(items[1].y).toBe(0 + 80 + GAP)
  })

  it('已满足间距的节点不动，返回后坐标稳定', () => {
    const items = [box('a', 0, 0, 100, 80), box('b', 300, 0, 100, 80), box('c', 0, 400, 100, 80)]
    const snapshot = items.map(i => ({ x: i.x, y: i.y }))
    resolveOverlaps(items, { gap: GAP })
    expect(items.map(i => ({ x: i.x, y: i.y }))).toEqual(snapshot)
  })

  it('多个重叠行带级联下推，最终坐标无重叠', () => {
    const items = [
      box('a', 0, 0, 100, 80),
      box('b', 0, 50, 100, 80),
      box('c', 0, 120, 100, 80)
    ]
    resolveOverlaps(items, { gap: GAP })
    // 验证任意两节点垂直间距达到 gap
    const sorted = [...items].sort((p, q) => p.y - q.y)
    for (let i = 1; i < sorted.length; i++) {
      const prevBottom = sorted[i - 1].y + sorted[i - 1].h
      expect(sorted[i].y).toBeGreaterThanOrEqual(prevBottom + GAP - 1)
    }
  })

  it('负坐标节点不会把整行向右推', () => {
    const items = [box('a', -300, 0, 100, 80), box('b', -250, 0, 100, 80)]
    resolveOverlaps(items, { gap: GAP })
    expect(items[0].x).toBe(-300)
    expect(items[1].x).toBe(-300 + 100 + GAP)
  })
})