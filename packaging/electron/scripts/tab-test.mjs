#!/usr/bin/env node
/**
 * 多标签验收测试：真实启动 Electron 客户端（开远程调试口），通过 CDP 验证
 * 顶部标签栏的新架构与前进/后退/刷新功能。
 *
 * 架构变化（标签栏已从「注入页面」改为「独立 chrome 视图」）：
 *   - chrome 视图：文件 URL 里含 chrome.html，承载标签栏 UI
 *   - 页面视图：URL 以 http://127.0.0.1:5288 开头，承载业务页面
 *   两个 target 互不重叠，验收脚本分别驱动。
 *
 * 关键点：
 *   - 每个标签是独立 WebContents/CDP target，隐藏视图无法产出合成帧，
 *     因此所有页面操作都发给「当前激活标签」对应的 target。
 *   - 激活标签通过页面只读接口 folioHost.tabInfo() 精确判定，不靠标题猜测。
 *
 * 用法：node scripts/tab-test.mjs
 * 沙箱环境可加：FOLIO_ELECTRON_FLAGS='--no-sandbox --disable-gpu'
 */
import { spawn, execSync } from 'node:child_process'
import { mkdirSync, rmSync, writeFileSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import net from 'node:net'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const ELECTRON_DIR = path.resolve(HERE, '..')
const REPO_ROOT = path.resolve(ELECTRON_DIR, '..', '..')
const SHOTS = path.join(ELECTRON_DIR, '.screenshots')
const PORT = Number(process.env.FOLIO_PORT || 5289)
const STEP_TIMEOUT = 10000
/** 顶部标签栏高度（px），与 main.js 的 TABBAR_HEIGHT 保持一致 */
const TABBAR_HEIGHT = 40

const delay = (ms) => new Promise((r) => setTimeout(r, ms))

/** 随机取一个空闲端口做 CDP 调试口：避免上一轮残留进程占用固定端口导致测到旧客户端 */
async function freePort() {
  return new Promise((resolve) => {
    const srv = net.createServer()
    srv.listen(0, '127.0.0.1', () => {
      const port = srv.address().port
      srv.close(() => resolve(port))
    })
  })
}

/**
 * 清掉占用 server 端口的残留进程。
 * 客户端检测到端口已有服务就会直接复用，那份服务可能来自打包 runtime（前端产物是旧的），
 * 于是测到的就不是当前代码。测试必须从「干净的 server」开始。
 */
function killServerOnPort(port) {
  try {
    const out = execSync(`lsof -nP -iTCP:${port} -sTCP:LISTEN -t`, { encoding: 'utf8', timeout: 5000 })
    for (const pid of out.split(/\s+/).filter(Boolean)) {
      try {
        process.kill(Number(pid), 'SIGKILL')
        console.log(`[test] 已清理占用 ${port} 的残留进程 ${pid}`)
      } catch { /* 已退出 */ }
    }
    return out.trim() ? true : false
  } catch {
    return false
  }
}

async function waitHttp(url, timeoutMs, isOk) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url)
      if (isOk(res)) return res
    } catch { /* retry */ }
    await delay(300)
  }
  throw new Error(`等待超时：${url}`)
}

class CdpClient {
  constructor(ws) {
    this.ws = ws
    this.id = 0
    this.pending = new Map()
    ws.onmessage = (ev) => {
      const msg = JSON.parse(ev.data)
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject, timer } = this.pending.get(msg.id)
        clearTimeout(timer)
        this.pending.delete(msg.id)
        msg.error ? reject(new Error(msg.error.message)) : resolve(msg.result)
      }
    }
  }
  send(method, params = {}, timeout = STEP_TIMEOUT) {
    return new Promise((resolve, reject) => {
      const id = ++this.id
      const timer = setTimeout(() => {
        this.pending.delete(id)
        reject(new Error(`CDP 超时：${method}`))
      }, timeout)
      this.pending.set(id, { resolve, reject, timer })
      this.ws.send(JSON.stringify({ id, method, params }))
    })
  }
  async eval(expr, { awaitPromise = false, timeout = STEP_TIMEOUT } = {}) {
    const r = await this.send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise }, timeout)
    if (r.exceptionDetails) {
      throw new Error('页面表达式异常: ' + JSON.stringify(r.exceptionDetails.exception?.description || r.exceptionDetails.text))
    }
    return r.result.value
  }
  close() { try { this.ws.close() } catch { /* ignore */ } }
}

