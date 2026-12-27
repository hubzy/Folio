#!/usr/bin/env node
/**
 * 清理旧构建产物。
 *
 *   node scripts/clean.mjs          # 清理中间产物，保留已出包的 dmg/exe
 *   node scripts/clean.mjs --all    # 连同安装包一起清掉
 *
 * 只删可重新生成的产物，不碰源码与用户数据。
 */
import { rmSync, existsSync, readdirSync, statSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const REMOVE_ALL = process.argv.includes('--all')

/** 整目录删除 */
const DIRS = [
  'build',
  'web/dist',
  'packaging/electron/dist',
  'packaging/electron/runtime',
  'packaging/electron/.screenshots',
  'packaging/electron/release/mac',
  'packaging/electron/release/mac-arm64'
]

/** 单文件删除 */
const FILES = [
  'packaging/electron/release/.icon-icns',
  'packaging/electron/release/builder-debug.yml',
  'packaging/electron/release/builder-effective-config.yaml'
]

/** --all 时连安装包一起删 */
const ARTIFACTS = ['packaging/electron/release']

let freed = 0

function sizeOf(target) {
  try {
    const st = statSync(target)
    if (st.isFile()) return st.size
    let total = 0
    for (const entry of readdirSync(target)) {
      total += sizeOf(path.join(target, entry))
    }
    return total
  } catch {
    return 0
  }
}

function rm(target) {
  const abs = path.join(ROOT, target)
  if (!existsSync(abs)) return
  const bytes = sizeOf(abs)
  rmSync(abs, { recursive: true, force: true })
  freed += bytes
  console.log(`  ✓ ${target}（${(bytes / 1048576).toFixed(1)} MB）`)
}

function fmt(bytes) {
  return bytes > 1048576 ? `${(bytes / 1048576).toFixed(1)} MB` : `${(bytes / 1024).toFixed(0)} KB`
}

console.log('==> 清理中间构建产物')
for (const dir of DIRS) rm(dir)
for (const file of FILES) rm(file)

if (REMOVE_ALL) {
  console.log('==> 清理安装包（--all）')
  for (const dir of ARTIFACTS) rm(dir)
} else {
  // 保留 dmg/exe，但清掉 blockmap（只用于自动更新，发布时会重新生成）
  const release = path.join(ROOT, 'packaging/electron/release')
  if (existsSync(release)) {
    for (const entry of readdirSync(release)) {
      if (entry.endsWith('.blockmap')) rm(path.join('packaging/electron/release', entry))
    }
  }
}

// macOS / ExFAT 垃圾文件
console.log('==> 清理 .DS_Store 与 ._ 伴生文件')
let junk = 0
const SKIP = new Set(['node_modules', '.git', '.alma-snapshots'])
function walk(dir, depth = 0) {
  if (depth > 8) return
  let entries = []
  try {
    entries = readdirSync(dir, { withFileTypes: true })
  } catch {
    return
  }
  for (const entry of entries) {
    const abs = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      if (SKIP.has(entry.name)) continue
      walk(abs, depth + 1)
    } else if (entry.name === '.DS_Store' || entry.name.startsWith('._')) {
      try {
        const st = statSync(abs)
        rmSync(abs, { force: true })
        freed += st.size
        junk++
      } catch { /* ignore */ }
    }
  }
}
walk(ROOT)
console.log(`  ✓ 清理 ${junk} 个垃圾文件`)

console.log(`\n完成，共释放 ${fmt(freed)}`)
if (!REMOVE_ALL) {
  console.log('提示：安装包仍在 packaging/electron/release/，加 --all 可一并清理')
}
console.log('提示：前端产物已清理，运行前需重新执行 npm run build')
