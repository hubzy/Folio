#!/usr/bin/env node
/**
 * 多标签验收测试：真实启动 Electron 客户端（开远程调试口），
 * 通过 CDP 开 4 个标签、逐个点击切换、逐个点 ✕ 关闭，
 * 每一步截图到 .screenshots/ 并校验各标签标题不串。
 *
 * 用法：node scripts/tab-test.mjs
 */
import { spawn } from 'node:child_process'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const ELECTRON_DIR = path.resolve(HERE, '..')
const REPO_ROOT = path.resolve(ELECTRON_DIR, '..', '..')
const SHOTS = path.join(ELECTRON_DIR, '.screenshots')
const PORT = Number(process.env.FOLIO_PORT || 5288)
const DEBUG_PORT = 9333

const delay = (ms) => new Promise((r) => setTimeout(r, ms))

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

async function main() {
  rmSync(SHOTS, { recursive: true, force: true })
  mkdirSync(SHOTS, { recursive: true })

  const appPath = path.join(ELECTRON_DIR, 'node_modules', '.bin', 'electron')
  const child = spawn(appPath, ['.'], {
    cwd: ELECTRON_DIR,
    env: {
      ...process.env,
      ELECTRON_ENABLE_LOGGING: '1',
      FOLIO_DEBUG_PORT: String(DEBUG_PORT)
    },
    stdio: ['ignore', 'inherit', 'inherit']
  })

  let failures = 0
  const check = (name, ok, extra = '') => {
    console.log(`${ok ? '✅' : '❌'} ${name}${extra ? ' — ' + extra : ''}`)
    if (!ok) failures++
  }

  try {
    // 等 server + 调试口就绪
    await waitHttp(`http://127.0.0.1:${PORT}/api/health`, 25000, (r) => r.ok)
    // 等到出现带 folio URL 的 page target（主窗口标签加载完成）
    let page = null
    const deadline = Date.now() + 25000
    while (!page && Date.now() < deadline) {
      const listRes = await fetch(`http://127.0.0.1:${DEBUG_PORT}/json/list`).catch(() => null)
      if (listRes && listRes.ok) {
        const targets = await listRes.json()
        page = targets.find((t) => t.type === 'page' && t.url && t.url.startsWith(`http://127.0.0.1:${PORT}`) && t.webSocketDebuggerUrl)
      }
      if (!page) await delay(400)
    }
    if (!page) throw new Error('没有可用的 page target')

    const ws = new WebSocket(page.webSocketDebuggerUrl)
    await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject })

    let msgId = 0
    const pending = new Map()
    ws.onmessage = (ev) => {
      const msg = JSON.parse(ev.data)
      if (msg.id && pending.has(msg.id)) {
        const { resolve, reject } = pending.get(msg.id)
        pending.delete(msg.id)
        msg.error ? reject(new Error(msg.error.message)) : resolve(msg.result)
      }
    }
    const send = (method, params = {}) => new Promise((resolve, reject) => {
      const id = ++msgId
      pending.set(id, { resolve, reject })
      ws.send(JSON.stringify({ id, method, params }))
    })

    const evaluate = async (expr) => {
      // 不 awaitPromise：页面里的 CDP 注入脚本（tabbar.js）持有永不 resolve 的
      // setInterval 定时器，awaitPromise 会让 Runtime.evaluate 永久挂起。
      const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true })
      if (r.exceptionDetails) throw new Error('页面表达式异常: ' + JSON.stringify(r.exceptionDetails.exception?.description || r.exceptionDetails.text))
      return r.result.value
    }
    const shot = async (name) => {
      const { data } = await send('Page.captureScreenshot', { format: 'png' })
      writeFileSync(path.join(SHOTS, name), Buffer.from(data, 'base64'))
      console.log(`📸 ${name}`)
    }
    const tabState = () => evaluate('window.__folioTabSnapshot ? window.__folioTabSnapshot() : null')

    // 注入快照工具：直接读宿主推给页面的 tab 状态不可行（无全局缓存），
    // 改为读标签栏 DOM —— 这正是用户看到的内容。
    await evaluate(`
      window.__folioTabSnapshot = () => {
        const tabsEl = document.querySelectorAll('#folio-tabbar .folio-tab')
        return {
          count: tabsEl.length,
          titles: [...tabsEl].map(el => el.querySelector('.folio-tab-title').textContent),
          active: [...tabsEl].findIndex(el => el.classList.contains('folio-active')),
          activeTitle: (() => { const el = [...tabsEl].find(e => e.classList.contains('folio-active')); return el ? el.querySelector('.folio-tab-title').textContent : null })(),
          docTitle: document.title
        }
      }
    `)

    // --- 开 4 个标签（⌘T 等价：点 + 按钮） ---
    await delay(1500)
    for (let i = 0; i < 3; i++) {
      await evaluate(`document.querySelector('#folio-tabbar .folio-newtab').click()`)
      await delay(900)
    }
    let s = await tabState()
    check('开 4 个标签', s.count === 4, `实际 ${s.count}`)
    await shot('01-four-tabs.png')

    // --- 逐个点击切换 ---
    for (let i = 0; i < 4; i++) {
      await evaluate(`document.querySelectorAll('#folio-tabbar .folio-tab')[${i}].click()`)
      await delay(500)
      s = await tabState()
      check(`切换到第 ${i + 1} 个标签`, s.active === i, `active=${s.active} activeTitle=${s.activeTitle}`)
      // 标题不串：激活标签的 docTitle 与标签栏标题一致（页面标题由各自页面决定）
      await shot(`02-switch-tab-${i + 1}.png`)
    }

    // --- 制造标题差异验证「标题跟随页面」：给每个标签换标题 ---
    // 通过各标签页自身设置 document.title（模拟 SPA 改标题）
    {
      const res = await fetch(`http://127.0.0.1:${DEBUG_PORT}/json/list`)
      const all = (await res.json()).filter((t) => t.type === 'page' && t.webSocketDebuggerUrl)
      const names = ['甲页面', '乙页面', '丙页面', '丁页面']
      // targets 顺序不保证与 tab 顺序一致，逐个连接设置并记录 URL 无帮助（URL 相同），
      // 改为依赖 evaluate 返回的宿主状态：依次激活并给当前页设置标题。
      for (let i = 0; i < 4; i++) {
        await evaluate(`document.querySelectorAll('#folio-tabbar .folio-tab')[${i}].click()`)
        await delay(300)
        await evaluate(`document.title = ${JSON.stringify('自定义-' + (i + 1))}`)
        await delay(600)
      }
      // 逐个检查标题
      for (let i = 0; i < 4; i++) {
        await evaluate(`document.querySelectorAll('#folio-tabbar .folio-tab')[${i}].click()`)
        await delay(400)
        s = await tabState()
        const expected = '自定义-' + (i + 1)
        check(`第 ${i + 1} 个标签标题跟随页面`, s.activeTitle === expected, `期望 ${expected}，实际 ${s.activeTitle}`)
      }
      await shot('03-distinct-titles.png')
      void all; void names
    }

    // --- 逐个点 ✕ 关闭 ---
    for (let i = 0; i < 3; i++) {
      const before = (await tabState()).count
      await evaluate(`document.querySelectorAll('#folio-tabbar .folio-tab')[0].querySelector('.folio-tab-close').click()`)
      await delay(500)
      s = await tabState()
      check(`关闭一个标签后剩 ${before - 1} 个`, s.count === before - 1, `实际 ${s.count}`)
      await shot(`04-closed-${i + 1}.png`)
    }
    // 最后一个关闭后应自动补一个新标签
    await evaluate(`document.querySelector('#folio-tabbar .folio-tab .folio-tab-close').click()`)
    await delay(900)
    s = await tabState()
    check('关闭最后一个标签自动新开一个', s.count === 1, `实际 ${s.count}`)
    await shot('05-last-closed.png')

    // --- window.open 开新 tab（页面内调用 openLink 的等价行为） ---
    await evaluate(`window.open('http://127.0.0.1:${PORT}/', '_blank')`)
    await delay(900)
    s = await tabState()
    check('window.open 在客户端内开新 tab', s.count === 2, `实际 ${s.count}`)
    await shot('06-window-open.png')

    console.log(failures === 0 ? '\n全部通过 ✅' : `\n${failures} 项失败 ❌`)
    ws.close()
    process.exitCode = failures === 0 ? 0 : 1
  } catch (err) {
    console.error('测试失败：', err)
    process.exitCode = 1
  } finally {
    child.kill('SIGTERM')
    await delay(500)
    try { child.kill('SIGKILL') } catch { /* ignore */ }
  }
}

main()