/**
 * 画布几何计算：最小尺寸等纯函数。
 *
 * 全部与 DOM 无关，只依赖节点坐标；画布组件负责提供缩放、视口等运行时信息。
 */

/** 各类元素的最小尺寸（世界坐标，避免缩成一条线后点不到） */
export function minSizeOf(type: string): { w: number; h: number } {
  if (type === 'page') return { w: 160, h: 100 }
  if (type === 'text') return { w: 120, h: 48 }
  return { w: 80, h: 60 }
}