'use strict'

const statusEl = document.getElementById('status')
const fullBtn = document.getElementById('copyFull')
const selectionBtn = document.getElementById('copySelection')
const infoBtn = document.getElementById('copyInfo')
const infoMdBtn = document.getElementById('copyInfoMd')
const MAX_BYTES = 8 * 1024 * 1024

function setStatus(text, kind) {
  statusEl.textContent = text
  statusEl.className = kind || ''
}

function fmtBytes(n) {
  return n < 1024 * 1024
    ? (n / 1024).toFixed(1) + ' KB'
    : (n / 1024 / 1024).toFixed(2) + ' MB'
}

async function writeClipboard(html, text) {
  await navigator.clipboard.write([new ClipboardItem({
    'text/html': new Blob([html], { type: 'text/html' }),
    'text/plain': new Blob([text], { type: 'text/plain' })
  })])
}

async function captureAndCopy(mode, btn) {
  btn.disabled = true
  setStatus('正在读取网页…')
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true })
    if (!tab || !tab.id) throw new Error('找不到当前标签页')

    // 注入共享采集脚本，再调用它：避免把大段函数源码重复放在多处
    await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['capture-core.js'] })
    const injected = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: (m) => window.__ahCaptureHtml(m),
      args: [mode]
    })
    const entry = injected && injected[0]
    if (entry && entry.error) throw new Error(entry.error.message || '采集脚本执行失败')
    const result = entry && entry.result
    if (!result || !result.html) throw new Error('没有采集到 HTML 内容')

    const bytes = new Blob([result.html]).size
    if (bytes > MAX_BYTES) {
      throw new Error('HTML 超过 8MB（当前 ' + fmtBytes(bytes) + '），请改用「复制选中区域」')
    }
    await writeClipboard(result.html, result.title + '\n' + tab.url)
    setStatus('已复制 ' + fmtBytes(bytes) + '，去画布按 Ctrl+V 粘贴', 'ok')
  } catch (err) {
    const msg = String((err && err.message) || err)
    setStatus(/chrome:|edge:|about:|extensions?:\/\/|Cannot access|not accessible/i.test(msg)
      ? '此页面不允许注入脚本，请换普通网页'
      : msg, 'err')
  } finally {
    btn.disabled = false
  }
}

function friendlyError(err) {
  const msg = String((err && err.message) || err)
  return /chrome:|edge:|about:|extensions?:\/\/|Cannot access|not accessible/i.test(msg)
    ? '此页面不允许注入脚本，请换普通网页'
    : msg
}

async function captureInfo(format, btn) {
  btn.disabled = true
  setStatus('正在提取网页信息…')
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true })
    if (!tab || !tab.id) throw new Error('找不到当前标签页')
    await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['capture-core.js'] })
    const injected = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: async (fmt) => {
        if (typeof window.__ahExtractPageInfo !== 'function') throw new Error('采集脚本未就绪，请再点一次')
        const info = window.__ahExtractPageInfo('full')
        const text = fmt === 'md' ? window.__ahFormatPageInfo(info) : JSON.stringify(info, null, 2)
        await window.__ahWriteTextClipboard(text)
        return {
          bytes: new Blob([text]).size,
          fields: info.fields.count,
          headings: info.outline.length
        }
      },
      args: [format]
    })
    const entry = injected && injected[0]
    if (entry && entry.error) throw new Error(entry.error.message || '提取失败')
    const result = entry && entry.result
    if (!result) throw new Error('没有提取到网页信息')
    setStatus('已复制 ' + fmtBytes(result.bytes) + ' · ' + result.fields + ' 个字段 · ' + result.headings + ' 个标题，去粘贴给 AI', 'ok')
  } catch (err) {
    setStatus(friendlyError(err), 'err')
  } finally {
    btn.disabled = false
  }
}

fullBtn.addEventListener('click', () => captureAndCopy('full', fullBtn))
infoBtn.addEventListener('click', () => captureInfo('json', infoBtn))
infoMdBtn.addEventListener('click', () => captureInfo('md', infoMdBtn))

selectionBtn.addEventListener('click', async () => {
  selectionBtn.disabled = true
  setStatus('正在开启框选模式…')
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true })
    if (!tab || !tab.id) throw new Error('找不到当前标签页')
    await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      files: ['capture-core.js', 'region-select.js']
    })
    window.close()
  } catch (err) {
    const msg = String((err && err.message) || err)
    setStatus(/chrome:|edge:|about:|extensions?:\/\/|Cannot access|not accessible/i.test(msg)
      ? '此页面不允许注入脚本，请换普通网页'
      : msg, 'err')
    selectionBtn.disabled = false
  }
})
