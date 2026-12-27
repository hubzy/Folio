#!/usr/bin/env electron
/**
 * Folio 桌面客户端主进程 —— 浏览器式多标签，WebContentsView 实现。
 *
 * 设计要点：
 *   - 启动时检测 127.0.0.1:5288 是否已有 folio server，没有则自动拉起 server.mjs，
 *     客户端退出时回收自己拉起的进程（外部启动的不动）。
 *   - 顶部标签栏是一个**独立的 WebContentsView**（chrome 视图），业务页面视图
 *     从 y = TABBAR_HEIGHT 开始布局，两者在几何上互不重叠，
 *     因此标签栏永远不会遮挡页面内容（模态框、抽屉、右键菜单等 position:fixed
 *     元素也一并解决——它们的视口起点就在标签栏下方）。
 *   - 每个标签是一个 WebContentsView，切换/关闭只切可见性，不重建页面，避免串页。
 *   - 标签标题来自 Electron 原生 page-title-updated 事件，不做 DOM 轮询。
 *   - 前进/后退状态来自 Chromium 的 Navigation API（getActiveIndex/getAllEntries），
 *     动作走页面自身的 session history（history.back/forward）。
 *   - 页面内 window.open：folio 本机地址一律开新标签；外部 http(s) 交系统浏览器。
 *   - UA 带 FolioHost/2.0 标识，前端 host.ts 的 isDesktopHost() 据此识别。
 *
 * 目录约定（开发态）：本文件位于 <repo>/packaging/electron/，仓库根为 ../..。
 * 打包态：main.js 在 app.asar 根，server.mjs 以 asarUnpack 释放到 app.asar.unpacked。
 */
const { app, BrowserWindow, WebContentsView, ipcMain, shell, Menu, nativeImage, powerSaveBlocker } = require('electron')
const path = require('node:path')
const fs = require('node:fs')
const os = require('node:os')
const net = require('node:net')
const http = require('node:http')
const { spawn } = require('node:child_process')

/** 顶部标签栏高度（px）。页面视图从该高度开始，标签栏与内容永不重叠 */
const TABBAR_HEIGHT = 40

// ---------------------------------------------------------------- 路径解析
function resolveRepoRoot() {
  // 开发态：<repo>/packaging/electron/main.js -> <repo>
  const devRoot = path.resolve(__dirname, '..', '..')
  if (fs.existsSync(path.join(devRoot, 'server.mjs'))) return devRoot
  // 打包态：找不到仓库根，回退到可执行文件所在目录
  return path.dirname(app.getPath('exe'))
}

const DEV_REPO_ROOT = resolveRepoRoot()
/**
 * 客户端专用端口：与开发态浏览器（默认 5288）隔离。
 * 开发测试与打包客户端同时跑时不再互相抢端口、也不会让客户端误复用开发服务
 * （复用会让客户端读到开发版前端与服务端版本）。
 */
const DEFAULT_PORT = 5289
/** 端口被其他程序占用时向后顺延的范围 */
const PORT_SPAN = 8
let PORT = Number(process.env.FOLIO_PORT || DEFAULT_PORT)
/** 当前服务地址（端口可能因回退而变化，这里用函数而不是常量） */
const appUrl = () => `http://127.0.0.1:${PORT}`
const UA_SUFFIX = 'FolioHost/2.0'

/** 诊断追踪：仅 FOLIO_TRACE_TABS=1 时输出，正常启动零开销 */
const TRACE = Boolean(process.env.FOLIO_TRACE_TABS)
function trace(tag, detail) {
  if (!TRACE) return
  const ts = new Date().toISOString().slice(11, 23)
  const extra = detail === undefined ? '' : ' ' + (typeof detail === 'string' ? detail : JSON.stringify(detail))
  console.log(`[folio:trace ${ts}] ${tag}${extra}`)
}

/** server.mjs 及其依赖所在目录（打包后是 asar 解包路径，需用文件系统路径运行） */
function serverRuntimeDir() {
  if (fs.existsSync(path.join(DEV_REPO_ROOT, 'server.mjs'))) return DEV_REPO_ROOT
  // 打包态：server 文件被 asarUnpack 到 app.asar.unpacked/runtime/
  // __dirname 在 asar 内（…/Folio.app/Contents/Resources/app.asar），替换成解包目录即得
  const unpacked = __dirname
    .split(`${path.sep}app.asar`)
    .join(`${path.sep}app.asar.unpacked${path.sep}runtime`)
  if (fs.existsSync(path.join(unpacked, 'server.mjs'))) return unpacked
  // 再兜底：exe 上两级是 .app/Contents，Resources 在同级
  const resources = path.resolve(path.dirname(app.getPath('exe')), '..', 'Resources')
  const fromExe = path.join(resources, 'app.asar.unpacked', 'runtime')
  if (fs.existsSync(path.join(fromExe, 'server.mjs'))) return fromExe
  return unpacked
}

