/**
 * 自绘标签栏：注入到每个页面顶部的原生风格 tab strip。
 *
 * 页面内容仍是 folio 的 Web 界面，标签栏由宿主注入，不改前端源码。
 * 通信优先走 window.folioHost（preload 注入），postMessage 兜底。
 *
 * 主进程会读取本文件并以字符串注入，因此不依赖任何外部资源。
 * 宿主还会注入 folio 提供的「后退/前进」两个浮钮。
 */
(function () {
  if (window.__folioTabbarInstalled) return
  window.__folioTabbarInstalled = true

  var BAR_HEIGHT = 40
  var CLOSE_SVG =
    '<svg viewBox="0 0 24 24" width="13" height="13" aria-hidden="true">' +
    '<path d="M6 6l12 12M18 6L6 18" stroke="currentColor" stroke-width="2" stroke-linecap="round" fill="none"/></svg>'
  var PLUS_SVG =
    '<svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true">' +
    '<path d="M12 5v14M5 12h14" stroke="currentColor" stroke-width="2" stroke-linecap="round" fill="none"/></svg>'

  var bar = document.createElement('div')
  bar.id = 'folio-tabbar'
  bar.innerHTML =
    '<div class="folio-tablist"></div>' +
    '<button class="folio-newtab" title="新建标签 (⌘T)">' + PLUS_SVG + '</button>' +
    '<div class="folio-drag"></div>'

  document.documentElement.appendChild(bar)

  // 布局占位样式提前以 <style> 注入（在 bar 之后立即，先于页面内容绘制），
  // 避免「注入后 body 才加 padding-top」造成一次可见的布局跳动。
  var chromeStyle = document.createElement('style')
  chromeStyle.textContent =
    'body { padding-top: ' + BAR_HEIGHT + 'px !important; box-sizing: border-box !important; }'
  document.documentElement.appendChild(chromeStyle)

  var style = document.createElement('style')
  style.textContent = [
    '#folio-tabbar {',
    '  position: fixed; top: 0; left: 0; right: 0; height: ' + BAR_HEIGHT + 'px;',
    '  display: flex; align-items: flex-end;',
    '  background: #eef1f3; z-index: 2147483646;',
    '  font: 12px/1.4 -apple-system, "SF Pro Text", "PingFang SC", sans-serif;',
    '  color: #5d6f76; user-select: none; box-sizing: border-box;',
    '  border-bottom: 1px solid #dde3e6;',
    '}',
    '#folio-tabbar * { box-sizing: border-box; }',
    '#folio-tabbar .folio-tablist { display: flex; align-items: flex-end; height: 100%; padding-left: 78px; overflow-x: auto; overflow-y: hidden; scrollbar-width: none; cursor: default; }',
    '#folio-tabbar .folio-tablist::-webkit-scrollbar { display: none; }',
    '#folio-tabbar .folio-tab {',
    '  display: flex; align-items: center; gap: 6px;',
    '  max-width: 220px; min-width: 90px; height: 30px; margin: 0 1px;',
    '  padding: 0 6px 0 12px; border-radius: 8px 8px 0 0;',
    '  background: #e2e7ea; color: #5d6f76; cursor: pointer; flex-shrink: 0;',
    '}',
    '#folio-tabbar .folio-tab .folio-tab-title { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }',
    '#folio-tabbar .folio-tab .folio-tab-close {',
    '  display: inline-flex; align-items: center; justify-content: center;',
    '  width: 18px; height: 18px; border-radius: 5px; color: #7e929a;',
    '}',
    '#folio-tabbar .folio-tab .folio-tab-close:hover { background: #cfd7db; color: #17242b; }',
    '#folio-tabbar .folio-tab.folio-active { background: #ffffff; color: #17242b; box-shadow: 0 -1px 3px rgba(23,36,43,0.06); }',
    '#folio-tabbar .folio-tab.folio-active .folio-tab-close { color: #5d6f76; }',
    '#folio-tabbar .folio-newtab {',
    '  display: inline-flex; align-items: center; justify-content: center;',
    '  width: 26px; height: 24px; margin: 0 6px 3px; border: none; border-radius: 6px;',
    '  background: transparent; color: #5d6f76; cursor: pointer; flex-shrink: 0;',
    '}',
    '#folio-tabbar .folio-newtab:hover { background: #dde3e6; color: #17242b; }',
    '#folio-tabbar .folio-drag { flex: 1; height: 100%; -webkit-app-region: drag; }',
  ].join('\n')
  document.documentElement.appendChild(style)

  var tablist = bar.querySelector('.folio-tablist')

  function send(action, payload) {
    // preload 桥是唯一可靠通道（sandbox 页面 postMessage 到不了主进程）
    try {
      if (window.folioHost && typeof window.folioHost[action] === 'function') {
        window.folioHost[action](payload)
      }
    } catch (e) { /* ignore */ }
  }

  bar.querySelector('.folio-newtab').addEventListener('click', function () {
    send('newTab')
  })

  /**
   * 由宿主注入的状态更新：{ tabs: [{id,title,url}], activeId, canGoBack, canGoForward }
   */
  window.__folioSetTabs = function (state) {
    tablist.textContent = ''
    ;(state.tabs || []).forEach(function (tab) {
      var el = document.createElement('div')
      el.className = 'folio-tab' + (tab.id === state.activeId ? ' folio-active' : '')
      el.title = tab.url || tab.title || ''

      var title = document.createElement('span')
      title.className = 'folio-tab-title'
      title.textContent = tab.title || '新标签页'
      el.appendChild(title)

      var close = document.createElement('span')
      close.className = 'folio-tab-close'
      close.innerHTML = CLOSE_SVG
      close.addEventListener('click', function (ev) {
        ev.stopPropagation()
        send('closeTab', tab.id)
      })
      el.appendChild(close)

      el.addEventListener('click', function () {
        send('activateTab', tab.id)
      })
      // 鼠标中键点标签：关闭该标签（浏览器习惯）。
      // 用 capture 阶段监听：关闭自己所在 tab 时本页面随 WebContents 销毁，
      // 冒泡阶段监听器可能来不及把 IPC 发出去。
      el.addEventListener('mousedown', function (ev) {
        if (ev.button === 1) {
          ev.preventDefault()
          send('closeTab', tab.id)
        }
      }, true)
      // 阻止中键触发辅助滚动/粘贴等默认行为
      el.addEventListener('auxclick', function (ev) {
        if (ev.button === 1) ev.preventDefault()
      })
      tablist.appendChild(el)
    })
    // 让活动标签尽量可见：新 tab / 切换后若挤出可视区，横向滚动过去
    var activeEl = tablist.querySelector('.folio-active')
    if (activeEl && typeof activeEl.scrollIntoView === 'function') {
      try { activeEl.scrollIntoView({ block: 'nearest', inline: 'nearest' }) } catch (e) { /* ignore */ }
    }
  }

  // 标签很多时：滚轮纵向滚动映射为 tablist 横向滚动（触控板横滑本身已可用）
  tablist.addEventListener(
    'wheel',
    function (ev) {
      if (Math.abs(ev.deltaY) > Math.abs(ev.deltaX)) {
        ev.preventDefault()
        tablist.scrollLeft += ev.deltaY
      }
    },
    { passive: false }
  )

  // 页面文档标题变化实时同步给宿主
  function reportTitle() {
    var t = document.title || '新标签页'
    try {
      if (window.folioHost && typeof window.folioHost.setFolioTitle === 'function') {
        window.folioHost.setFolioTitle(t)
      } else {
        window.postMessage({ __folio: 'setFolioTitle', payload: t }, '*')
      }
    } catch (e) { /* ignore */ }
  }
  if (document.title) reportTitle()
  new MutationObserver(reportTitle).observe(document, { subtree: true, childList: true, characterData: true })
  document.addEventListener('DOMContentLoaded', reportTitle)
  // SPA 直接改 title 的兜底轮询
  setInterval(reportTitle, 1200)
})()