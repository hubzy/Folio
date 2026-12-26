'use strict'

/* 页面内元素拾取模式：鼠标悬停自动识别 DOM 块范围，单击选中（单选），
 * 滚轮或 Tab 在内外层之间切换，确认后写入剪贴板。UI 放在 Shadow DOM 里避免页面样式干扰。 */
;(function () {
  if (typeof window.__ahRegionStop === 'function') window.__ahRegionStop()

  const MAX_BYTES = 8 * 1024 * 1024
  const host = document.createElement('div')
  host.setAttribute('data-ah-ui', 'root')
  document.documentElement.appendChild(host)
  const root = host.attachShadow({ mode: 'open' })

  root.innerHTML = `
<style>
  :host { all: initial; }
  .ah-surface { position: fixed; inset: 0; z-index: 2147483000; cursor: crosshair; }
  .ah-hint { position: fixed; top: 14px; left: 50%; transform: translateX(-50%); z-index: 2147483001;
    display: flex; align-items: center; gap: 10px; padding: 8px 14px; border-radius: 8px;
    background: #1d2733; color: #fff; font: 13px/1.5 system-ui, sans-serif; box-shadow: 0 4px 14px rgba(0,0,0,.18); }
  .ah-hint b { font-weight: 600; }
  .ah-hint span { color: #b9c2cf; }
  .ah-hover { position: fixed; display: none; border: 2px dashed #d85a30; background: rgba(216,90,48,.07);
    pointer-events: none; z-index: 2147483002; box-sizing: border-box; }
  .ah-hover em { position: absolute; top: -2px; left: -2px; transform: translateY(-100%);
    padding: 2px 6px; border-radius: 4px 4px 0 0; background: #d85a30; color: #fff;
    font: 12px/1.4 system-ui, sans-serif; font-style: normal; white-space: nowrap; }
  .ah-mark { position: fixed; display: none; border: 3px solid #2f6fed; background: rgba(47,111,237,.10);
    pointer-events: none; z-index: 2147483002; box-sizing: border-box; }
  .ah-toolbar { position: fixed; bottom: 18px; left: 50%; transform: translateX(-50%); z-index: 2147483003;
    display: flex; align-items: center; gap: 8px; padding: 8px 10px; border-radius: 10px;
    background: #fff; border: 1px solid #d5dbe3; box-shadow: 0 6px 20px rgba(0,0,0,.16);
    font: 13px/1.5 system-ui, sans-serif; color: #1d2733; }
  .ah-toolbar .ah-count { padding: 0 6px; min-width: 160px; max-width: 340px;
    white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .ah-toolbar button { padding: 6px 12px; border: 0; border-radius: 6px; font: inherit; cursor: pointer; }
  .ah-copy { background: #2f6fed; color: #fff; }
  .ah-ghost { background: #f2f4f7; color: #1d2733; }
  .ah-msg { position: fixed; bottom: 70px; left: 50%; transform: translateX(-50%); z-index: 2147483003;
    padding: 7px 12px; border-radius: 6px; background: #1d2733; color: #fff;
    font: 13px/1.5 system-ui, sans-serif; display: none; max-width: 560px; text-align: center; }
</style>
<div class="ah-surface"></div>
<div class="ah-hint"><b>元素拾取</b><span>移动鼠标自动识别区块 · 滚轮/Tab 切换内外层 · 单击选中（再点取消） · Esc 退出</span></div>
<div class="ah-hover"><em></em></div>
<div class="ah-mark"></div>
<div class="ah-toolbar">
  <span class="ah-count">未选择区块</span>
  <button class="ah-ghost ah-exit" type="button">退出</button>
  <button class="ah-ghost ah-copy-info" type="button">复制字段 JSON</button>
  <button class="ah-copy" type="button">复制选中区域</button>
</div>
<div class="ah-msg"></div>`

  const surface = root.querySelector('.ah-surface')
  const hoverBox = root.querySelector('.ah-hover')
  const hoverTag = hoverBox.querySelector('em')
  const mark = root.querySelector('.ah-mark')
  const countEl = root.querySelector('.ah-count')
  const msgEl = root.querySelector('.ah-msg')

  let selected = null
  let hoverList = []
  let hoverIndex = 0
  let msgTimer = 0

  function message(text) {
    msgEl.textContent = text
    msgEl.style.display = 'block'
    clearTimeout(msgTimer)
    msgTimer = setTimeout(() => { msgEl.style.display = 'none' }, 3000)
  }

  function isOurs(el) {
    return !el || el.nodeType !== 1 || el === host || el.hasAttribute('data-ah-ui') || el.getRootNode() === root
  }

  function blockCandidate(el) {
    if (isOurs(el)) return null
    const tag = el.tagName.toLowerCase()
    if (['html', 'body', 'head', 'script', 'style', 'noscript', 'link', 'meta', 'title', 'br', 'hr', 'path', 'svg'].includes(tag)) return null
    const r = el.getBoundingClientRect()
    if (r.width < 40 || r.height < 20) return null
    const cs = getComputedStyle(el)
    if (cs.display === 'inline' || cs.visibility === 'hidden' || cs.opacity === '0') return null
    return r
  }

  // 从命中元素往上收集祖先，形成「由内到外」的候选链
  function candidatesAt(x, y) {
    const hit = document.elementsFromPoint(x, y).find(el => !isOurs(el))
    if (!hit) return []
    const list = []
    let cur = hit
    while (cur && !isOurs(cur) && list.length < 10) {
      if (blockCandidate(cur)) list.push(cur)
      cur = cur.parentElement
    }
    return list
  }

  function defaultIndex(list) {
    // 默认选「够大的块」，跳过 span / 小文字这类碎片，更接近用户说的外层 DOM
    for (let i = 0; i < list.length; i++) {
      const r = list[i].getBoundingClientRect()
      if (r.width >= 120 && r.height >= 60) return i
    }
    return 0
  }

  function labelOf(el) {
    const tag = el.tagName.toLowerCase()
    const id = el.id ? '#' + el.id : ''
    let cls = ''
    if (el.classList && el.classList.length) cls = '.' + Array.from(el.classList).slice(0, 2).join('.')
    const r = el.getBoundingClientRect()
    return tag + id + cls + '  ' + Math.round(r.width) + '×' + Math.round(r.height)
  }

  function paintHover() {
    const el = hoverList[hoverIndex]
    if (!el || !el.isConnected) { hoverBox.style.display = 'none'; return }
    const r = el.getBoundingClientRect()
    hoverBox.style.display = 'block'
    hoverBox.style.left = r.left + 'px'
    hoverBox.style.top = r.top + 'px'
    hoverBox.style.width = r.width + 'px'
    hoverBox.style.height = r.height + 'px'
    hoverTag.textContent = labelOf(el)
  }

  function render() {
    if (selected && !selected.isConnected) selected = null
    if (selected) {
      const r = selected.getBoundingClientRect()
      mark.style.display = 'block'
      mark.style.left = r.left + 'px'
      mark.style.top = r.top + 'px'
      mark.style.width = r.width + 'px'
      mark.style.height = r.height + 'px'
      countEl.textContent = '已选：' + labelOf(selected)
    } else {
      mark.style.display = 'none'
      countEl.textContent = '未选择区块'
    }
  }

  function onMove(e) {
    const list = candidatesAt(e.clientX, e.clientY)
    const previous = hoverList[hoverIndex]
    hoverList = list
    hoverIndex = defaultIndex(list)
    if (previous && list.includes(previous)) hoverIndex = list.indexOf(previous)
    paintHover()
  }

  function shiftLevel(delta) {
    if (!hoverList.length) return
    const next = Math.max(0, Math.min(hoverList.length - 1, hoverIndex + delta))
    if (next === hoverIndex) return
    hoverIndex = next
    paintHover()
    message('第 ' + (hoverIndex + 1) + '/' + hoverList.length + ' 层 · ' + labelOf(hoverList[hoverIndex]))
  }

  function onWheel(e) {
    if (!hoverList.length) return
    e.preventDefault()
    shiftLevel(e.deltaY > 0 ? 1 : -1)
  }

  function onClick(e) {
    e.preventDefault()
    e.stopPropagation()
    const el = hoverList[hoverIndex]
    if (!el) return
    selected = (selected === el) ? null : el
    render()
  }

  function onKey(e) {
    if (e.key === 'Escape') { e.preventDefault(); stop(); return }
    if (e.key === 'Tab') { e.preventDefault(); shiftLevel(e.shiftKey ? -1 : 1); return }
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); void copy() }
  }

  function onScrollResize() { render(); paintHover() }

  async function copy() {
    if (!selected) { message('请先移动鼠标选中一个区块'); return }
    try {
      if (typeof window.__ahCaptureHtml !== 'function') throw new Error('采集脚本未就绪，请再点一次按钮')
      const result = window.__ahCaptureHtml('elements', [selected])
      const bytes = new Blob([result.html]).size
      if (bytes > MAX_BYTES) throw new Error('选中内容超过 8MB')
      const text = result.title + '\n' + location.href
      // 关键：在页面上下文写剪贴板，此时页面有焦点（offscreen 文档没有焦点，会报 Document is not focused）
      if (typeof window.__ahWriteClipboard !== 'function') throw new Error('剪贴板脚本未就绪，请再点一次按钮')
      await window.__ahWriteClipboard(result.html, text)
      message('已复制，去画布按 Ctrl+V 粘贴')
      setTimeout(stop, 700)
    } catch (err) {
      message('复制失败：' + String((err && err.message) || err))
    }
  }

  async function copyInfo() {
    if (!selected) { message('请先移动鼠标选中一个区块'); return }
    try {
      if (typeof window.__ahExtractPageInfo !== 'function') throw new Error('采集脚本未就绪，请再点一次按钮')
      const info = window.__ahExtractPageInfo('elements', [selected])
      const text = JSON.stringify(info, null, 2)
      const bytes = new Blob([text]).size
      if (bytes > MAX_BYTES) throw new Error('字段信息超过 8MB，请缩小选区')
      if (typeof window.__ahWriteTextClipboard !== 'function') throw new Error('剪贴板脚本未就绪，请再点一次按钮')
      await window.__ahWriteTextClipboard(text)
      message('已复制 ' + Math.max(1, Math.round(bytes / 1024)) + ' KB 字段 JSON，去粘贴给 AI')
      setTimeout(stop, 700)
    } catch (err) {
      message('提取失败：' + String((err && err.message) || err))
    }
  }

  function stop() {
    surface.removeEventListener('mousemove', onMove)
    surface.removeEventListener('wheel', onWheel)
    surface.removeEventListener('click', onClick)
    window.removeEventListener('keydown', onKey)
    window.removeEventListener('scroll', onScrollResize, true)
    window.removeEventListener('resize', onScrollResize)
    clearTimeout(msgTimer)
    host.remove()
    window.__ahRegionStop = null
  }

  surface.addEventListener('mousemove', onMove)
  surface.addEventListener('wheel', onWheel, { passive: false })
  surface.addEventListener('click', onClick)
  window.addEventListener('keydown', onKey)
  window.addEventListener('scroll', onScrollResize, true)
  window.addEventListener('resize', onScrollResize)
  root.querySelector('.ah-exit').addEventListener('click', stop)
  root.querySelector('.ah-copy').addEventListener('click', () => void copy())
  root.querySelector('.ah-copy-info').addEventListener('click', () => void copyInfo())

  window.__ahRegionStop = stop
  render()
})()