function isFolioUrl(raw) {
  try {
    const u = new URL(raw)
    return ['127.0.0.1', 'localhost', '[::1]'].includes(u.hostname) && Number(u.port || 80) === PORT
  } catch {
    return false
  }
}

// ---------------------------------------------------------------- server 生命周期
let childServer = null
let serverReady = false
let lastServerError = ''

function probeServer(timeoutMs = 800, port = PORT) {
  return new Promise((resolve) => {
    const req = http.get(`http://127.0.0.1:${port}/api/health`, { timeout: timeoutMs }, (res) => {
      let body = ''
      res.on('data', (c) => { body += c })
      res.on('end', () => {
        try {
          const data = JSON.parse(body)
          resolve(Boolean(data && data.ok && data.app === 'folio-workbench'))
        } catch { resolve(false) }
      })
    })
    req.on('timeout', () => { req.destroy(); resolve(false) })
    req.on('error', () => resolve(false))
  })
}

function portOccupied(port = PORT) {
  return new Promise((resolve) => {
    const probe = net.connect({ host: '127.0.0.1', port })
    probe.once('connect', () => { probe.destroy(); resolve(true) })
    probe.once('error', () => resolve(false))
  })
}

/** 从 from 开始向后找一个空闲端口 */
async function findFreePort(from) {
  for (let p = from; p < from + PORT_SPAN; p++) {
    if (!(await portOccupied(p))) return p
  }
  return 0
}

/**
 * 选定本次运行要用的服务端口：
 *   1. 端口上已经是 folio 服务 → 直接复用（多开客户端共用一份数据，避免双进程抢同一个库）
 *   2. 端口空闲 → 用它
 *   3. 端口被其他程序占用 → 向后顺延找一个空闲端口
 */
async function resolvePort() {
  if (await probeServer(400)) {
    console.log(`[folio] 复用已在 ${PORT} 运行的 Folio 服务`)
    return { port: PORT, reuse: true }
  }
  if (await portOccupied()) {
    const next = await findFreePort(PORT + 1)
    if (!next) {
      lastServerError = `端口 ${PORT} ~ ${PORT + PORT_SPAN - 1} 均被占用，无法启动 Folio 本地服务。`
      console.error(`[folio] ${lastServerError}`)
      return { port: 0, reuse: false }
    }
    console.log(`[folio] 端口 ${PORT} 被其他程序占用，改用 ${next}`)
    return { port: next, reuse: false }
  }
  return { port: PORT, reuse: false }
}

async function ensureServer() {
  const picked = await resolvePort()
  if (!picked.port) {
    serverReady = false
    return false
  }
  PORT = picked.port
  if (picked.reuse) {
    serverReady = true
    lastServerError = ''
    return true
  }
  const root = serverRuntimeDir()
  const serverEntry = path.join(root, 'server.mjs')
  if (!fs.existsSync(serverEntry)) {
    lastServerError = `找不到服务端入口：${serverEntry}`
    console.error(`[folio] ${lastServerError}`)
    serverReady = false
    return false
  }
  const node = nodeForServer()
  if (!node) {
    lastServerError = '未找到支持 node:sqlite 的 Node.js（需 22.5+）。请安装 Node 22+，或设置环境变量 FOLIO_NODE_BIN 指向 node 可执行文件后重启客户端。'
    console.error(`[folio] ${lastServerError}`)
    serverReady = false
    return false
  }
  console.log(`[folio] 使用 Node：${node.bin}`)
  const env = { ...process.env }
  if (node.envAsNode) env.ELECTRON_RUN_AS_NODE = '1'
  else delete env.ELECTRON_RUN_AS_NODE
  childServer = spawn(node.bin, [...node.args, serverEntry, '--port', String(PORT), '--host', '127.0.0.1'], {
    cwd: root,
    stdio: ['ignore', 'pipe', 'pipe'],
    env
  })
  childServer.stdout.on('data', (d) => process.stdout.write(`[server] ${d}`))
  childServer.stderr.on('data', (d) => process.stderr.write(`[server!] ${d}`))
  childServer.on('exit', (code) => {
    console.warn(`[folio] 自动拉起的 server 退出，code=${code}`)
    childServer = null
    serverReady = false
  })
  const deadline = Date.now() + 15000
  while (Date.now() < deadline) {
    if (childServer === null) break
    if (await probeServer(400)) {
      serverReady = true
      lastServerError = ''
      return true
    }
    await new Promise((r) => setTimeout(r, 200))
  }
  lastServerError = `本地服务在 15 秒内未就绪（Node：${node.bin}），请查看日志或重启客户端。`
  console.warn(`[folio] ${lastServerError}`)
  serverReady = false
  return false
}

