export interface DiffRow {
  type: 'context' | 'add' | 'remove'
  text: string
  oldNo?: number
  newNo?: number
}

/** 真正做 LCS 的中间段上限：超过后退化为整段替换，保证不丢行且不爆内存 */
const MAX_DIFF_CELLS = 4_000_000

function splitLines(html: string): string[] {
  return String(html || '').replace(/\r\n?/g, '\n').split('\n')
}

function lcsRows(a: string[], b: string[], offset: number): DiffRow[] {
  const n = a.length
  const m = b.length
  const dp = new Uint32Array((n + 1) * (m + 1))
  const at = (i: number, j: number) => dp[i * (m + 1) + j]
  for (let i = n - 1; i >= 0; i -= 1) {
    for (let j = m - 1; j >= 0; j -= 1) {
      dp[i * (m + 1) + j] = a[i] === b[j]
        ? at(i + 1, j + 1) + 1
        : Math.max(at(i + 1, j), at(i, j + 1))
    }
  }
  const rows: DiffRow[] = []
  let i = 0
  let j = 0
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      rows.push({ type: 'context', text: a[i], oldNo: offset + i + 1, newNo: offset + j + 1 })
      i += 1
      j += 1
    } else if (at(i + 1, j) >= at(i, j + 1)) {
      rows.push({ type: 'remove', text: a[i], oldNo: offset + i + 1 })
      i += 1
    } else {
      rows.push({ type: 'add', text: b[j], newNo: offset + j + 1 })
      j += 1
    }
  }
  while (i < n) { rows.push({ type: 'remove', text: a[i], oldNo: offset + i + 1 }); i += 1 }
  while (j < m) { rows.push({ type: 'add', text: b[j], newNo: offset + j + 1 }); j += 1 }
  return rows
}

/** 轻量逐行 diff：与服务端 /api/pages/:id/diff 使用同一套语义 */
export function lineDiff(fromHtml: string, toHtml: string): DiffRow[] {
  const a = splitLines(fromHtml)
  const b = splitLines(toHtml)
  // 首尾相同部分直接作为上下文，缩小真正需要比较的中段；不再按 2000 行硬截断
  let start = 0
  while (start < a.length && start < b.length && a[start] === b[start]) start += 1
  let endA = a.length
  let endB = b.length
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
    endA -= 1
    endB -= 1
  }

  const rows: DiffRow[] = []
  for (let i = 0; i < start; i += 1) {
    rows.push({ type: 'context', text: a[i], oldNo: i + 1, newNo: i + 1 })
  }
  const midA = a.slice(start, endA)
  const midB = b.slice(start, endB)
  if (midA.length * midB.length > MAX_DIFF_CELLS) {
    // 超大差异退化为整段替换：行号与内容完整，避免 dp 内存爆炸
    midA.forEach((text, i) => rows.push({ type: 'remove', text, oldNo: start + i + 1 }))
    midB.forEach((text, i) => rows.push({ type: 'add', text, newNo: start + i + 1 }))
  } else {
    rows.push(...lcsRows(midA, midB, start))
  }
  for (let i = 0; i < a.length - endA; i += 1) {
    rows.push({ type: 'context', text: a[endA + i], oldNo: endA + i + 1, newNo: endB + i + 1 })
  }
  return rows
}
