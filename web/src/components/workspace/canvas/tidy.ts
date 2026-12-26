/**
 * 一键整理（tidy layout）：按节点当前坐标识别"列"与"行"，
 * 再用统一间距从固定留白起点重新排布，最后做防重叠推挤。
 *
 * 只识别用户已经摆好的行列（容差内聚簇），不重新分栏、不改变节点归属的行列。
 * 纯函数模块，不依赖 Vue，坐标为画布世界坐标。
 */

/** 参与整理的矩形：id 用于分组期间稳定引用，w/h 取整后参与排布 */
export interface TidyItem {
  id: string
  x: number
  y: number
  w: number
  h: number
}

export interface TidyOptions {
  /** 相邻节点的水平间距（世界坐标） */
  gap?: number
  /** 识别"同一列"的 x 容差（世界坐标） */
  colTol?: number
  /** 识别"同一行"的 y 容差（世界坐标） */
  rowTol?: number
}

export interface ResolveOverlapsOptions {
  /** 节点之间保留的最小间距（世界坐标） */
  gap?: number
  /** 推挤过程中的最大轮数守卫 */
  maxPasses?: number
}

const DEFAULT_GAP = 90
const DEFAULT_COL_TOL = 40
const DEFAULT_ROW_TOL = 40
const DEFAULT_MAX_PASSES = 100

interface Cluster {
  /** 簇内节点，引用与入参相同的对象（原地修改 x/y） */
  items: TidyItem[]
  /** 本簇聚类的最大键值（x 或 y），用于判断下一个是否仍属于本簇 */
  max: number
}

interface ClusterEntry {
  item: TidyItem
  value: number
}

/**
 * 把已按 value 升序排列的节点按容差聚簇：
 * 与当前簇最大值差值不超过 tol 的并入本簇，否则新开一簇。
 */
function clusterBy(sorted: ClusterEntry[], tol: number): Cluster[] {
  const clusters: Cluster[] = []
  for (const entry of sorted) {
    const last = clusters[clusters.length - 1]
    if (last && entry.value - last.max <= tol) {
      last.items.push(entry.item)
      last.max = entry.value
    } else {
      clusters.push({ items: [entry.item], max: entry.value })
    }
  }
  return clusters
}

interface Grouping {
  columns: Cluster[]
  rows: Cluster[]
  colOf: Map<TidyItem, Cluster>
  rowOf: Map<TidyItem, Cluster>
}

/** 按 x / y 分别聚类出列与行，返回节点 → 簇的映射 */
function groupNodes(items: TidyItem[], opts: TidyOptions): Grouping | null {
  const colTol = opts.colTol ?? DEFAULT_COL_TOL
  const rowTol = opts.rowTol ?? DEFAULT_ROW_TOL
  const colEntries = items
    .map(item => ({ item, value: item.x }))
    .sort((a, b) => a.value - b.value)
  const rowEntries = items
    .map(item => ({ item, value: item.y }))
    .sort((a, b) => a.value - b.value)
  const columns = clusterBy(colEntries, colTol)
  const rows = clusterBy(rowEntries, rowTol)
  if (!columns.length || !rows.length) return null
  const colOf = new Map<TidyItem, Cluster>()
  const rowOf = new Map<TidyItem, Cluster>()
  columns.forEach(cluster => cluster.items.forEach(item => colOf.set(item, cluster)))
  rows.forEach(cluster => cluster.items.forEach(item => rowOf.set(item, cluster)))
  return { columns, rows, colOf, rowOf }
}

/** 节点参与排布时的尺寸：宽高至少 1 并取整，避免小数在反复整理中累积 */
function sizeOf(item: TidyItem): { w: number; h: number } {
  return {
    w: Math.max(1, Math.round(item.w)),
    h: Math.max(1, Math.round(item.h))
  }
}

/**
 * 按簇排布：列宽取该列最宽节点、行高取该行最高节点，
 * 所有列 / 行都从 (gap, gap) 起点用统一 gap 依次累加。
 */
