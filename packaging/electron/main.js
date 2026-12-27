#!/usr/bin/env electron
/**
 * Folio 桌面客户端主进程 —— 浏览器式多标签，WebContentsView 实现。
 *
 * 设计要点：
 *   - 启动时检测 127.0.0.1:5288 是否已有 folio server，没有则自动拉起 server.mjs，
 *     客户端退出时回收自己拉起的进程（外部启动的不动）。
 *   - 每个标签是一个 WebContentsView，attach 到 BrowserWindow 后仅显示激活视图
 *     （bounds 固定为窗口内容区），切换/关闭只切可见性，不重建页面，避免串页。
 *   - 标签栏由本进程注入 tabbar.js 自绘（不改前端源码）；标题跟随各页面 document.title。
 *   - 页面内 window.open：folio 本机地址一律开新 tab；外部 http(s) 交系统浏览器。
 *   - UA 带 FolioHost/2.0 标识，前端 host.ts 的 isDesktopHost() 据此识别。
 *
 * 目录约定（开发态）：本文件位于 <repo>/packaging/electron/，仓库根为 ../..。
 * 打包态：main.js 在 app.asar 根，server.mjs 以 asarUnpack 释放到 app.asar.unpacked。
 */
const { app, BrowserWindow, WebContentsView, ipcMain, shell, Menu, nativeImage, powerSaveBlocker } = require('electron')
const path = require('node:path')
const fs = require('node:fs')
const net = require('node:net')
const http = require('node:http')
const { spawn } = require('node:child_process')

// ---------------------------------------------------------------- 路径解析
function resolveRepoRoot() {
  // 开发态：<repo>/packaging/electron/main.js -> <repo>
  const devRoot = path.resolve(__dirname, '..', '..')
  if (fs.existsSync(path.join(devRoot, 'server.mjs'))) return devRoot
  // 打包态：找不到仓库根，回退到可执行文件所在目录
  return path.dirname(app.getPath('exe'))
}

const DEV_REPO_ROOT = resolveRepoRoot()
const PORT = Number(process.env.FOLIO_PORT || 5288)
const APP_URL = `http://127.0.0.1:${PORT}`
const UA_SUFFIX = 'FolioHost/2.0'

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

