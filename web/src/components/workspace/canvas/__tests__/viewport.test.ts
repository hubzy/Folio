import { describe, expect, it } from 'vitest'
import {
  MAX_FIT_ZOOM, MAX_ZOOM, MIN_ZOOM,
  centerOnRect, clampZoom, fitViewport, wheelZoomFactor, zoomAtPoint
} from '../viewport'

describe('clampZoom', () => {
  it('限制在 10%–800% 区间', () => {
    expect(clampZoom(0)).toBe(MIN_ZOOM)
    expect(clampZoom(99)).toBe(MAX_ZOOM)
    expect(clampZoom(1.5)).toBe(1.5)
  })
})

describe('zoomAtPoint', () => {
  it('缩放前后锚点对应的世界坐标保持不变', () => {
    const view = { x: 40, y: 20, z: 1 }
    // 视口 (240, 160) 对应的世界坐标
    const worldX = (240 - view.x) / view.z
    const worldY = (160 - view.y) / view.z
    zoomAtPoint(view, 240, 160, 2)
    expect(view.z).toBe(2)
    expect((240 - view.x) / view.z).toBeCloseTo(worldX)
    expect((160 - view.y) / view.z).toBeCloseTo(worldY)
  })

  it('超出范围时按边界缩放', () => {
    const view = { x: 0, y: 0, z: 1 }
    zoomAtPoint(view, 0, 0, 100)
    expect(view.z).toBe(MAX_ZOOM)
    zoomAtPoint(view, 0, 0, 0.001)
    expect(view.z).toBe(MIN_ZOOM)
  })
})

describe('wheelZoomFactor', () => {
  it('向下滚动缩小，向上滚动放大', () => {
    expect(wheelZoomFactor(100)).toBeLessThan(1)
    expect(wheelZoomFactor(-100)).toBeGreaterThan(1)
    expect(wheelZoomFactor(0)).toBeCloseTo(1)
  })

  it('对称滚动可还原倍率', () => {
    expect(wheelZoomFactor(80) * wheelZoomFactor(-80)).toBeCloseTo(1)
  })
})

describe('fitViewport', () => {
  it('内容居中且不超过最大适应缩放', () => {
    const view = { x: 0, y: 0, z: 1 }
    fitViewport(view, { width: 1000, height: 500 }, { width: 2000, height: 1000 })
    expect(view.z).toBeLessThanOrEqual(MAX_FIT_ZOOM)
    // 水平方向居中
    expect(view.x + (1000 * view.z) / 2).toBeCloseTo(1000)
    expect(view.y + (500 * view.z) / 2).toBeCloseTo(500)
  })

  it('内容超出视口时按边距缩小', () => {
    const view = { x: 0, y: 0, z: 1 }
    fitViewport(view, { width: 4000, height: 2000 }, { width: 1000, height: 600 }, { padding: 50 })
    expect(view.z).toBeCloseTo((1000 - 100) / 4000)
  })
})

describe('centerOnRect', () => {
  it('把目标矩形放到视口中心', () => {
    const view = { x: 0, y: 0, z: 1 }
    centerOnRect(view, { x: 300, y: 200, w: 100, h: 80 }, { width: 800, height: 600 })
    expect((300 + 50) * view.z + view.x).toBeCloseTo(400)
    expect((200 + 40) * view.z + view.y).toBeCloseTo(300)
  })
})