/** server 不可用时显示明确诊断，避免整窗纯白屏 */
function errorPageUrl(reason) {
  const safe = String(reason || '本地服务未能启动').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]))
  const html = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>Folio 启动失败</title>
<style>body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#f4f6f5;color:#17242b;font:14px/1.7 -apple-system,"PingFang SC",sans-serif}
.card{max-width:520px;margin:0 auto;padding:32px 36px;background:#fff;border:1px solid #dde3e6;border-radius:14px;box-shadow:0 8px 30px rgba(23,36,43,.06)}
h1{margin:0 0 12px;font-size:20px}p{margin:0 0 12px;color:#5d6f76}.reason{padding:12px 14px;background:#f6f8f9;border-radius:8px;color:#37464d;word-break:break-all}
button{margin-top:14px;padding:8px 18px;border:none;border-radius:7px;background:#1c3d4a;color:#fff;font-size:13px;cursor:pointer}button:hover{background:#122a34}</style></head>
<body><div class="card"><h1>Folio 本地服务未能启动</h1><p>页面无法加载，请先处理以下问题，然后重试：</p><div class="reason">${safe}</div>
<button onclick="this.disabled=true;this.textContent='正在重试…';window.folioHost&&window.folioHost.retryServer()">重试启动</button></div></body></html>`
  return 'data:text/html;charset=utf-8,' + encodeURIComponent(html)
}

/**
 * 挑选拉起 server 的 Node 可执行文件：
 * folio server 依赖 node:sqlite（Node >= 22.5）。开发态优先用系统 node；
 * 找不到合格 node 时退回 Electron 自带 Node 并解锁 node:sqlite
 * （Electron 33 提供 process._validateBuiltinModule 钩子）。
 */
function nodeHasSqlite(bin) {
  try {
    const r = require('node:child_process').spawnSync(
      bin,
      ['-e', 'import("node:sqlite").then(()=>process.exit(0)).catch(()=>process.exit(1))'],
      { encoding: 'utf8', timeout: 5000, env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' } }
    )
    return r.status === 0
  } catch {
    return false
  }
}

/**
 * 返回 { bin, args, envAsNode }：
 * - 系统 node >= 22.5：直接跑
 * - 都没有：打包态给出明确报错提示（Electron 20 无法解锁 node:sqlite）
 */
function versionKey(s) {
  return String(s).replace(/^v/i, '').split(/[.-]/).map((n) => parseInt(n, 10) || 0)
}

function compareVersionDesc(a, b) {
  const x = versionKey(a)
  const y = versionKey(b)
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const d = (y[i] || 0) - (x[i] || 0)
    if (d) return d
  }
  return 0
}

function nodeForServer() {
  const candidates = []
  const push = (p) => { if (p && !candidates.includes(p)) candidates.push(p) }
  const home = process.env.HOME || os.homedir()
  if (process.env.FOLIO_NODE_BIN) push(process.env.FOLIO_NODE_BIN)
  push('/opt/homebrew/bin/node')
  push('/usr/local/bin/node')
  push('/usr/bin/node')

  // Finder 直接双击打开的 GUI 应用 PATH 极短（通常只有 /usr/bin:/bin），
  // command -v node 找不到 nvm/fnm/volta 等用户级 Node；显式扫描安装目录，版本从新到旧。
  const managers = [
    [path.join(home, '.nvm/versions/node'), 'bin/node'],
    [path.join(home, '.local/share/fnm/node-versions'), 'installation/bin/node'],
    [path.join(home, '.volta/tools/image/node'), 'bin/node'],
    [path.join(home, '.asdf/installs/nodejs'), 'bin/node'],
    [path.join(home, '.local/share/mise/installs/nodejs'), 'bin/node']
  ]
  for (const [dir, sub] of managers) {
    try {
      for (const entry of fs.readdirSync(dir).sort(compareVersionDesc)) {
        push(path.join(dir, entry, sub))
      }
    } catch { /* 未安装该管理器 */ }
  }
  push(path.join(home, '.local/bin/node'))
  // PATH 里的 node（仅当不是 Electron 自身）
  try {
    const which = require('node:child_process').spawnSync('sh', ['-c', 'command -v node'], { encoding: 'utf8', timeout: 3000 })
    const p = (which.stdout || '').trim()
    if (p && p !== process.execPath) push(p)
  } catch { /* ignore */ }

  for (const cand of candidates) {
    if (fs.existsSync(cand) && nodeHasSqlite(cand)) return { bin: cand, args: [], envAsNode: false }
  }
  return null
}

function stopChildServer() {
  if (childServer && childServer.exitCode === null) {
    try { childServer.kill('SIGTERM') } catch { /* ignore */ }
  }
  childServer = null
}

// ---------------------------------------------------------------- 标签管理
/**
 * 每个标签：
 * @type {Array<{id:number, view:WebContentsView, title:string, url:string,
 *               canGoBack:boolean, canGoForward:boolean}>}
 */
let tabs = []
let tabSeq = 0
let activeTabId = null
let mainWindow = null
/** 顶部标签栏（独立 WebContentsView），全局唯一 */
let chromeView = null
/** 最近关闭的标签 URL 栈，供 ⌘⇧T 重开（保留最近 20 条） */
let closedUrls = []
let appMenu = null

function activeTab() {
  return tabs.find((t) => t.id === activeTabId)
}

// ---------------------------------------------------------------- chrome 视图（顶部标签栏）
/**
 * 创建顶部标签栏视图。
 *
 * 它与业务页面视图是**两个独立**的 WebContentsView：
 *   - 标签栏占 y ∈ [0, TABBAR_HEIGHT)
 *   - 页面视图占 y ∈ [TABBAR_HEIGHT, windowHeight)
 * 两者几何上不重叠，标签栏在结构上就不可能遮挡页面内容。
 */
function createChromeView() {
  const view = new WebContentsView({
    backgroundColor: '#eceff1',
    webPreferences: {
      preload: path.join(__dirname, 'chrome-preload.js'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false
    }
  })
  mainWindow.contentView.addChildView(view)
  view.webContents.loadFile(path.join(__dirname, 'chrome.html'))

  view.webContents.on('did-finish-load', () => {
    // 标签栏 DOM 就绪后补推一次初始状态（早于此的推送会丢失）
    pushChromeState()
  })
  // 标签栏获得焦点时，⌘1~⌘9 / Ctrl+Tab 等快捷键同样要生效
  view.webContents.on('before-input-event', (event, input) => {
    if (dispatchTabShortcut(input)) event.preventDefault()
  })
  return view
}

// ---------------------------------------------------------------- 布局
/**
 * 重新计算所有视图的 bounds。
 *
 * 关键点：页面视图从 TABBAR_HEIGHT 开始，而不是「整屏铺满 + 标签栏浮在上面」。
 * 这样页面里的 position:fixed 元素（模态框遮罩、抽屉、右键菜单）的视口起点
 * 天然就在标签栏下方，不会被盖住。
 */
function layoutViews() {
  trace('layoutViews', { active: activeTabId, tabs: tabs.map((t) => t.id) })
  if (!mainWindow || mainWindow.isDestroyed()) return
  const [width, height] = mainWindow.getContentSize()
  const contentHeight = Math.max(0, height - TABBAR_HEIGHT)

  if (chromeView && !chromeView.webContents.isDestroyed()) {
    chromeView.setBounds({ x: 0, y: 0, width, height: TABBAR_HEIGHT })
  }
  for (const t of tabs) {
    // 所有视图都维持完整 bounds：隐藏标签重新显示时不会先以 0×0 白屏一帧
    t.view.setBounds({ x: 0, y: TABBAR_HEIGHT, width, height: contentHeight })
    t.view.setVisible(t.id === activeTabId)
  }
}

/** 把键盘焦点交还当前激活的页面视图（点完标签栏后要能直接在页面里输入） */
function focusPage() {
  const t = activeTab()
  if (!t || !mainWindow || mainWindow.isDestroyed()) return
  try {
    mainWindow.focus()
    t.view.webContents.focus()
  } catch { /* ignore */ }
}

/** 切换视图后强制一次重排/重绘，避免切回后界面定格 */
function focusActiveView() {
  if (!mainWindow || mainWindow.isDestroyed() || !mainWindow.isVisible()) return
  const active = activeTab()
  if (!active || active.view.webContents.isDestroyed()) return
  try {
    mainWindow.focus()
    active.view.webContents.focus()
    // WebContentsView 隐藏/显示（尤其关闭相邻标签后）偶发停在旧帧；
    // 派发 resize 促使页面与合成器重新布局，消除「页面卡住/点不动」的观感。
    active.view.webContents.executeJavaScript('window.dispatchEvent(new Event("resize"))').catch(() => {})
  } catch { /* ignore */ }
}

// ---------------------------------------------------------------- 标签栏状态
function chromeState() {
  const active = activeTab()
  return {
    // 首个标签为固定首页标签：常驻、不显示关闭按钮、不可关闭
    tabs: tabs.map((t, i) => ({ id: t.id, title: t.title, url: t.url || '', pinned: i === 0 })),
    activeId: activeTabId,
    canGoBack: Boolean(active && active.canGoBack),
    canGoForward: Boolean(active && active.canGoForward),
    platform: process.platform,
    maximized: Boolean(mainWindow && !mainWindow.isDestroyed() && mainWindow.isMaximized())
  }
}

function pushChromeState() {
  if (!chromeView || chromeView.webContents.isDestroyed()) return
  chromeView.webContents.send('folio:chrome-state', chromeState())
}

// ---------------------------------------------------------------- 前进 / 后退 / 刷新
/**
 * 读取标签当前的前进/后退可用性。
 *
 * 注意：Chromium 的 navigationHistory.canGoBack() 对 SPA（history.pushState）
 * **恒为 false**（Navigation API 只承认同文档条目，文档加载产生的初始条目
 * 不算可回退目标），所以不能用它判断按钮可用性。
 * 但 getActiveIndex() / getAllEntries() 对 SPA 导航是准确的，
 * 用「当前条目下标 > 0」判断可后退、「下标 < 条目总数 - 1」判断可前进。
 */
function navStateOf(tab) {
  const wc = tab.view.webContents
  try {
    const nav = wc.navigationHistory
    const index = nav.getActiveIndex()
    const total = Math.max(nav.getAllEntries().length, index + 1)
    return { canGoBack: index > 0, canGoForward: index < total - 1 }
  } catch {
    return { canGoBack: false, canGoForward: false }
  }
}

/** 导航状态发生变化时刷新（仅在真的变化时才推送，避免无谓的 IPC） */
function refreshNavState(tab) {
  const next = navStateOf(tab)
  if (tab.canGoBack === next.canGoBack && tab.canGoForward === next.canGoForward) return
  tab.canGoBack = next.canGoBack
  tab.canGoForward = next.canGoForward
  pushChromeState()
}

/** 后退：走页面自身的 session history（Electron 的 goBack 对 SPA 会空操作） */
function goBack() {
  const t = activeTab()
  if (!t) return
  if (!navStateOf(t).canGoBack) return
  trace('goBack', { id: t.id })
  t.view.webContents.executeJavaScript('window.history.back()').catch(() => {})
}

/** 前进 */
function goForward() {
  const t = activeTab()
  if (!t) return
  if (!navStateOf(t).canGoForward) return
  trace('goForward', { id: t.id })
  t.view.webContents.executeJavaScript('window.history.forward()').catch(() => {})
}

/** 刷新当前标签 */
function reloadActive() {
  const t = activeTab()
  if (!t) return
  trace('reload', { id: t.id, url: t.url })
  t.view.webContents.reload()
}

/**
 * 菜单「检查更新」：通知当前页面弹出「检查更新」对话框。
 * 检查与展示都在前端完成（@/utils/update），主进程只负责把动作送过去。
 */
function triggerUpdateCheck() {
  const t = activeTab()
  if (!t || t.view.webContents.isDestroyed()) return
  trace('checkUpdate', { id: t.id })
  try {
    t.view.webContents.send('folio:show-update')
  } catch { /* 页面尚未就绪 */ }
}

// ---------------------------------------------------------------- 标签生命周期
function createTab(url, { activate = true } = {}) {
  trace('createTab', { url, tabs: tabs.length })
  const view = new WebContentsView({
    backgroundColor: '#f4f6f5',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false
    }
  })
  if (mainWindow && !mainWindow.isDestroyed()) {
    // 页面视图插到 index 0，chrome 标签栏视图始终留在最上层
    mainWindow.contentView.addChildView(view, 0)
  }
  const wc = view.webContents
  wc.setUserAgent(wc.getUserAgent() + ' ' + UA_SUFFIX)

  const tab = { id: ++tabSeq, view, title: '新标签页', url: '', canGoBack: false, canGoForward: false }
  tabs.push(tab)

  // 标题：Electron 原生事件，无需在页面里轮询 document.title
  wc.on('page-title-updated', (event, title) => {
    // 不让系统窗口标题跟着变（无边框窗口只用于 Dock 提示），由主进程统一设置
    event.preventDefault()
    const next = String(title || '').trim() || '新标签页'
    if (tab.title === next) return
    tab.title = next
    pushChromeState()
    if (tab.id === activeTabId) {
      try { mainWindow && !mainWindow.isDestroyed() && mainWindow.setTitle(next) } catch { /* ignore */ }
    }
  })

  // 导航：整页跳转与页内跳转（SPA pushState）都会触发，刷新前进/后退按钮状态
  wc.on('did-navigate', (_event, navUrl) => onNavigated(tab, navUrl))
  wc.on('did-navigate-in-page', (_event, navUrl) => onNavigated(tab, navUrl))

  if (process.env.FOLIO_DEVTOOLS === '1') {
    wc.on('did-finish-load', () => { try { wc.openDevTools({ mode: 'detach' }) } catch {} })
  }
  wc.on('render-process-gone', (_event, d) => trace('render-process-gone', { id: tab.id, details: d }))
  wc.on('page-favicon-updated', (_event, icons) => {
    if (icons && icons.length && mainWindow && !mainWindow.isDestroyed()) {
      try { mainWindow.setIcon(nativeImage.createFromDataURL(icons[0])) } catch { /* ignore */ }
    }
  })

  // ⌘1~⌘9 / ⌘` / Ctrl+Tab 标签快捷键：macOS 下菜单 accelerator 收不到这类组合，
  // 直接在 webContents 的键盘事件流里分发。
  wc.on('before-input-event', (event, input) => {
    if (dispatchTabShortcut(input)) event.preventDefault()
  })

  // 页面内 window.open：folio 本机地址开新 tab，外链交系统浏览器
  wc.setWindowOpenHandler(({ url: openUrl }) => {
    trace('windowOpen', { from: tab.id, url: openUrl })
    if (isFolioUrl(openUrl)) {
      createTab(openUrl, { activate: true })
    } else if (/^https?:\/\//i.test(openUrl)) {
      shell.openExternal(openUrl)
    }
    return { action: 'deny' }
  })

  // 兜底：真实外链导航也拦下放系统浏览器
  wc.on('will-navigate', (event, navUrl) => {
    if (isFolioUrl(navUrl)) return
    if (/^https?:\/\//i.test(navUrl)) {
      event.preventDefault()
      shell.openExternal(navUrl)
    }
  })

  layoutViews()
  wc.loadURL(url)

  if (activate) {
    activeTabId = tab.id
    layoutViews()
    focusPage()
  }
  pushChromeState()
  refreshAppMenu()
  return tab
}

function onNavigated(tab, navUrl) {
  trace('navigated', { id: tab.id, url: navUrl })
  if (tab.url !== navUrl) {
    tab.url = navUrl
    pushChromeState()
  }
  // 导航事件触发时 Navigation API 可能尚未提交当前条目，
  // 延后一拍再读，保证前进/后退按钮状态准确。
  setImmediate(() => {
    if (tab.view.webContents.isDestroyed()) return
    refreshNavState(tab)
  })
}

function activateTab(id) {
  trace('activateTab', { id, current: activeTabId })
  const tab = tabs.find((t) => t.id === id)
  if (!tab || id === activeTabId) return
  activeTabId = id
  layoutViews()
  pushChromeState()
  refreshAppMenu()
  focusPage()
  try {
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.setTitle(tab.title)
  } catch { /* ignore */ }
}

/** 循环切换标签：dir=1 下一个，dir=-1 上一个（Ctrl+Tab / Ctrl+Shift+Tab） */
function cycleTab(dir) {
  if (tabs.length < 2) return
  const idx = tabs.findIndex((t) => t.id === activeTabId)
  const next = tabs[(idx + dir + tabs.length) % tabs.length]
  if (next) activateTab(next.id)
}

function closeTab(id) {
  const idx = tabs.findIndex((t) => t.id === id)
  trace('closeTab', { id, idx, active: activeTabId, count: tabs.length })
  if (idx === -1) return
  // 首个首页标签固定常驻，忽略一切关闭请求（✕、中键、⌘W）
  if (idx === 0) return
  const [tab] = tabs.splice(idx, 1)
  if (tab.url && isFolioUrl(tab.url)) {
    closedUrls.push(tab.url)
    if (closedUrls.length > 20) closedUrls.shift()
  }
  try {
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.contentView.removeChildView(tab.view)
  } catch { /* ignore */ }
  try { tab.view.webContents.close() } catch { /* ignore */ }

  if (tabs.length === 0) {
    // 关掉最后一个标签 = 新开一个，避免空窗口
    createTab(appUrl(), { activate: true })
    return
  }
  if (activeTabId === id) {
    activeTabId = tabs[Math.min(idx, tabs.length - 1)].id
    layoutViews()
    focusPage()
  }
  pushChromeState()
  refreshAppMenu()
  // 销毁 WebContents 后系统焦点可能落在窗口之外；下一拍再把焦点与重绘交还激活视图，
  // 避免关闭项目标签后回到「所有项目」列表时画面定格、看似卡住
  setImmediate(() => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      layoutViews()
      focusActiveView()
    }
  })
}

