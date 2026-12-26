import { describe, expect, it } from 'vitest'
import { computeSnap } from '../snap'
import type { SnapBox } from '../snap'

const box = (x: number, y: number, w: number, h: number): SnapBox => ({ x, y, w, h })

describe('computeSnap', () => {
  it('左边缘对齐：距离在阈值内时吸附并给出垂直参考线', () => {
    const dragging = box(0, 0, 100, 80)
    const others = [box(203, 300, 100, 80)]
    // 左边缘 2 → 参考线 203，距离 3 ≤ 6
    const r = computeSnap(dragging, others, 6, 203, 0)
    expect(r.dx).toBe(203)
    expect(r.dy).toBe(0)
    expect(r.guideV).toBe(203)
    expect(r.guideH).toBeUndefined()
  })

  it('右边缘对齐：右缘贴合参考节点右缘', () => {
    const dragging = box(0, 0, 100, 80)
    const others = [box(300, 300, 120, 80)]
    // 右缘 = x + dx + 100，参考右缘 420，设 x+dx = 318 → 距离 2
    const r = computeSnap(dragging, others, 6, 318, 0)
    expect(r.dx).toBe(320)
    expect(r.guideV).toBe(420)
  })

  it('垂直中线对齐：中心线贴合参考节点中心', () => {
    const dragging = box(0, 0, 100, 80)
    const others = [box(300, 300, 200, 80)]
    // 拖动矩形中心 = x + dx + 50，参考中心 400，设 x+dx = 348 → 距离 2
    const r = computeSnap(dragging, others, 6, 348, 0)
    expect(r.dx).toBe(350)
    expect(r.guideV).toBe(400)
  })

  it('水平中线对齐：给出水平参考线', () => {
    const dragging = box(0, 0, 100, 80)
    const others = [box(500, 310, 100, 80)]
    // 拖动中心 y = y+dy+40 距参考中心 350 为 2；但拖动顶边距参考顶边 310 仅 2（更近），
    // 最近的参考线是顶边 → 顶缘贴 310
    const r = computeSnap(dragging, others, 6, 0, 308)
    expect(r.dy).toBe(310)
    expect(r.guideH).toBe(310)
  })

  it('水平中线是最近参考线时命中中线', () => {
    const dragging = box(0, 0, 100, 80)
    // 参考节点顶/底缘距拖动特征都超过阈值，只有中线在阈值内：中心 400，顶边 357 → 距中线 3
    const others = [box(500, 300, 100, 200)]
    const r = computeSnap(dragging, others, 6, 0, 357)
    expect(r.dy).toBe(360)
    expect(r.guideH).toBe(400)
  })

  it('超过阈值不吸附：偏移原样返回、无参考线', () => {
    const dragging = box(0, 0, 100, 80)
    const others = [box(210, 300, 100, 80)]
    // 距离 7 > 6
    const r = computeSnap(dragging, others, 6, 203, 0)
    expect(r.dx).toBe(203)
    expect(r.dy).toBe(0)
    expect(r.guideV).toBeUndefined()
    expect(r.guideH).toBeUndefined()
  })

  it('阈值边界：恰好等于阈值时吸附', () => {
    const dragging = box(0, 0, 100, 80)
    const others = [box(206, 300, 100, 80)]
    // 距离恰好 6 = 阈值
    const r = computeSnap(dragging, others, 6, 200, 0)
    expect(r.dx).toBe(206)
    expect(r.guideV).toBe(206)
  })

  it('无参考节点时偏移原样返回', () => {
    const r = computeSnap(box(0, 0, 100, 80), [], 6, 12, 34)
    expect(r).toEqual({ dx: 12, dy: 34 })
  })

  it('多个候选命中时取最近的一条', () => {
    const dragging = box(0, 0, 100, 80)
    const others = [box(205, 300, 100, 80), box(201, 600, 100, 80)]
    // 距离 2 vs 1，取 201
    const r = computeSnap(dragging, others, 6, 200, 0)
    expect(r.dx).toBe(201)
    expect(r.guideV).toBe(201)
  })

  it('上下边缘对齐：底缘贴合参考节点底缘', () => {
    const dragging = box(0, 0, 100, 80)
    // 参考节点足够高，顶缘/中线离拖动特征都超过阈值，只有底缘在阈值内
    const others = [box(500, 100, 100, 280)]
    // 参考底缘 = 380，拖动底缘 = dy + 80，设 dy = 298 → 距离 2
    const r = computeSnap(dragging, others, 6, 0, 298)
    expect(r.dy).toBe(300)
    expect(r.guideH).toBe(380)
  })
})