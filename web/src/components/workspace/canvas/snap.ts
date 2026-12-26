/**
 * 拖动吸附对齐：把当前拖动节点（或多选组包围盒）的边缘 / 中线
 * 与其他节点的边缘 / 中线做比对，阈值内吸附并给出参考线位置。
 *
 * 纯函数模块，不依赖 Vue，坐标统一为画布世界坐标。
 */

/** 矩形包围盒（世界坐标） */
export interface SnapBox {
  x: number
  y: number
  w: number
  h: number
}

export interface SnapResult {
  /** 需要叠加到当前位移上的水平偏移（已应用吸附时非 0） */
  dx: number
  /** 需要叠加到当前位移上的垂直偏移 */
  dy: number
  /** 命中垂直参考线时，参考线的 x 坐标（世界坐标） */
  guideV?: number
  /** 命中水平参考线时，参考线的 y 坐标（世界坐标） */
  guideH?: number
}

/** 拖动吸附的默认阈值（世界坐标，约等于屏幕上 4px @ z=1.5） */
export const SNAP_THRESHOLD = 6

interface Candidate {
  /** 参考线的世界坐标 */
  line: number
  /** 当前拖动矩形上与之比对的特征坐标 */
  edge: number
}

/** 在候选参考线中找阈值内距离最近的一条，返回 [参考线, 偏移]；无命中返回 null */
function nearestWithin(candidates: Candidate[], threshold: number): [number, number] | null {
  let best: [number, number] | null = null
  let bestDist = Infinity
  for (const { line, edge } of candidates) {
    const dist = Math.abs(line - edge)
    if (dist <= threshold && dist < bestDist) {
      best = [line, line - edge]
      bestDist = dist
    }
  }
  return best
}

/** 收集参考矩形每个节点的竖/横参考线：左、右边缘与垂直/水平中线，上下边缘 */
function collectLines(others: SnapBox[], vertical: boolean): number[] {
  const lines: number[] = []
  for (const box of others) {
    if (vertical) {
      lines.push(box.x, box.x + box.w, box.x + box.w / 2)
    } else {
      lines.push(box.y, box.y + box.h, box.y + box.h / 2)
    }
  }
  return lines
}

/**
 * 计算一次拖动的吸附结果：
 * - dragging：当前拖动节点（或多选组包围盒）的原始位置（未加本次位移）
 * - dx / dy：本次拖动的原始位移（世界坐标）
 * - others：其他参考节点（不含被拖动的节点）
 * - threshold：吸附阈值（世界坐标）
 *
 * 先横向后纵向依次判定，命中时把偏移修正到参考线上并记录参考线位置。
 */
export function computeSnap(
  dragging: SnapBox,
  others: SnapBox[],
  threshold: number = SNAP_THRESHOLD,
  dx: number,
  dy: number
): SnapResult {
  const result: SnapResult = { dx, dy }
  if (!others.length) return result

  const left = dragging.x + dx
  const right = left + dragging.w
  const top = dragging.y + dy
  const bottom = top + dragging.h

  // 横向：左/右边缘 + 垂直中线 对齐其他节点的左/右边缘 + 垂直中线
  const vHit = nearestWithin([
    ...collectLines(others, true).map(line => ({ line, edge: left })),
    ...collectLines(others, true).map(line => ({ line, edge: right })),
    ...collectLines(others, true).map(line => ({ line, edge: left + dragging.w / 2 }))
  ], threshold)
  if (vHit) {
    result.dx = dx + vHit[1]
    result.guideV = vHit[0]
  }

  // 纵向：以吸附后的横向位置为准重新取纵向特征（中线随 dx 变化）
  const movedLeft = dragging.x + result.dx
  const movedTop = dragging.y + dy
  const movedBottom = movedTop + dragging.h
  const hHit = nearestWithin([
    ...collectLines(others, false).map(line => ({ line, edge: movedTop })),
    ...collectLines(others, false).map(line => ({ line, edge: movedBottom })),
    ...collectLines(others, false).map(line => ({ line, edge: movedTop + dragging.h / 2 }))
  ], threshold)
  if (hHit) {
    result.dy = dy + hHit[1]
    result.guideH = hHit[0]
  }

  return result
}