/** ⌘⇧T：重开最近关闭的标签（回到关闭前所在的功能页，而非固定首页） */
function reopenClosedTab() {
  const url = closedUrls.pop()
  createTab(url && isFolioUrl(url) ? url : appUrl(), { activate: true })
}

// ---------------------------------------------------------------- 窗口操作
function windowAction(action) {
  if (!mainWindow || mainWindow.isDestroyed()) return
  if (action === 'close') mainWindow.close()
  else if (action === 'minimize') mainWindow.minimize()
  else if (action === 'maximize') {
    if (mainWindow.isMaximized()) mainWindow.unmaximize()
    else mainWindow.maximize()
  }
  pushChromeState()
}

// ---------------------------------------------------------------- 菜单与快捷键
function registerAppMenu() {
  refreshAppMenu()
}

function refreshAppMenu() {
  if (app.isReady() === false) return
  const template = [
    {
      label: app.name,
      submenu: [
        {
          label: '检查更新…',
          accelerator: 'Cmd+U',
          click: () => triggerUpdateCheck()
        },
        { type: 'separator' },
        { role: 'quit', accelerator: 'Cmd+Q' }
      ]
    },
    {
      label: '标签',
      submenu: [
        {
          label: '新建标签页',
          accelerator: 'Cmd+T',
          click: () => createTab(appUrl(), { activate: true })
        },
        {
          label: '关闭标签页',
          accelerator: 'Cmd+W',
          click: () => { const t = activeTab(); if (t) closeTab(t.id) }
        },
        {
          label: '重新打开已关闭的标签页',
          accelerator: 'Cmd+Shift+T',
          enabled: closedUrls.length > 0,
          click: reopenClosedTab
        },
        { type: 'separator' },
        // ⌘1~⌘9：跳到第 N 个标签
        ...Array.from({ length: 9 }, (_, i) => ({
          label: `标签 ${i + 1}`,
          accelerator: `Cmd+${i + 1}`,
          enabled: tabs.length > i,
          click: () => { const t = tabs[i]; if (t) activateTab(t.id) }
        })),
        {
          label: '下一个标签',
          accelerator: 'Ctrl+Tab',
          click: () => cycleTab(1)
        },
        {
          label: '上一个标签',
          accelerator: 'Ctrl+Shift+Tab',
          click: () => cycleTab(-1)
        },
        {
          label: '最后一个标签',
          accelerator: 'Cmd+`',
          click: () => { const t = tabs[tabs.length - 1]; if (t) activateTab(t.id) }
        },
        { type: 'separator' },
        {
          // 后退/前进的可用状态由标签栏按钮呈现；菜单项不做 enabled 动态切换，
          // 避免每次导航都重建菜单导致 macOS 菜单栏闪烁。动作本身有状态守卫。
          label: '后退',
          accelerator: 'Cmd+[',
          click: goBack
        },
        {
          label: '前进',
          accelerator: 'Cmd+]',
          click: goForward
        },
        {
          label: '重新加载',
          accelerator: 'Cmd+R',
          click: reloadActive
        }
      ]
    },
    { role: 'editMenu' },
    { role: 'windowMenu' }
  ]
  appMenu = Menu.buildFromTemplate(template)
  Menu.setApplicationMenu(appMenu)
}

