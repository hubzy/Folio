#!/usr/bin/env node
/**
 * 打 macOS 安装包（.app + .dmg）。
 *
 * 流程：
 *   1. 清理 ExFAT ._ 伴生文件与旧 dist（ENOTEMPTY 坑）
 *   2. 重新构建前端 web/dist
 *   3. 同步 server 运行时文件到打包暂存目录（server.mjs + server/ + assets + data 目录占位）
 *   4. electron-builder 出 dmg（identity:null 跳过签名）
 *   5. 构建后再次清理 ._ 文件
 */
import { spawnSync } from 'node:child_process'
import { rmSync, mkdirSync, cpSync, writeFileSync, existsSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const ELECTRON_DIR = path.resolve(HERE, '..')
const REPO_ROOT = path.resolve(ELECTRON_DIR, '..', '..')

function run(cmd, args, opts = {}) {
  console.log(`> ${cmd} ${args.join(' ')}`)
  const r = spawnSync(cmd, args, { cwd: REPO_ROOT, stdio: 'inherit', ...opts })
  if (r.status !== 0) process.exit(r.status ?? 1)
}

function cleanExfatMeta(target) {
  // ExFAT 卷：._ AppleDouble 伴生文件会让 vite 构建 ENOTEMPTY、git 报坏引用
  spawnSync('/usr/bin/find', [target, '-name', '._*', '-delete'], { stdio: 'inherit' })
}

// 1. 清理
console.log('[1/5] 清理 ExFAT 元数据与旧产物')
cleanExfatMeta(path.join(REPO_ROOT, '.git'))
rmSync(path.join(REPO_ROOT, 'web', 'dist'), { recursive: true, force: true })

// 2. 构建前端
console.log('[2/5] 构建前端 web/dist')
run('npm', ['run', 'build'])
if (!existsSync(path.join(REPO_ROOT, 'web', 'dist', 'index.html'))) {
  console.error('web/dist/index.html 不存在，构建失败')
  process.exit(1)
}

// 3. 组装 runtime/：server.mjs + server/ + web/dist，让打包态自包含
//    （package.json 的 files/asarUnpack 都指向 runtime/）
console.log('[3/5] 准备打包资源 runtime/（原地覆盖同步，避免整目录批量删除）')
const runtime = path.join(ELECTRON_DIR, 'runtime')
mkdirSync(runtime, { recursive: true })
cpSync(path.join(REPO_ROOT, 'server.mjs'), path.join(runtime, 'server.mjs'))
cpSync(path.join(REPO_ROOT, 'server'), path.join(runtime, 'server'), { recursive: true })
cpSync(path.join(REPO_ROOT, 'web', 'dist'), path.join(runtime, 'web', 'dist'), { recursive: true })
// server/config.mjs 从 APP_DIR/package.json 读版本号：补一份最小占位
writeFileSync(path.join(runtime, 'package.json'), JSON.stringify({ name: 'folio-server-runtime', version: '0.0.0' }, null, 2) + '\n')
// 图标资源：branding 目录在 server 侧被引用时兜底
if (existsSync(path.join(REPO_ROOT, 'assets', 'branding'))) {
  cpSync(path.join(REPO_ROOT, 'assets', 'branding'), path.join(runtime, 'assets', 'branding'), { recursive: true })
}
cleanExfatMeta(runtime)

// 图标：Folio 品牌图标（深青书页 + 琥珀点），electron-builder 自动转 macOS icns / Windows ico
// 注意：不能用 assets/branding/icon-1024.png，那是旧 AssetHub 品牌图标
const iconSrc = path.join(REPO_ROOT, 'assets', 'branding', 'folio-icon-1024.png')
if (!existsSync(iconSrc)) {
  console.error(`找不到 Folio 图标源文件：${iconSrc}`)
  process.exit(1)
}
cpSync(iconSrc, path.join(ELECTRON_DIR, 'icon.png'))

// 4. electron-builder
console.log('[4/5] electron-builder 打包 dmg')
// 不带 --config：electron-builder 会自动读 package.json 里的 "build" 段
run('npx', ['electron-builder', '--mac'], { cwd: ELECTRON_DIR })

// 5. 构建后清理
console.log('[5/5] 清理构建产物中的 ._ 文件')
cleanExfatMeta(path.join(ELECTRON_DIR, 'release'))
cleanExfatMeta(path.join(ELECTRON_DIR, 'dist'))

console.log('\n完成。安装包在 packaging/electron/release/')