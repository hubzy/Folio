'use strict'

const MENU_ID = 'ah-capture-selection'
const MENU_INFO_JSON = 'ah-extract-info-json'
const MENU_INFO_MD = 'ah-extract-info-md'
const MAX_BYTES = 8 * 1024 * 1024

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({
      id: MENU_ID,
      title: '复制选中区域 HTML（AssetHub）',
      contexts: ['selection']
    })
    chrome.contextMenus.create({
      id: MENU_INFO_JSON,
      title: '提取网页字段 JSON（AssetHub）',
      contexts: ['page', 'selection']
    })
    chrome.contextMenus.create({
      id: MENU_INFO_MD,
      title: '复制字段清单 Markdown（AssetHub）',
      contexts: ['page', 'selection']
    })
  })
})

function badge(text) {
  chrome.action.setBadgeText({ text }).catch(() => {})
}

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  if (!tab || !tab.id) return
  const menuId = info.menuItemId
  const isInfo = menuId === MENU_INFO_JSON || menuId === MENU_INFO_MD
  if (menuId !== MENU_ID && !isInfo) return

  try {
    await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['capture-core.js'] })

    if (isInfo) {
      const result = await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        func: async (opts) => {
          const data = window.__ahExtractPageInfo(opts.mode)
          const text = opts.fmt === 'md' ? window.__ahFormatPageInfo(data) : JSON.stringify(data, null, 2)
          await window.__ahWriteTextClipboard(text)
          return { bytes: new Blob([text]).size, fields: data.fields.count }
        },
        args: [{
          fmt: menuId === MENU_INFO_MD ? 'md' : 'json',
          mode: info.selectionText ? 'selection' : 'full'
        }]
      })
      const entry = result && result[0]
      if (entry && entry.error) throw new Error(entry.error.message || '提取失败')
      const content = entry && entry.result
      if (!content) throw new Error('没有提取到网页信息')
      if (content.bytes > MAX_BYTES) throw new Error('提取结果超过 8MB，请缩小选区')
      badge('✓')
      setTimeout(() => badge(''), 1800)
      return
    }

    const result = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: async () => {
        const content = window.__ahCaptureHtml('selection')
        await window.__ahWriteClipboard(content.html, content.title + '\n' + location.href)
        return { bytes: new Blob([content.html]).size }
      }
    })
    const entry = result && result[0]
    if (entry && entry.error) throw new Error(entry.error.message || '采集失败')
    const content = entry && entry.result
    if (!content) throw new Error('没有采集到选中内容')
    if (content.bytes > MAX_BYTES) throw new Error('选中内容超过 8MB，请缩小选区')
    badge('✓')
    setTimeout(() => badge(''), 1800)
  } catch (err) {
    console.error('[AssetHub capture]', err)
    badge('!')
    setTimeout(() => badge(''), 1800)
  }
})