/**
 * 标签快捷键分发（键盘事件入口）。
 * macOS 上 ⌘1~⌘9、Ctrl+Tab 这类组合会被系统/Chromium 抢先处理，
 * 应用菜单 accelerator 收不到，因此每个标签的 webContents 与标签栏视图上
 * 都挂了 before-input-event 直接调用本函数。
 * @param {{type:string}} input Electron before-input-event 的 input
 * @returns {boolean} 是否已消费该按键
 */
function dispatchTabShortcut(input) {
  if (input.type !== 'keyDown') return false
  const cmd = Boolean(input.meta)
  const ctrl = Boolean(input.control)
  const shift = Boolean(input.shift)
  const alt = Boolean(input.option)
  if (cmd && !ctrl && !shift && !alt) {
    // ⌘1~⌘9：跳到第 N 个标签
    const m = /^Digit([1-9])$/.exec(input.code || '')
    if (m) {
      const t = tabs[Number(m[1]) - 1]
      if (t) { activateTab(t.id); return true }
    }
    // ⌘`：跳到最后一个标签
    if (input.code === 'Backquote' && tabs.length) {
      activateTab(tabs[tabs.length - 1].id)
      return true
    }
  }
  if (cmd && shift && !ctrl && !alt && input.code === 'KeyT') {
    reopenClosedTab()
    return true
  }
  if (ctrl && !cmd && !alt && (input.code === 'Tab' || input.key === 'Tab')) {
    // Ctrl+Tab 下一个 / Ctrl+Shift+Tab 上一个
    cycleTab(shift ? -1 : 1)
    return true
  }
  return false
}