function alignNodes(items: TidyItem[], grouping: Grouping, gap: number) {
  const colX = new Map<Cluster, number>()
  let x = gap
  for (const cluster of grouping.columns) {
    colX.set(cluster, x)
    const widest = Math.max(...cluster.items.map(item => sizeOf(item).w))
    x += widest + gap
  }
  const rowY = new Map<Cluster, number>()
  let y = gap
  for (const cluster of grouping.rows) {
    rowY.set(cluster, y)
    const tallest = Math.max(...cluster.items.map(item => sizeOf(item).h))
    y += tallest + gap
  }
  for (const item of items) {
    const col = grouping.colOf.get(item)
    const row = grouping.rowOf.get(item)
    if (!col || !row) continue
    item.x = Math.round(colX.get(col)!)
    item.y = Math.round(rowY.get(row)!)
  }
}

/**
 * 整理布局：识别行列 → 统一间距对齐 → 用取整后的坐标再识别对齐一次（消除 ±1px 取整误差）。
 * 返回是否实际执行了整理（入参为空时返回 false）。节点会被原地修改。
 */
export function tidyLayout(items: TidyItem[], opts: TidyOptions = {}): boolean {
  if (!items || !items.length) return false
  const gap = opts.gap ?? DEFAULT_GAP
  const first = groupNodes(items, opts)
  if (!first) return false
  alignNodes(items, first, gap)
  // 取整后的坐标重新分组一次：消除 ±1px 的取整残留，保证反复整理幂等。
  const second = groupNodes(items, opts)
  if (!second) return false
  alignNodes(items, second, gap)
  return true
}

/** 把一行节点按 x 顺序检查重叠：过近的向右推开，其余不动 */
function separateRow(items: TidyItem[], gap: number): boolean {
  const row = [...items].sort((a, b) => a.x - b.x)
  let moved = false
  let right: number | null = null
  for (const item of row) {
    const { w } = sizeOf(item)
    // null 不能直接 Math.max：负坐标节点会被当成 0 把整行推走
    if (right != null && item.x < right + gap) {
      const next = Math.round(right + gap)
      if (next !== item.x) {
        item.x = next
        moved = true
      }
    }
    right = right == null ? item.x + w : Math.max(right, item.x + w)
  }
  return moved
}

/** 把行带按 y 顺序检查重叠：压到下一行带时把整带下推 */
function separateBands(items: TidyItem[], gap: number): boolean {
  const bands = new Map<number, TidyItem[]>()
  for (const item of items) {
    const key = Math.round(item.y)
    const bucket = bands.get(key)
    if (bucket) bucket.push(item)
    else bands.set(key, [item])
  }
  const ordered = [...bands.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([y, bucket]) => ({
      y,
      items: bucket,
      bottom: Math.max(...bucket.map(item => item.y + sizeOf(item).h))
    }))
  let moved = false
  for (let i = 1; i < ordered.length; i++) {
    const need = ordered[i - 1].bottom + gap
    if (ordered[i].y >= need) continue
    const dy = Math.round(need - ordered[i].y)
    if (dy <= 0) continue
    ordered[i].items.forEach(item => { item.y += dy })
    ordered[i].y += dy
    ordered[i].bottom += dy
    moved = true
  }
  return moved
}

/**
 * 防重叠：行内重叠按 gap 向右推，行带重叠把下一行整体下推，
 * 循环到坐标不再变化为止（带 maxPasses 守卫）。节点原地修改。
 */
export function resolveOverlaps(items: TidyItem[], opts: ResolveOverlapsOptions = {}): void {
  if (!items || items.length < 2) return
  const gap = opts.gap ?? DEFAULT_GAP
  const maxPasses = opts.maxPasses ?? DEFAULT_MAX_PASSES
  for (let pass = 0; pass < maxPasses; pass++) {
    // 按 y（取整）分行后逐行处理行内重叠
    const rows = new Map<number, TidyItem[]>()
    for (const item of items) {
      const key = Math.round(item.y)
      const bucket = rows.get(key)
      if (bucket) bucket.push(item)
      else rows.set(key, [item])
    }
    let moved = false
    for (const key of [...rows.keys()].sort((a, b) => a - b)) {
      if (separateRow(rows.get(key)!, gap)) moved = true
    }
    // 行内推挤可能改变行的底部边界，再做一次行带级下推
    if (separateBands(items, gap)) moved = true
    if (!moved) return
  }
}