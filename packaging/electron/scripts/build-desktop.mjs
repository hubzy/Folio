#!/usr/bin/env node
/**
 * 打桌面安装包（macOS dmg / Windows NSIS exe）。
 *
 *   node scripts/build-desktop.mjs --mac   # macOS：arm64 + x64 dmg
 *   node scripts/build-desktop.mjs --win   # Windows：x64 NSIS exe
 *
 * 流程：
 *   1. 清理 ExFAT ._ 伴生文件与旧前端产物（ENOTEMPTY 坑）
 *   2. 重新构建前端 web/dist
 *   3. 同步 server 运行时文件到打包暂存目录（server.mjs + server/ + web/dist）
 *   4. 复制 Folio 品牌图标
 *   5. 调用本地 electron-builder 出包
 *
 * 平台无关的步骤 1~4 两端共用，因此 Windows 构建机直接跑同一个脚本即可，
 * 不再需要「先跑一次 mac 版脚本只为组 runtime」这种绕路做法。
 */
import { spawnSync } from 'node:child_process'
import { rmSync, mkdirSync, cpSync, writeFileSync, readFileSync, existsSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const ELECTRON_DIR = path.resolve(HERE, '..')
const REPO_ROOT = path.resolve(ELECTRON_DIR, '..', '..')

/** --win 走 NSIS，其余默认 macOS */
const TARGET = process.argv.includes('--win') ? 'win' : 'mac'
const IS_WIN = TARGET === 'win'

/**
 * 版本号以仓库根 package.json 为唯一来源。
 * 根版本决定：electron-builder 的产物名（install-<ver>.dmg）与打包态服务端自报的版本，
 * 两者必须一致，否则「客户端认为有新版」与「实际安装包文件名」会对不上。
 */
function syncVersion() {
  const rootPkgPath = path.join(REPO_ROOT, 'package.json')
  const electronPkgPath = path.join(ELECTRON_DIR, 'package.json')
  const rootPkg = JSON.parse(readFileSync(rootPkgPath, 'utf8'))
  const version = String(rootPkg.version || '0.0.0')

  const electronPkg = JSON.parse(readFileSync(electronPkgPath, 'utf8'))
  if (electronPkg.version !== version) {
    electronPkg.version = version
    writeFileSync(electronPkgPath, JSON.stringify(electronPkg, null, 2) + '\n')
    console.log(`  · packaging/electron 版本同步为 ${version}`)
  }
  return version
}

function run(cmd, args, opts = {}) {
  console.log(`> ${cmd} ${args.join(' ')}`)
  const r = spawnSync(cmd, args, { cwd: REPO_ROOT, stdio: 'inherit', ...opts })
  if (r.status !== 0) process.exit(r.status ?? 1)
}

/** 清理 ExFAT 卷上的 ._ AppleDouble 伴生文件（仅 macOS 有 /usr/bin/find） */
function cleanExfatMeta(target) {
  if (process.platform !== 'darwin') return
  spawnSync('/usr/bin/find', [target, '-name', '._*', '-delete'], { stdio: 'inherit' })
}

/** 前置检查：electron-builder 必须已装在 packaging/electron 下 */
function preflight() {
  const builderBin = path.join(
    ELECTRON_DIR,
    'node_modules',
    '.bin',
    IS_WIN ? 'electron-builder.cmd' : 'electron-builder'
  )
  if (!existsSync(builderBin)) {
    console.error(`[build] 缺少 electron-builder：${builderBin}`)
    console.error('[build] 请先执行：cd packaging/electron && npm install')
    process.exit(1)
  }
  return builderBin
}

// 1. 清理
console.log('[1/6] 清理 ExFAT 元数据与旧产物')
cleanExfatMeta(path.join(REPO_ROOT, '.git'))
rmSync(path.join(REPO_ROOT, 'web', 'dist'), { recursive: true, force: true })

// 版本同步：根 package.json 为唯一来源
const APP_VERSION = syncVersion()
console.log(`  · 应用版本 ${APP_VERSION}`)

// 2. 构建前端
console.log('[2/6] 构建前端 web/dist')
run('npm', ['run', 'build'])
if (!existsSync(path.join(REPO_ROOT, 'web', 'dist', 'index.html'))) {
  console.error('web/dist/index.html 不存在，构建失败')
  process.exit(1)
}

// 3. 组装 runtime/：server.mjs + server/ + web/dist，让打包态自包含
//    （package.json 的 files/asarUnpack 都指向 runtime/）
console.log('[3/6] 准备打包资源 runtime/（原地覆盖同步，避免整目录批量删除）')
const runtime = path.join(ELECTRON_DIR, 'runtime')
mkdirSync(runtime, { recursive: true })
cpSync(path.join(REPO_ROOT, 'server.mjs'), path.join(runtime, 'server.mjs'))
cpSync(path.join(REPO_ROOT, 'server'), path.join(runtime, 'server'), { recursive: true })
cpSync(path.join(REPO_ROOT, 'web', 'dist'), path.join(runtime, 'web', 'dist'), { recursive: true })
// runtime/package.json：server/config.mjs 从这里读 APP_VERSION（更新检查要比对版本号）
// 必须写真实版本号，不能用 0.0.0 占位，否则客户端会一直认为「有新版」
writeFileSync(
  path.join(runtime, 'package.json'),
  JSON.stringify({ name: 'folio-server-runtime', version: APP_VERSION }, null, 2) + '\n'
)
// 图标资源：branding 目录在 server 侧被引用时兜底
if (existsSync(path.join(REPO_ROOT, 'assets', 'branding'))) {
  cpSync(path.join(REPO_ROOT, 'assets', 'branding'), path.join(runtime, 'assets', 'branding'), { recursive: true })
}
cleanExfatMeta(runtime)

// 4. 图标：Folio 品牌图标（深青书页 + 琥珀点），electron-builder 自动转 macOS icns / Windows ico
//    注意：不能用 assets/branding/icon-1024.png，那是旧 AssetHub 品牌图标
console.log('[4/6] 准备应用图标')
const iconSrc = path.join(REPO_ROOT, 'assets', 'branding', 'folio-icon-1024.png')
if (!existsSync(iconSrc)) {
  console.error(`找不到 Folio 图标源文件：${iconSrc}`)
  process.exit(1)
}
cpSync(iconSrc, path.join(ELECTRON_DIR, 'icon.png'))

// 5. 出包
console.log(`[5/6] electron-builder 打包 ${IS_WIN ? 'Windows (NSIS)' : 'macOS (dmg)'}`)
const builderBin = preflight()
run(builderBin, [IS_WIN ? '--win' : '--mac'], { cwd: ELECTRON_DIR, shell: IS_WIN })

// 6. 清理构建产物中的 ._ 文件
console.log('[6/6] 清理构建产物中的 ._ 文件')
cleanExfatMeta(path.join(ELECTRON_DIR, 'release'))
cleanExfatMeta(path.join(ELECTRON_DIR, 'dist'))

const outDir = path.join(ELECTRON_DIR, 'release')
console.log(`\n完成。安装包在 ${outDir}/`)