// ---------------------------------------------------------------- 标签栏命令（chrome → 主进程）
ipcMain.on('folio:chrome-command', (event, payload) => {
  if (!chromeView || event.sender !== chromeView.webContents) return
  const cmd = payload && payload.cmd
  const arg = payload && payload.arg
  switch (cmd) {
    case 'newTab': createTab(appUrl(), { activate: true }); break
    case 'activateTab': activateTab(Number(arg)); break
    case 'closeTab': closeTab(Number(arg)); break
    case 'goBack': goBack(); break
    case 'goForward': goForward(); break
    case 'reload': reloadActive(); break
    case 'windowAction': windowAction(String(arg)); break
    // 点过标签栏后把键盘焦点交回页面（延后一拍，让本次点击先走完）
    case 'focusPage': setImmediate(() => focusPage()); break
  }
})

// ---------------------------------------------------------------- 页面 → 主进程
ipcMain.on('folio:retry-server', (event) => {
  ensureServer().then((ok) => {
    const wc = event.sender
    if (!wc || wc.isDestroyed()) return
    wc.loadURL(ok ? appUrl() : errorPageUrl(lastServerError))
  })
})

/**
 * 页面自报所属标签（只读）。
 * 标签栏已独立成视图，页面里不再有宿主注入的痕迹，这个接口让自动化验收
 * 能准确判断「哪个页面是当前激活标签」，而不必依赖标题猜测。
 */