function probeServer(timeoutMs = 800) {
  return new Promise((resolve) => {
    const req = http.get(`http://127.0.0.1:${PORT}/api/health`, { timeout: timeoutMs }, (res) => {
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

function portOccupied() {
  return new Promise((resolve) => {
    const probe = net.connect({ host: '127.0.0.1', port: PORT })
    probe.once('connect', () => { probe.destroy(); resolve(true) })
    probe.once('error', () => resolve(false))
  })
}

async function ensureServer() {
  if (await probeServer()) return // 已有 server 在跑，直接用
  if (await portOccupied()) {
    console.warn(`[folio] 端口 ${PORT} 被其他程序占用，无法自动拉起 server`)
    return
  }
  const root = serverRuntimeDir()
  const serverEntry = path.join(root, 'server.mjs')
  if (!fs.existsSync(serverEntry)) {
    console.error(`[folio] 找不到 server.mjs：${serverEntry}`)
    return
  }
  const node = nodeForServer()
  if (!node) {
    console.error('[folio] 未找到带 node:sqlite 的 Node（>=22.5）。请安装 Node 22+，或设置 FOLIO_NODE_BIN 指定。')
    return
  }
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
  })
  const deadline = Date.now() + 15000
  while (Date.now() < deadline) {
    if (childServer === null) return
    if (await probeServer(400)) return
    await new Promise((r) => setTimeout(r, 200))
  }
  console.warn('[folio] 等待 server 启动超时，界面可能不可用')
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
function nodeForServer() {
  const candidates = []
  if (process.env.FOLIO_NODE_BIN) candidates.push(process.env.FOLIO_NODE_BIN)
  candidates.push(
    '/opt/homebrew/bin/node',
    '/usr/local/bin/node',
    '/usr/bin/node'
  )
  // PATH 里的 node（仅当不是 Electron 自身）
  try {
    const which = require('node:child_process').spawnSync('sh', ['-c', 'command -v node'], { encoding: 'utf8', timeout: 3000 })
    const p = (which.stdout || '').trim()
    if (p && p !== process.execPath) candidates.push(p)
  } catch { /* ignore */ }

  for (const cand of candidates) {
    if (nodeHasSqlite(cand)) return { bin: cand, args: [], envAsNode: false }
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
/** @type {Array<{id:number, view:WebContentsView, title:string, url:string}>} */
let tabs = []
let tabSeq = 0
let activeTabId = null
let mainWindow = null

function tabbarScript() {
  return fs.readFileSync(path.join(__dirname, 'tabbar.js'), 'utf8')
}

function layoutActiveView() {
  if (!mainWindow || mainWindow.isDestroyed()) return
  const [width, height] = mainWindow.getContentSize()
  const active = tabs.find((t) => t.id === activeTabId)
  for (const t of tabs) {
    if (t === active) {
      t.view.setBounds({ x: 0, y: 0, width, height })
      t.view.setVisible(true)
    } else {
      t.view.setVisible(false)
    }
  }
}

function tabState() {
  const active = tabs.find((t) => t.id === activeTabId)
  return {
    tabs: tabs.map((t) => ({ id: t.id, title: t.title, url: t.url || '' })),
    activeId: activeTabId,
    canGoBack: Boolean(active && active.view.webContents.navigationHistory.canGoBack()),
    canGoForward: Boolean(active && active.view.webContents.navigationHistory.canGoForward())
  }
}

function pushTabState() {
  const script = `window.__folioSetTabs && window.__folioSetTabs(${JSON.stringify(tabState())})`
  for (const t of tabs) {
    t.view.webContents
      .executeJavaScript(script)
      .catch(() => { /* 页面尚未就绪，did-finish-load 后会再推 */ })
  }
}

function activeTab() {
  return tabs.find((t) => t.id === activeTabId)
}

function attachTabMessages(tab) {
  const wc = tab.view.webContents
  const onCommand = (_e, payload) => {
    // payload 为字符串或 {cmd, id}
    const cmd = typeof payload === 'string' ? payload : payload && payload.cmd
    switch (cmd) {
      case 'newTab':
        createTab(APP_URL, { activate: true })
        break
      case 'activateTab':
        activateTab(Number(payload.id))
        break
      case 'closeTab':
        closeTab(Number(payload.id))
        break
      case 'goBack':
        if (wc.navigationHistory.canGoBack()) wc.navigationHistory.goBack()
        break
      case 'goForward':
        if (wc.navigationHistory.canGoForward()) wc.navigationHistory.goForward()
        break
    }
  }
  const onTitle = (_e, payload) => {
    const title = String(payload || '').trim() || '新标签页'
    if (tab.title !== title) {
      tab.title = title
      pushTabState()
    }
  }
  const onOpenUrl = (_e, url) => {
    if (typeof url === 'string' && url) createTab(url, { activate: true })
  }
  wc.ipc.on('folio:title', onTitle)
  wc.ipc.on('folio:open-url', onOpenUrl)
  wc.ipc.on('folio:command', onCommand)
  tab.detach = () => {
    try {
      wc.ipc.removeAllListeners('folio:title', onTitle)
      wc.ipc.removeAllListeners('folio:open-url', onOpenUrl)
      wc.ipc.removeAllListeners('folio:command', onCommand)
    } catch { /* ignore */ }
  }
}

function createTab(url, { activate = true } = {}) {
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
    mainWindow.contentView.addChildView(view)
  }
  const wc = view.webContents
  wc.setUserAgent(wc.getUserAgent() + ' ' + UA_SUFFIX)

  const tab = { id: ++tabSeq, view, title: '新标签页', url: '', detach: null }
  attachTabMessages(tab)

  // 标题由注入脚本经 preload 桥上报（page-title-updated 拦截默认行为）
  wc.on('page-title-updated', (e) => e.preventDefault())
  wc.on('did-navigate', (_e, navUrl) => onNavigated(tab, navUrl))
  wc.on('did-navigate-in-page', (_e, navUrl) => onNavigated(tab, navUrl))
  if (process.env.FOLIO_DEVTOOLS === '1') {
    wc.on('did-finish-load', () => { try { wc.openDevTools({ mode: 'detach' }) } catch {} })
  }
  // 消除新开 tab 闪烁：DOM 骨架一就绪（不等资源加载完）立刻注入标签栏 + 预推一次状态。
  // 注入脚本与 did-finish-load 处是幂等的（__folioTabbarInstalled 守卫），重复注入无副作用。
  wc.on('dom-ready', () => {
    wc.executeJavaScript(tabbarScript()).catch(() => {})
    pushTabState()
  })
  wc.on('did-finish-load', () => {
    wc.executeJavaScript(tabbarScript()).catch(() => {})
    pushTabState()
  })
  wc.on('page-favicon-updated', (_e, icons) => {
    if (icons && icons.length && mainWindow && !mainWindow.isDestroyed()) {
      try { mainWindow.setIcon(nativeImage.createFromDataURL(icons[0])) } catch { /* ignore */ }
    }
  })

  // ⌘1~⌘9 / ⌘` / Ctrl+Tab 标签快捷键：macOS 下菜单 accelerator 收不到这类组合，
  // 直接在 webContents 的键盘事件流里分发。
  wc.on('before-input-event', (e, input) => {
    if (dispatchTabShortcut(input)) e.preventDefault()
  })

  // 页面内 window.open：folio 本机地址开新 tab，外链交系统浏览器
  wc.setWindowOpenHandler(({ url: openUrl }) => {
    if (isFolioUrl(openUrl)) {
      createTab(openUrl, { activate: true })
    } else if (/^https?:\/\//i.test(openUrl)) {
      shell.openExternal(openUrl)
    }
    return { action: 'deny' }
  })

  // 兜底：注入失败时 target=_blank 之外的真实外链导航也拦下放系统浏览器
  wc.on('will-navigate', (e, navUrl) => {
    if (isFolioUrl(navUrl)) return
    if (/^https?:\/\//i.test(navUrl)) {
      e.preventDefault()
      shell.openExternal(navUrl)
    }
  })

  tabs.push(tab)
  wc.loadURL(url)

  if (activate) {
    activeTabId = tab.id
    layoutActiveView()
  }
  pushTabState()
  return tab
}

function onNavigated(tab, navUrl) {
  tab.url = navUrl
  // 导航后注入环境被重建，重新注入标签栏
  tab.view.webContents.executeJavaScript(tabbarScript()).catch(() => {})
  pushTabState()
}

function activateTab(id) {
  const tab = tabs.find((t) => t.id === id)
  if (!tab || id === activeTabId) return
  activeTabId = id
  layoutActiveView()
  pushTabState()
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
  if (idx === -1) return
  const [tab] = tabs.splice(idx, 1)
  try { if (tab.detach) tab.detach() } catch { /* ignore */ }
  try { tab.view.webContents.close() } catch { /* ignore */ }

  if (tabs.length === 0) {
    // 关掉最后一个标签 = 新开一个，避免空窗口
    createTab(APP_URL, { activate: true })
    return
  }
  if (activeTabId === id) {
    activeTabId = tabs[Math.min(idx, tabs.length - 1)].id
    layoutActiveView()
  }
  pushTabState()
}

// ---------------------------------------------------------------- 菜单与快捷键
function registerAppMenu() {
  const template = [
    {
      label: app.name,
      submenu: [{ role: 'quit', accelerator: 'Cmd+Q' }]
    },
    {
      label: '标签',
      submenu: [
        {
          label: '新建标签页',
          accelerator: 'Cmd+T',
          click: () => createTab(APP_URL, { activate: true })
        },
        {
          label: '关闭标签页',
          accelerator: 'Cmd+W',
          click: () => { const t = activeTab(); if (t) closeTab(t.id) }
        },
        {
          label: '重新打开已关闭的标签页',
          accelerator: 'Cmd+Shift+T',
          click: () => createTab(APP_URL, { activate: true })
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
          label: '后退',
          accelerator: 'Cmd+[',
          click: () => {
            const t = activeTab()
            if (t && t.view.webContents.navigationHistory.canGoBack()) t.view.webContents.navigationHistory.goBack()
            pushTabState()
          }
        },
        {
          label: '前进',
          accelerator: 'Cmd+]',
          click: () => {
            const t = activeTab()
            if (t && t.view.webContents.navigationHistory.canGoForward()) t.view.webContents.navigationHistory.goForward()
            pushTabState()
          }
        },
        { type: 'separator' },
        {
          label: '重新加载',
          accelerator: 'Cmd+R',
          click: () => { const t = activeTab(); if (t) t.view.webContents.reload() }
        }
      ]
    },
    { role: 'editMenu' },
    { role: 'windowMenu' }
  ]
  const menu = Menu.buildFromTemplate(template)
  Menu.setApplicationMenu(menu)
}

/**
 * 标签快捷键分发（键盘事件入口）。
 * macOS 上 ⌘1~⌘9、Ctrl+Tab 这类组合会被系统/Chromium 抢先处理，
 * 应用菜单 accelerator 收不到，因此每个标签的 webContents 上都挂了
 * before-input-event 直接调用本函数。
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
  if (ctrl && !cmd && !alt && (input.code === 'Tab' || input.key === 'Tab')) {
    // Ctrl+Tab 下一个 / Ctrl+Shift+Tab 上一个
    cycleTab(shift ? -1 : 1)
    return true
  }
  return false
}

async function createMainWindow() {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 720,
    minHeight: 480,
    title: 'Folio',
    backgroundColor: '#f4f6f5',
    titleBarStyle: 'hiddenInset',
    show: false
  })
  mainWindow.once('ready-to-show', () => {
    if (mainWindow) {
      layoutActiveView()
      mainWindow.show()
    }
  })
  // 兜底：ready-to-show 依赖首帧，页面 hidden 时可能永不触发导致窗口不显示（白屏死锁）。
  // 1.5 秒后无论首帧到没到，强制 layout + show + focus。
  setTimeout(() => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      layoutActiveView()
      mainWindow.show()
      mainWindow.focus()
    }
  }, 1500)
  mainWindow.on('resize', layoutActiveView)
  mainWindow.on('closed', () => { mainWindow = null })
  createTab(APP_URL, { activate: true })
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
  if (process.platform !== 'darwin') app.quit()
})

app.on('before-quit', () => {
  stopChildServer()
})

process.on('exit', () => stopChildServer())