async function connect(url) {
  const ws = new WebSocket(url)
  await new Promise((resolve, reject) => {
    ws.onopen = resolve
    ws.onerror = reject
    setTimeout(() => reject(new Error('CDP 连接超时')), STEP_TIMEOUT)
  })
  return new CdpClient(ws)
}

async function main() {
  rmSync(SHOTS, { recursive: true, force: true })
  mkdirSync(SHOTS, { recursive: true })

  // 默认跑开发态 electron .；设置 FOLIO_ELECTRON_BIN 可直接验收打包产物
  //   FOLIO_ELECTRON_BIN='release/mac-arm64/Folio.app/Contents/MacOS/Folio' npm run test:tabs
  // 必须指向 Electron 真实可执行文件：node_modules/.bin/electron 是包装脚本，
  // kill 只会杀掉包装进程，真实客户端会变成孤儿继续占用调试端口。
  const require = createRequire(import.meta.url)
  const appPath = process.env.FOLIO_ELECTRON_BIN
    ? path.resolve(ELECTRON_DIR, process.env.FOLIO_ELECTRON_BIN)
    : require('electron')
  const extraFlags = process.env.FOLIO_ELECTRON_FLAGS ? process.env.FOLIO_ELECTRON_FLAGS.split(/\s+/).filter(Boolean) : []
  const appArgs = [...extraFlags, ...(process.env.FOLIO_ELECTRON_BIN ? [] : ['.'])]
  const DEBUG_PORT = Number(process.env.FOLIO_DEBUG_PORT || await freePort())
  const childEnv = { ...process.env, ELECTRON_ENABLE_LOGGING: '1', FOLIO_DEBUG_PORT: String(DEBUG_PORT), FOLIO_PORT: String(PORT) }
  delete childEnv.ELECTRON_RUN_AS_NODE
  // 清掉残留 server：否则客户端会复用旧服务（可能来自打包 runtime，前端产物是旧的）
  if (killServerOnPort(PORT)) await delay(800)
  const child = spawn(appPath, appArgs, {
    cwd: ELECTRON_DIR,
    env: childEnv,
    stdio: ['ignore', 'inherit', 'inherit']
  })

  const clients = new Map()
  let failures = 0
  let skipped = 0
  const check = (name, ok, extra = '') => {
    console.log(`${ok ? '✅' : '❌'} ${name}${extra ? ' — ' + extra : ''}`)
    if (!ok) failures++
  }
  const skip = (name, why) => {
    console.log(`⏭️  ${name} — ${why}`)
    skipped++
  }

  try {
    // 等 server + 调试口就绪
    await waitHttp(`http://127.0.0.1:${PORT}/api/health`, 25000, (r) => r.ok)

    // 确认 server 提供的是「当前」前端产物：防止复用旧 server 测到旧代码
    try {
      const distDir = process.env.FOLIO_ELECTRON_BIN
        ? path.join(ELECTRON_DIR, 'runtime', 'web', 'dist')   // 打包态：runtime 快照
        : path.join(REPO_ROOT, 'web', 'dist')                  // 开发态：仓库产物
      const bundleOf = (html) => (html.match(/assets\/index-[A-Za-z0-9_-]+\.js/) || [''])[0]
      const served = bundleOf(await (await fetch(`http://127.0.0.1:${PORT}/`)).text())
      const disk = bundleOf(await readFileSync(path.join(distDir, 'index.html'), 'utf8'))
      if (!served || served !== disk) {
        throw new Error(`server 提供的不是当前前端产物：served=${served} disk=${disk}（请先构建前端/重新打包）`)
      }
    } catch (err) {
      console.error('测试失败：', err.message)
      process.exitCode = 1
      return
    }
    let chromeTarget = null
    const deadline = Date.now() + 25000
    while (!chromeTarget && Date.now() < deadline) {
      const listRes = await fetch(`http://127.0.0.1:${DEBUG_PORT}/json/list`).catch(() => null)
      if (listRes && listRes.ok) {
        const targets = await listRes.json()
        chromeTarget = targets.find((t) => t.url?.includes('chrome.html') && t.webSocketDebuggerUrl)
      }
      if (!chromeTarget) await delay(400)
    }
    if (!chromeTarget) throw new Error('没有找到 chrome 标签栏视图的 CDP target')

    const syncTargets = async () => {
      const res = await fetch(`http://127.0.0.1:${DEBUG_PORT}/json/list`)
      const list = (await res.json()).filter((t) => t.webSocketDebuggerUrl)
      // chrome 视图的 target id 可能随窗口重建变化，每次重新定位
      const found = list.find((t) => t.url?.includes('chrome.html'))
      if (found) chromeTarget = found
      // 及时释放已关闭标签的 CDP 连接，避免后续 evaluate 命中销毁的 target 而超时
      const liveIds = new Set(list.map((t) => t.id))
      for (const [id, c] of clients) {
        if (!liveIds.has(id)) { c.close(); clients.delete(id) }
      }
      for (const t of list) {
        if (!clients.has(t.id)) clients.set(t.id, await connect(t.webSocketDebuggerUrl))
      }
      return list
    }

    /** 标签栏（chrome 视图）的 CDP 客户端 */
    const chromeClient = async () => {
      await syncTargets()
      const c = clients.get(chromeTarget.id)
      if (!c) throw new Error('chrome 视图的 CDP 连接已断开')
      return c
    }

    /** 标签栏（chrome 视图）上的求值 */
    const chromeEval = async (expr, opts = {}) => {
      const c = await chromeClient()
      return c.eval(expr, opts)
    }

    /**
     * 当前激活标签对应的页面 target。
     * 多个标签同时加载 SPA 时渲染进程可能繁忙，CDP 求值会变慢：
     * 这里并行探测所有页面 target，谁先报 active 就用谁（早返回不等齐）。
     */
    const activePage = async () => {
      for (let attempt = 0; attempt < 12; attempt++) {
        const list = await syncTargets()
        const candidates = list.filter((t) => t.url?.startsWith(`http://127.0.0.1:${PORT}`))
        const hit = await new Promise((resolve) => {
          let remaining = candidates.length
          if (!remaining) return resolve(null)
          for (const t of candidates) {
            const c = clients.get(t.id)
            void (async () => {
              try {
                const info = await c.eval('window.folioHost ? window.folioHost.tabInfo() : null', { awaitPromise: true, timeout: 6000 })
                if (info && info.active) return resolve({ client: c, info })
              } catch { /* 页面尚未就绪或正在销毁 */ }
              if (--remaining === 0) resolve(null)
            })()
          }
        })
        if (hit) return hit
        await delay(400)
      }
      throw new Error('找不到当前激活标签的 CDP target')
    }

    const pageEval = async (expr, opts = {}) => {
      const { client } = await activePage()
      return client.eval(expr, opts)
    }

    /** 标签栏自身的状态快照（直接读 chrome 视图的 DOM） */
    const chromeState = () => chromeEval(`(() => {
      const tabs = [...document.querySelectorAll('#tabs .tab')]
      const active = tabs.findIndex(el => el.classList.contains('active'))
      const x = tabs[active] ? tabs[active].querySelector('.x') : null
      return {
        count: tabs.length,
        titles: tabs.map(el => el.querySelector('.t').textContent),
        closable: tabs.map(el => {
          const c = el.querySelector('.x')
          return Boolean(c) && c.style.display !== 'none'
        }),
        active,
        activeTitle: active >= 0 ? tabs[active].querySelector('.t').textContent : null,
        canGoBack: !document.getElementById('btn-back').disabled,
        canGoForward: !document.getElementById('btn-forward').disabled,
        traffic: document.querySelectorAll('.traffic button').length,
        winctl: document.querySelectorAll('.winctl button').length
      }
    })()`)

    /** 截取某个 target 自身的视口（画布页含多个 iframe，合成帧可能慢，重试几次） */
    const captureTarget = async (client) => {
      for (let attempt = 0; attempt < 3; attempt++) {
        try {
          const { data } = await client.send('Page.captureScreenshot', { format: 'png' }, 30000)
          if (data) return data
        } catch (err) {
          if (attempt === 2) throw err
          await delay(1200)
        }
      }
      return ''
    }

    /**
     * 验收截图：标签栏视图与页面视图是两个独立 target，分别截图后在标签栏
     * 视图里用 canvas 纵向拼接，得到与真实窗口一致的整窗图。
     * （无头环境下 win.capturePage() 拿不到合成帧，故不依赖它。）
     */
    const shot = async (name) => {
      try {
        const chromeData = await captureTarget(await chromeClient())
        const { client } = await activePage()
        const pageData = await captureTarget(client)
        let merged = ''
        try {
          merged = await chromeEval(`(async () => {
            const load = (src) => new Promise((res, rej) => {
              const img = new Image()
              img.onload = () => res(img)
              img.onerror = rej
              img.src = src
            })
            const a = await load(${JSON.stringify('data:image/png;base64,' + chromeData)})
            const b = await load(${JSON.stringify('data:image/png;base64,' + pageData)})
            const canvas = document.createElement('canvas')
            canvas.width = Math.max(a.width, b.width)
            canvas.height = a.height + b.height
            const ctx = canvas.getContext('2d')
            ctx.drawImage(a, 0, 0)
            ctx.drawImage(b, 0, a.height)
            return canvas.toDataURL('image/png')
          })()`, { awaitPromise: true, timeout: 20000 })
        } catch { /* 拼接失败则退化为单张页面截图 */ }
        const payload = merged.startsWith('data:image')
          ? merged.split(',')[1]
          : pageData
        if (payload) {
          writeFileSync(path.join(SHOTS, name), Buffer.from(payload, 'base64'))
          console.log(`📸 ${name}`)
        }
      } catch (err) {
        // 截图只是验收证据，不该让整轮断言失败
        console.log(`⚠️  截图失败 ${name}：${err.message}`)
      }
    }

    await delay(2000)

    // ================= 一、结构：标签栏独立成视图 =================
    const chromeInfo = await chromeEval(`({
      height: window.innerHeight,
      hasBack: !!document.getElementById('btn-back'),
      hasForward: !!document.getElementById('btn-forward'),
      hasReload: !!document.getElementById('btn-reload'),
      hasNewTab: !!document.getElementById('btn-newtab')
    })`)
    check('标签栏渲染在独立 chrome 视图中', chromeInfo.height === TABBAR_HEIGHT,
      `chrome 视图高度=${chromeInfo.height}（期望 ${TABBAR_HEIGHT}）`)
    check('前进/后退/刷新/新建按钮齐全',
      chromeInfo.hasBack && chromeInfo.hasForward && chromeInfo.hasReload && chromeInfo.hasNewTab)

    let s = await chromeState()
    check('初始只有一个标签', s.count === 1, `实际 ${s.count}`)
    check('自绘红绿灯替代原生标题栏', s.traffic === 3, `实际 ${s.traffic}`)

    // ================= 二、标签栏不遮挡内容 =================
    const injected = await pageEval(`document.getElementById('folio-tabbar') === null`)
    check('页面内不再注入标签栏 DOM', injected === true)

    const geom = await pageEval(`({ outer: window.outerHeight, inner: window.innerHeight })`)
    check('页面视口从标签栏下方开始（窗口高 − 视口高 = 标签栏高）',
      geom.outer - geom.inner === TABBAR_HEIGHT,
      `outer−inner=${geom.outer - geom.inner}（期望 ${TABBAR_HEIGHT}）`)

    // position:fixed 覆盖层（模态框遮罩、抽屉、右键菜单都是这个机制）
    // 顶部不应该被任何东西盖住 —— 这正是旧方案「tab 遮挡内容」的失败点
    const overlay = await pageEval(`(() => {
      const el = document.createElement('div')
      el.id = '__probe_overlay'
      el.style.cssText = 'position:fixed;inset:0;z-index:2147483000;background:rgba(20,40,70,.02)'
      document.body.appendChild(el)
      const rect = el.getBoundingClientRect()
      const hit = document.elementFromPoint(Math.floor(window.innerWidth / 2), 2)
      const covered = !(hit === el || (hit && el.contains(hit)))
      el.remove()
      return { top: rect.top, covered }
    })()`)
    check('视口顶部的 fixed 覆盖层未被标签栏遮挡', overlay.covered === false,
      `覆盖层 top=${overlay.top}，covered=${overlay.covered}`)

    // ================= 三、多标签与切换 =================
    for (let i = 0; i < 3; i++) {
      await chromeEval(`document.getElementById('btn-newtab').click()`)
      await delay(900)
    }
    s = await chromeState()
    check('开 4 个标签', s.count === 4, `实际 ${s.count}`)

    for (let i = 0; i < 4; i++) {
      await chromeEval(`document.querySelectorAll('#tabs .tab')[${i}].click()`)
      await delay(500)
      s = await chromeState()
      check(`切换到第 ${i + 1} 个标签`, s.active === i, `active=${s.active}`)
    }
    await shot('01-four-tabs.png')

    // ================= 四、标题同步 =================
    for (let i = 0; i < 4; i++) {
      await chromeEval(`document.querySelectorAll('#tabs .tab')[${i}].click()`)
      await delay(450)
      const docTitle = await pageEval('document.title')
      s = await chromeState()
      check(`第 ${i + 1} 个标签标题跟随页面`, s.activeTitle === docTitle,
        `标签标题=${s.activeTitle} document.title=${docTitle}`)
    }
    await shot('02-titles-sync.png')

    // ================= 五、前进 / 后退 =================
    const loggedIn = await pageEval(`Boolean(document.querySelector('.side-nav'))`)
    if (loggedIn) {
      // 走真实业务路由：首页 → 所有项目 → 后退 → 前进
      await chromeEval(`document.querySelectorAll('#tabs .tab')[0].click()`)
      await delay(400)
      await pageEval(`(() => {
        const b = [...document.querySelectorAll('.side-nav .side-item')].find(x => x.textContent.includes('所有项目'))
        if (b) b.click()
      })()`)
      await delay(900)
      const p1 = await pageEval('location.pathname')
      check('功能切换后页面跳转到 /all', p1 === '/all', `path=${p1}`)

      s = await chromeState()
      check('发生页内导航后后退按钮可用', s.canGoBack === true, `canGoBack=${s.canGoBack}`)

      await chromeEval(`document.getElementById('btn-back').click()`)
      await delay(900)
      const p2 = await pageEval('location.pathname')
      check('点击后退回到上一页', p2 === '/', `path=${p2}`)

      s = await chromeState()
      check('后退后前进按钮可用', s.canGoForward === true, `canGoForward=${s.canGoForward}`)

      await chromeEval(`document.getElementById('btn-forward').click()`)
      await delay(900)
      const p3 = await pageEval('location.pathname')
      check('点击前进回到下一页', p3 === '/all', `path=${p3}`)

      s = await chromeState()
      check('前进到末尾后前进按钮禁用', s.canGoForward === false, `canGoForward=${s.canGoForward}`)
    } else {
      skip('前进/后退业务路由验证', '未登录（无 .side-nav），改用 history.pushState 验证同一套机制')
      await pageEval(`history.pushState({}, '', '/__probe_nav')`)
      await delay(700)
      s = await chromeState()
      check('pushState 后后退按钮可用', s.canGoBack === true, `canGoBack=${s.canGoBack}`)
      await chromeEval(`document.getElementById('btn-back').click()`)
      await delay(700)
      const p = await pageEval('location.pathname')
      check('点击后退回到原路径', p !== '/__probe_nav', `path=${p}`)
    }
    await shot('03-back-forward.png')

    // ================= 六、刷新 =================
    await pageEval(`window.__folioReloadProbe = 'alive'`)
    await chromeEval(`document.getElementById('btn-reload').click()`)
    await delay(2000)
    const probeGone = await pageEval(`typeof window.__folioReloadProbe === 'undefined'`)
    check('刷新按钮真正重载了页面', probeGone === true)

    const afterReload = await chromeState()
    check('刷新后标签数量与激活项不变',
      afterReload.count === 4 && afterReload.active === s.active,
      `count=${afterReload.count} active=${afterReload.active}`)
    await shot('04-reload.png')

    // ================= 七、关闭标签 =================
    for (let i = 3; i >= 1; i--) {
      const before = (await chromeState()).count
      await chromeEval(`document.querySelectorAll('#tabs .tab')[${i}].querySelector('.x').click()`)
      await delay(700)
      s = await chromeState()
      check(`关闭一个标签后剩 ${before - 1} 个`, s.count === before - 1, `实际 ${s.count}`)
    }
    s = await chromeState()
    check('只剩固定首页标签且仍无关闭按钮', s.count === 1 && s.closable[0] === false,
      `count=${s.count} closable=${JSON.stringify(s.closable)}`)
    await shot('05-last-closed.png')

    // ================= 八、window.open 开新标签 =================
    await pageEval(`window.open('http://127.0.0.1:${PORT}/', '_blank')`)
    await delay(1200)
    s = await chromeState()
    check('window.open 在客户端内开新 tab', s.count === 2, `实际 ${s.count}`)
    await shot('06-window-open.png')

    // ================= 九、双击画布页面卡片：只开新标签，当前标签不被导航 =================
    // 复现用户报告的「双击画布页面卡片 → 新开页面 + 当前页面也重复打开」。
    // 根因：桌面宿主接管 window.open 后必然返回 null，openLink 的
    // `if (!win) location.href = url` 兜底把当前标签也导航走了。
    const workspace = await pageEval(`(async () => {
      const res = await fetch('/api/state')
      const data = await res.json()
      const state = (data && data.state) || data || {}
      const projects = (Array.isArray(state.projects) ? state.projects : [])
        .filter(p => p.status !== 'archived')
        .map(p => ({ id: p.id, name: p.name }))
      const pages = (Array.isArray(state.pages) ? state.pages : []).map(p => ({ id: p.id, projectId: p.projectId }))
      return { projects, pages }
    })()`, { awaitPromise: true })

    let canvasChecked = false
    for (const project of workspace.projects || []) {
      // 进入项目工作台画布（带上 ?page= 预选中页面，与用户实际操作路径一致）
      const page = (workspace.pages || []).find(p => p.projectId === project.id)
      const canvasUrl = `/project/${project.id}/canvas${page ? `?page=${page.id}` : ''}`
      await pageEval(`location.href = ${JSON.stringify(canvasUrl)}`)
      await delay(2500)
      // 等画布渲染出页面卡片
      for (let i = 0; i < 12; i++) {
        const n = await pageEval(`document.querySelectorAll('.canvas-item--page').length`)
        if (n > 0) break
        await delay(500)
      }
      const cardCount = await pageEval(`document.querySelectorAll('.canvas-item--page').length`)
      if (!cardCount) continue

      // 固定住「源标签」的 CDP 连接：双击后新标签会变成激活标签，
      // 再用 pageEval 会读到新标签的路径，必须直接问源标签。
      const { client: sourceClient } = await activePage()
      const beforePath = await sourceClient.eval('location.pathname')
      const beforeTabs = (await chromeState()).count
      await pageEval(`(() => {
        const el = document.querySelector('.canvas-item--page')
        if (!el) return
        el.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true }))
      })()`)
      await delay(1500)
      const afterPath = await sourceClient.eval('location.pathname')
      const afterTabs = (await chromeState()).count
      check('双击画布页面卡片只新开一个标签', afterTabs === beforeTabs + 1,
        `标签数 ${beforeTabs} → ${afterTabs}`)
      check('双击画布页面卡片不会把当前标签也导航走', afterPath === beforePath,
        `源标签路径 ${beforePath} → ${afterPath}`)
      await shot('07-canvas-dblclick.png')
      canvasChecked = true
      break
    }
    if (!canvasChecked) {
      skip('双击画布页面卡片', '工作区里没有带页面卡片的画布（freeLayout 元素为空）')
    }

    // ================= 十、检查更新入口 =================
    // 客户端必须有一个明确的「检查更新」入口；检查失败也要给出原因，不能静默
    const hasBridge = await pageEval(`typeof window.folioHost?.onShowUpdate === 'function'`)
    check('客户端注入「检查更新」桥（菜单 ⌘U 可触发）', hasBridge === true)

    // 回到首页：画布等 bare 路由没有全局外壳，账号信息入口不在
    await pageEval(`location.href = '/'`)
    await delay(2500)
    await pageEval(`(() => {
      const row = document.querySelector('.user-row')
      if (row) row.click()
    })()`)
    await delay(900)
    const versionLine = await pageEval(`(() => {
      const lines = [...document.querySelectorAll('.kv-line')]
      const hit = lines.find(el => el.textContent.includes('应用版本'))
      return hit ? hit.textContent.replace(/\\s+/g, ' ').trim() : ''
    })()`)
    check('账号信息里展示应用版本', /v\d+\.\d+\.\d+/.test(versionLine), `实际 "${versionLine}"`)

    await pageEval(`(() => {
      const lines = [...document.querySelectorAll('.kv-line')]
      const hit = lines.find(el => el.textContent.includes('应用版本'))
      const btn = hit ? hit.querySelector('button') : null
      if (btn) btn.click()
    })()`)
    await delay(2500)
    const updateDialog = await pageEval(`(() => {
      // 标题精确匹配「检查更新」：账号信息弹窗里也有同名按钮，不能误判
      const modal = [...document.querySelectorAll('.modal')]
        .find(el => (el.querySelector('.modal-head h3')?.textContent || '').trim() === '检查更新')
      if (!modal) return null
      return modal.textContent.replace(/\\s+/g, ' ').trim().slice(0, 240)
    })()`)
    check('「检查更新」能打开对话框并给出结果', Boolean(updateDialog),
      updateDialog ? updateDialog : '对话框未打开')
    await shot('08-update-check.png')

    console.log(failures === 0
      ? `\n全部通过 ✅${skipped ? `（${skipped} 项跳过）` : ''}`
      : `\n${failures} 项失败 ❌${skipped ? `（${skipped} 项跳过）` : ''}`)
    process.exitCode = failures === 0 ? 0 : 1
  } catch (err) {
    console.error('测试失败：', err)
    process.exitCode = 1
  } finally {
    for (const c of clients.values()) c.close()
    // 等客户端真正退出，避免留下孤儿进程继续占用调试端口（下一轮就会测到旧客户端）
    await new Promise((resolve) => {
      if (child.exitCode !== null || child.signalCode) return resolve()
      child.once('exit', () => resolve())
      child.kill('SIGTERM')
      setTimeout(() => { try { child.kill('SIGKILL') } catch { /* ignore */ } }, 2000)
      setTimeout(resolve, 6000)
    })
  }
}

main()