ipcMain.handle('folio:tab-info', (event) => {
  const tab = tabs.find((t) => t.view.webContents.id === event.sender.id)
  if (!tab) return null
  return { id: tab.id, active: tab.id === activeTabId, title: tab.title, url: tab.url }
})

/** 整窗截图（仅开启调试端口的验收构建可用），供自动化脚本生成验收截图 */
if (process.env.FOLIO_DEBUG_PORT) {
  ipcMain.handle('folio:capture-window', async () => {
    if (!mainWindow || mainWindow.isDestroyed()) return null
    const image = await mainWindow.capturePage()
    return image.toDataURL()
  })
}

// ---------------------------------------------------------------- 窗口
async function createMainWindow() {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 720,
    minHeight: 480,
    title: 'Folio',
    backgroundColor: '#f4f6f5',
    // 必须 frame:false：macOS 下 titleBarStyle:'hidden'/'hiddenInset' 仍会保留原生标题栏命中区，
    // 会吞掉顶部自绘标签栏的真实鼠标点击（no-drag CSS 也无法覆盖）。
    // 真正无边框后，整条标签栏点击直达 DOM；窗口拖动由标签栏 .drag 的 app-region:drag 承担，
    // 红绿灯由标签栏自绘按钮承担。
    frame: false,
    show: false
  })
  mainWindow.once('ready-to-show', () => {
    if (mainWindow) {
      layoutViews()
      mainWindow.show()
    }
  })
  // 兜底：ready-to-show 依赖首帧，页面 hidden 时可能永不触发导致窗口不显示（白屏死锁）。
  // 1.5 秒后无论首帧到没到，强制 layout + show + focus。
  setTimeout(() => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      layoutViews()
      mainWindow.show()
      mainWindow.focus()
    }
  }, 1500)

  for (const ev of ['focus', 'blur', 'show', 'hide', 'resize', 'maximize', 'unmaximize']) {
    mainWindow.on(ev, () => {
      trace('window:' + ev, { active: activeTabId })
      if (ev === 'resize') {
        layoutViews()
      } else if (ev === 'maximize' || ev === 'unmaximize') {
        layoutViews()
        pushChromeState()
      }
    })
  }
  mainWindow.on('closed', () => {
    // 窗口关闭后所有 WebContentsView 已随窗口销毁；macOS 再点 Dock 重建窗口时
    // 必须清空旧标签状态，否则旧的失效 tab 会残留并阻断新窗口的切换
    for (const t of tabs) {
      try { if (!t.view.webContents.isDestroyed()) t.view.webContents.close() } catch { /* ignore */ }
    }
    try {
      if (chromeView && !chromeView.webContents.isDestroyed()) chromeView.webContents.close()
    } catch { /* ignore */ }
    tabs = []
    activeTabId = null
    chromeView = null
    mainWindow = null
    refreshAppMenu()
  })

  // 标签栏视图先建，随后创建的页面视图统一插到 index 0，保证标签栏在最上层
  chromeView = createChromeView()
  layoutViews()

  createTab(serverReady ? appUrl() : errorPageUrl(lastServerError), { activate: true })
}

// ---------------------------------------------------------------- 生命周期
app.setName('Folio')

// 验收/调试用：FOLIO_DEBUG_PORT 打开远程调试口，供 CDP 驱动多标签测试
if (process.env.FOLIO_DEBUG_PORT) {
  app.commandLine.appendSwitch('remote-debugging-port', process.env.FOLIO_DEBUG_PORT)
}

app.whenReady().then(async () => {
  // 防止 macOS App Nap 在窗口被遮挡/无焦点时饿死 timer 和渲染（白屏/timer 不触发的根因之一）
  try { powerSaveBlocker.start('prevent-app-suspension') } catch { /* ignore */ }
  registerAppMenu()
  await ensureServer()
  await createMainWindow()

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createMainWindow()
  })
})

app.on('window-all-closed', () => {
  // Folio 是单窗口工作台工具：最后一个窗口关闭就整体退出。
  // 不像 macOS 通用应用那样留在后台——残留进程会占着端口、下次启动行为也变得诡异
  // （而且用户从 Dock 再点图标会多出一个空壳进程）。
  app.quit()
})

app.on('before-quit', () => {
  stopChildServer()
})

process.on('exit', () => stopChildServer())
