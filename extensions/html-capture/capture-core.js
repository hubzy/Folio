'use strict'

/** 相对地址转绝对地址；data/blob/javascript/mailto/tel 与锚点原样保留。 */
function ahAbsUrl(raw, base) {
  const value = String(raw == null ? '' : raw).trim()
  if (!value || value.charAt(0) === '#' || /^(data|blob|javascript|mailto|tel):/i.test(value)) return value
  try { return new URL(value, base).href } catch (_) { return value }
}

/**
 * 注入到目标网页执行，必须由调用方用 files 方式注入后再调用 window.__ahCaptureHtml(mode)。
 * 采集「当前渲染后的 DOM」，而不是原始响应，所以 JS 动态生成的内容也会保留。
 */
window.__ahCaptureHtml = function (mode, elements) {
  const base = location.href
  let root

  if (mode === 'elements' && Array.isArray(elements) && elements.length) {
    const doc = document.implementation.createHTMLDocument(document.title || '采集页面')
    const box = document.createElement('div')
    for (const el of elements) {
      if (el && el.nodeType === 1 && el.cloneNode) box.appendChild(el.cloneNode(true))
    }
    doc.body.appendChild(box)
    // 带上原页面的样式，选中区块粘贴后才有原本的观感
    for (const node of document.querySelectorAll('style')) {
      doc.head.appendChild(node.cloneNode(true))
    }
    for (const node of document.querySelectorAll('link[rel~="stylesheet"]')) {
      doc.head.appendChild(node.cloneNode(true))
    }
    root = doc.documentElement
  } else if (mode === 'selection') {
    const selection = window.getSelection()
    if (!selection || selection.rangeCount === 0 || selection.isCollapsed) {
      throw new Error('请先在网页上拖选一段内容，再点「复制选中区域」或右键菜单')
    }
    const doc = document.implementation.createHTMLDocument(document.title || '采集页面')
    const box = document.createElement('div')
    box.appendChild(selection.getRangeAt(0).cloneContents())
    doc.body.appendChild(box)
    // 带上原页面的样式，选中片段粘贴后才有原本的观感
    for (const node of document.querySelectorAll('style')) {
      doc.head.appendChild(node.cloneNode(true))
    }
    for (const node of document.querySelectorAll('link[rel~="stylesheet"]')) {
      doc.head.appendChild(node.cloneNode(true))
    }
    root = doc.documentElement
  } else {
    // 直接复制 <html>，避免从 documentElement 上取 .head/.body（这两个属性只在 document 上）
    root = document.documentElement.cloneNode(true)
  }

  const head = root.querySelector('head')
  if (head) {
    const charset = document.createElement('meta')
    charset.setAttribute('charset', 'utf-8')
    head.insertBefore(charset, head.firstChild)
  }

  const toAbs = (raw) => ahAbsUrl(raw, base)
  const absAttr = (el, name) => {
    const value = el.getAttribute(name)
    if (value != null) el.setAttribute(name, toAbs(value))
  }
  const absList = (el, name) => {
    const value = el.getAttribute(name)
    if (!value || /data:/i.test(value)) return
    el.setAttribute(name, value.replace(/(^|,\s*)([^\s,]+)/g, (all, sep, url) => sep + toAbs(url)))
  }
  const absCss = (css) => String(css || '').replace(
    /url\(\s*(['"]?)([^'")]+)\1\s*\)/gi,
    (all, quote, url) => /^(data|blob):/i.test(url) ? all : 'url(' + quote + toAbs(url) + quote + ')'
  )

  for (const el of root.querySelectorAll('base')) el.remove()
  for (const el of root.querySelectorAll('script')) el.remove()
  for (const el of root.querySelectorAll('*')) {
    for (const name of ['src', 'href', 'action', 'poster', 'data-src', 'xlink:href']) absAttr(el, name)
    absList(el, 'srcset')
    absList(el, 'imagesrcset')
    const style = el.getAttribute('style')
    if (style) el.setAttribute('style', absCss(style))
    for (const attr of Array.from(el.attributes)) {
      if (/^on/i.test(attr.name)) el.removeAttribute(attr.name)
    }
  }
  for (const node of root.querySelectorAll('style')) node.textContent = absCss(node.textContent)

  const titleEl = root.querySelector('title')
  const title = ((titleEl && titleEl.textContent) || document.title || '采集页面').trim()
  const html = '<!doctype html>\n<!-- AssetHub capture | ' + base + ' | ' + new Date().toISOString() + ' -->\n'
    + root.outerHTML
  return { html, title }
}

/** 在页面上下文写剪贴板：页面有焦点，Clipboard API 可用；offscreen 文档没有焦点会失败。 */
window.__ahWriteClipboard = async function (html, text) {
  if (navigator.clipboard && typeof ClipboardItem !== 'undefined') {
    try {
      await navigator.clipboard.write([new ClipboardItem({
        'text/html': new Blob([html], { type: 'text/html' }),
        'text/plain': new Blob([text], { type: 'text/plain' })
      })])
      return true
    } catch (_) { /* 落到 execCommand 兜底 */ }
  }
  const holder = document.createElement('div')
  holder.contentEditable = 'true'
  holder.innerHTML = html
  holder.style.cssText = 'position:fixed;left:-10000px;top:0;width:1px;height:1px;overflow:hidden;opacity:0'
  document.body.appendChild(holder)
  const range = document.createRange()
  range.selectNodeContents(holder)
  const sel = window.getSelection()
  sel.removeAllRanges()
  sel.addRange(range)
  let ok = false
  try { ok = document.execCommand('copy') } finally {
    holder.remove()
    sel.removeAllRanges()
  }
  if (!ok) throw new Error('剪贴板写入失败：页面不允许复制')
  return true
}

/* ---------------- 网页字段 / 信息提取 ---------------- */

/** 只写纯文本剪贴板，避免 JSON 被当成 text/html 粘贴进画布。 */
window.__ahWriteTextClipboard = async function (text) {
  if (navigator.clipboard && navigator.clipboard.writeText) {
    try {
      await navigator.clipboard.writeText(text)
      return true
    } catch (_) { /* 落到 execCommand 兜底 */ }
  }
  const holder = document.createElement('textarea')
  holder.value = text
  holder.setAttribute('readonly', '')
  holder.style.cssText = 'position:fixed;left:-10000px;top:0;width:1px;height:1px;opacity:0'
  document.body.appendChild(holder)
  holder.select()
  let ok = false
  try { ok = document.execCommand('copy') } finally {
    holder.remove()
    window.getSelection().removeAllRanges()
  }
  if (!ok) throw new Error('剪贴板写入失败：页面不允许复制')
  return true
}

/**
 * 从渲染后的 DOM 提取结构化网页信息，供 AI 直接读取字段。
 * mode: 'full' | 'selection' | 'elements'；elements 为原始 DOM 节点数组。
 */
window.__ahExtractPageInfo = function (mode, elements) {
  const base = location.href
  const useElements = mode === 'elements' && Array.isArray(elements) && elements.length > 0
  const roots = useElements
    ? elements.filter(el => el && el.nodeType === 1)
    : [document]

  const MAX_TEXT = 20000
  const MAX_VALUE = 500
  const MAX_CELL = 200
  const MAX_FIELDS = 300
  const MAX_TABLES = 40
  const MAX_ROWS = 5
  const MAX_CELLS = 30
  const MAX_OPTIONS = 100
  const MAX_LINKS = 300
  const MAX_IMAGES = 300
  const MAX_BUTTONS = 200

  const clean = (value, max) => String(value == null ? '' : value).replace(/\s+/g, ' ').trim().slice(0, max || MAX_CELL)
  const clip = (value, max) => String(value == null ? '' : value).replace(/\n{3,}/g, '\n\n').slice(0, max)
  const abs = (value) => ahAbsUrl(value, base)

  function query(selector) {
    const out = []
    for (const root of roots) {
      if (root === document) {
        out.push(...document.querySelectorAll(selector))
      } else {
        if (root.matches && root.matches(selector)) out.push(root)
        out.push(...root.querySelectorAll(selector))
      }
    }
    return Array.from(new Set(out))
  }

  function metaOf(name) {
    const key = name.toLowerCase()
    for (const el of document.querySelectorAll('meta')) {
      if ((el.getAttribute('name') || '').toLowerCase() === key ||
          (el.getAttribute('property') || '').toLowerCase() === key) {
        return clean(el.getAttribute('content'), MAX_VALUE)
      }
    }
    return ''
  }

  function labelFor(el) {
    if (el.labels && el.labels.length) {
      const text = Array.from(el.labels).map(x => clean(x.textContent, MAX_CELL)).filter(Boolean).join(' / ')
      if (text) return text
    }
    if (el.id) {
      for (const label of query('label')) {
        if (label.getAttribute('for') === el.id) return clean(label.textContent, MAX_CELL)
      }
    }
    const labelledBy = el.getAttribute('aria-labelledby')
    if (labelledBy) {
      const parts = labelledBy.split(/\s+/)
        .map(id => document.getElementById(id))
        .filter(Boolean)
        .map(x => clean(x.textContent, MAX_CELL))
        .filter(Boolean)
      if (parts.length) return parts.join(' / ')
    }
    const aria = el.getAttribute('aria-label') || el.getAttribute('title')
    if (aria) return clean(aria, MAX_CELL)
    // 兜底文本必须"像个字段标签"：含中文或字母（挡掉 / 之类纯符号），
    // 且不是分页统计文案（共 N 条、纯数字页码）
    const looksLikeLabel = t => /[\u4e00-\u9fffA-Za-z]/.test(t) &&
      !/^共\s*\d+\s*条$/.test(t) && !/^\d+$/.test(t)
    // 组件库页面（Element UI / layui 等）的标签通常不是 <label>，
    // 而是带 xxx-label class 的元素，或紧邻控件的前一个元素。
    const ownPrev = el.previousElementSibling
    if (ownPrev) {
      const text = clean(ownPrev.textContent, MAX_CELL)
      if (text && text.length <= 30 && looksLikeLabel(text)) return text
    }
    let parent = el.parentElement
    for (let i = 0; parent && i < 4; i += 1, parent = parent.parentElement) {
      const label = parent.querySelector && parent.querySelector('label,[class*="label"]')
      if (label && label !== el) {
        const text = clean(label.textContent, MAX_CELL)
        if (text && looksLikeLabel(text)) return text
      }
      const prev = parent.previousElementSibling
      if (prev) {
        const text = clean(prev.textContent, MAX_CELL)
        // 只接受短文本，避免把整段工具栏当成标签
        if (text && text.length <= 30 && looksLikeLabel(text)) return text
      }
    }
    return ''
  }

  function fieldOf(el, section) {
    const tag = el.tagName.toLowerCase()
    const type = (el.getAttribute('type') || '').toLowerCase()
    let value = ''
    let options = []
    if (tag === 'select') {
      const all = Array.from(el.options || [])
      options = all.slice(0, MAX_OPTIONS).map(o => ({
        text: clean(o.text, MAX_CELL),
        value: String(o.value == null ? '' : o.value).slice(0, MAX_VALUE),
        selected: !!o.selected
      }))
      value = all.filter(o => o.selected).map(o => clean(o.text, MAX_CELL)).join(' / ').slice(0, MAX_VALUE)
    } else if (tag === 'textarea') {
      value = clean(el.value, MAX_VALUE)
    } else if (type === 'checkbox' || type === 'radio') {
      value = String(el.value == null ? '' : el.value).slice(0, MAX_VALUE)
    } else {
      value = clean(el.value, MAX_VALUE)
    }
    const hidden = type === 'hidden' || el.getAttribute('aria-hidden') === 'true' ||
      (el.closest && !!el.closest('[hidden]'))
    const item = {
      tag,
      type,
      section,
      label: labelFor(el),
      name: el.getAttribute('name') || '',
      id: el.id || '',
      placeholder: clean(el.getAttribute('placeholder'), MAX_CELL),
      required: !!(el.required || el.getAttribute('aria-required') === 'true'),
      disabled: !!el.disabled,
      readOnly: !!el.readOnly,
      hidden,
      value,
      autocomplete: el.getAttribute('autocomplete') || ''
    }
    if (options.length) item.options = options
    if (el.options && el.options.length > MAX_OPTIONS) item.optionsTruncated = el.options.length - MAX_OPTIONS
    return item
  }

  function tableOf(el, section) {
    const rows = Array.from(el.querySelectorAll('tr'))
    let headerEls = Array.from(el.querySelectorAll('thead th, thead td'))
    if (!headerEls.length && rows.length) headerEls = Array.from(rows[0].querySelectorAll('th, td'))
    const headers = headerEls.map(x => clean(x.textContent, MAX_CELL))
    const tbodyRows = rows.filter(tr => !tr.closest('thead'))
    const bodyRows = tbodyRows.length ? tbodyRows : rows.slice(1)
    return {
      section,
      caption: clean(el.querySelector('caption') && el.querySelector('caption').textContent, MAX_CELL),
      headers,
      rowCount: bodyRows.length,
      sampleRows: bodyRows.slice(0, MAX_ROWS).map(tr =>
        Array.from(tr.children).slice(0, MAX_CELLS).map(td => clean(td.textContent, MAX_CELL))),
      truncated: bodyRows.length > MAX_ROWS
    }
  }

  const headings = query('h1,h2,h3,h4,h5,h6').map(h => ({
    level: h.tagName.toLowerCase(),
    text: clean(h.textContent, MAX_CELL)
  })).filter(x => x.text)

  const outlineEls = query('h1,h2,h3,h4,h5,h6,input,select,textarea,button,table')
  const fields = []
  const tables = []
  let section = ''
  for (const el of outlineEls) {
    if (/^H[1-6]$/.test(el.tagName)) {
      section = clean(el.textContent, MAX_CELL)
      continue
    }
    const tag = el.tagName.toLowerCase()
    if ((tag === 'input' || tag === 'select' || tag === 'textarea') && fields.length < MAX_FIELDS) {
      fields.push(fieldOf(el, section))
    }
    if (tag === 'table' && tables.length < MAX_TABLES) {
      tables.push(tableOf(el, section))
    }
  }

  const allControls = query('input,select,textarea')
  const allTables = query('table')
  const links = query('a[href]')
  const images = query('img')
  const buttons = query('button,input[type="button"],input[type="submit"],input[type="reset"],a[role="button"]')

  let rawText = ''
  if (useElements) {
    rawText = roots.map(el => el.innerText || el.textContent || '').join('\n')
  } else {
    rawText = (document.body && (document.body.innerText || document.body.textContent)) || ''
  }
  const text = clip(rawText, MAX_TEXT)

  const iconEl = document.querySelector('link[rel~="icon"]')
  const favicon = iconEl ? abs(iconEl.getAttribute('href')) : abs('/favicon.ico')

  return {
    kind: 'asset-hub-page-info',
    version: 2,
    capturedAt: new Date().toISOString(),
    page: {
      url: base,
      title: clean(document.title || (document.querySelector('title') && document.querySelector('title').textContent) || '采集页面', MAX_CELL),
      lang: document.documentElement.lang || '',
      readyState: document.readyState,
      description: metaOf('description'),
      keywords: metaOf('keywords'),
      author: metaOf('author'),
      viewport: metaOf('viewport'),
      favicon
    },
    outline: headings,
    fields: {
      items: fields,
      count: fields.length,
      total: allControls.length,
      truncated: fields.length < allControls.length
    },
    tables: {
      items: tables,
      count: tables.length,
      total: allTables.length,
      truncated: tables.length < allTables.length
    },
    buttons: {
      items: buttons.slice(0, MAX_BUTTONS).map(el => ({
        text: clean(el.innerText || el.textContent || el.value, MAX_CELL),
        aria: clean(el.getAttribute('aria-label'), MAX_CELL),
        title: clean(el.getAttribute('title'), MAX_CELL),
        type: el.getAttribute('type') || '',
        id: el.id || '',
        name: el.getAttribute('name') || ''
      })),
      count: Math.min(buttons.length, MAX_BUTTONS),
      total: buttons.length,
      truncated: buttons.length > MAX_BUTTONS
    },
    links: {
      items: links.slice(0, MAX_LINKS).map(el => ({
        text: clean(el.textContent, MAX_CELL),
        href: abs(el.getAttribute('href')),
        title: clean(el.getAttribute('title'), MAX_CELL),
        target: el.getAttribute('target') || ''
      })),
      count: Math.min(links.length, MAX_LINKS),
      total: links.length,
      truncated: links.length > MAX_LINKS
    },
    images: {
      items: images.slice(0, MAX_IMAGES).map(el => ({
        alt: clean(el.getAttribute('alt'), MAX_CELL),
        src: abs(el.getAttribute('src') || el.getAttribute('data-src')),
        width: el.getAttribute('width') || '',
        height: el.getAttribute('height') || '',
        naturalWidth: el.naturalWidth || 0,
        naturalHeight: el.naturalHeight || 0
      })),
      count: Math.min(images.length, MAX_IMAGES),
      total: images.length,
      truncated: images.length > MAX_IMAGES
    },
    text: {
      content: text,
      length: rawText.length,
      truncated: rawText.length > MAX_TEXT
    }
  }
}

/** 把提取结果渲染成适合直接贴给 AI 的 Markdown 字段清单。 */
window.__ahFormatPageInfo = function (info) {
  if (!info || !info.page) return ''
  const clean = (value, max) => String(value == null ? '' : value).replace(/\s+/g, ' ').trim().slice(0, max || 200)
  const lines = []
  lines.push('# 网页信息提取：' + clean(info.page.title, 120))
  lines.push('')
  lines.push('- URL：' + info.page.url)
  lines.push('- 提取时间：' + info.capturedAt)
  if (info.page.description) lines.push('- 描述：' + clean(info.page.description, 300))
  lines.push('')

  lines.push('## 结构大纲')
  if (info.outline && info.outline.length) {
    for (const h of info.outline) lines.push('- ' + h.level.toUpperCase() + '：' + h.text)
  } else {
    lines.push('- （无标题）')
  }
  lines.push('')

  lines.push('## 字段清单')
  const fields = (info.fields && info.fields.items) || []
  let section = ''
  for (const f of fields) {
    if (f.section && f.section !== section) {
      section = f.section
      lines.push('')
      lines.push('### ' + section)
    }
    const bits = []
    if (f.label) bits.push('标签：' + f.label)
    if (f.name) bits.push('name=' + f.name)
    if (f.id) bits.push('id=' + f.id)
    bits.push('type=' + (f.type || f.tag))
    if (f.required) bits.push('必填')
    if (f.placeholder) bits.push('占位符：' + f.placeholder)
    if (f.hidden) bits.push('隐藏')
    lines.push('- ' + (bits.join(' · ') || f.tag))
    if (f.value) lines.push('  - 当前值：' + clean(f.value, 300))
    if (f.options && f.options.length) {
      lines.push('  - 选项：' + f.options.slice(0, 50).map(o => o.text + (o.selected ? '（选中）' : '')).join(' / '))
      if (f.optionsTruncated) lines.push('  - 其余 ' + f.optionsTruncated + ' 个选项已省略')
    }
  }
  if (!fields.length) lines.push('- （未发现表单字段）')
  lines.push('')

  lines.push('## 表格')
  const tables = (info.tables && info.tables.items) || []
  for (const t of tables) {
    lines.push('')
    lines.push('### ' + (t.caption || t.section || '表格'))
    if (t.headers.length) lines.push('- 列：' + t.headers.join(' | '))
    lines.push('- 行数：' + t.rowCount + (t.truncated ? '（仅展示前 ' + t.sampleRows.length + ' 行）' : ''))
    for (const row of t.sampleRows) lines.push('  - ' + row.join(' | '))
  }
  if (!tables.length) lines.push('- （未发现表格）')
  lines.push('')

  lines.push('## 按钮')
  const buttons = (info.buttons && info.buttons.items) || []
  lines.push(buttons.length
    ? buttons.map(b => '- ' + (b.text || b.aria || b.title || b.name || b.id || b.type || 'button')).join('\n')
    : '- （未发现按钮）')
  lines.push('')

  lines.push('## 正文节选')
  lines.push('```text')
  lines.push(info.text && info.text.content ? info.text.content : '')
  lines.push('```')
  if (info.text && info.text.truncated) lines.push('（正文共 ' + info.text.length + ' 字符，此处仅保留前 20000 字符）')
  return lines.join('\n')
}
