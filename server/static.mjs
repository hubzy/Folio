/**
 * 页面内容托管：/view 预览（CSP sandbox 隔离）与 /raw 下载
 */
import { send, fail } from './http.mjs';
import { readSession } from './auth.mjs';
import { canInspect, canSeePage } from './roles.mjs';
import { getDb, readRevisionHtml } from './store.mjs';
import { repairHtmlAssets } from './html-assets.mjs';

// 开发模式：注入点击取样式脚本，命中元素后通过 postMessage 回传父页面
const INSPECT_SCRIPT = `
<style id="ah-inspect-style">.__ah-hover{outline:2px solid #2f6fed !important;outline-offset:-2px !important;cursor:crosshair !important}</style>
<script>
(function(){
  var hovered = null;
  document.addEventListener('mouseover', function(e){
    if (hovered && hovered.classList) hovered.classList.remove('__ah-hover');
    hovered = e.target;
    if (hovered && hovered.classList) hovered.classList.add('__ah-hover');
  }, true);
  document.addEventListener('mouseout', function(e){
    if (e.target && e.target.classList) e.target.classList.remove('__ah-hover');
  }, true);
  document.addEventListener('click', function(e){
    e.preventDefault();
    e.stopPropagation();
    var el = e.target;
    if (!el || el.nodeType !== 1) return;
    if (hovered && hovered.classList) hovered.classList.remove('__ah-hover');
    var cs = getComputedStyle(el);
    var rect = el.getBoundingClientRect();
    var pick = ['display','position','width','height','padding','margin','fontFamily','fontSize','fontWeight','lineHeight','color','backgroundColor','border','borderRadius','boxShadow','gap','opacity','zIndex'];
    var styles = {};
    pick.forEach(function(k){ styles[k] = cs[k]; });
    parent.postMessage({
      source: 'asset-hub-inspect',
      type: 'element',
      info: {
        tag: el.tagName.toLowerCase(),
        id: el.id || '',
        cls: (typeof el.className === 'string' ? el.className : '').trim(),
        text: (el.textContent || '').replace(/\\s+/g, ' ').trim().slice(0, 80),
        rect: { x: Math.round(rect.left), y: Math.round(rect.top), w: Math.round(rect.width), h: Math.round(rect.height) },
        styles: styles
      }
    }, '*');
  }, true);
  parent.postMessage({ source: 'asset-hub-inspect', type: 'ready' }, '*');
})();
<\/script>`;

// 所有预览辅助片段统一注入 head：正文被截断在标签/属性内部时，插在 body 末尾会被吞成可见乱码。
// 这些片段只监听 window/document，不依赖 body DOM，放在 head 里行为一致。
function injectIntoHead(html, fragment) {
  if (/<head[^>]*>/i.test(html)) return html.replace(/<head[^>]*>/i, match => match + fragment);
  if (/<html[^>]*>/i.test(html)) return html.replace(/<html[^>]*>/i, match => `${match}<head>${fragment}</head>`);
  return fragment + html;
}

function injectInspect(html) {
  return injectIntoHead(html, INSPECT_SCRIPT);
}

// 页面编辑器内嵌预览：固定画布宽度的页面在出现纵向滚动条时容易多出约 15px 横向溢出，
// 这里只对预览 iframe（?frame=1）收口，不影响 /raw 下载与分享出去的真实页面。
const PREVIEW_GUARD = '<style id="ah-preview-guard">html{overflow-x:hidden}body{max-width:100%}</style>';

function injectPreviewGuard(html) {
  return injectIntoHead(html, PREVIEW_GUARD);
}

// 预览 iframe 内的页面也禁用浏览器缩放，避免指针停在预览上时 Ctrl+滚轮/快捷键缩放整个宿主页面
const ZOOM_GUARD = '<script id="ah-zoom-guard">(function(){'
  + 'window.addEventListener("wheel",function(e){if(e.ctrlKey||e.metaKey)e.preventDefault()},{passive:false});'
  + 'window.addEventListener("keydown",function(e){if(!(e.ctrlKey||e.metaKey))return;'
  + 'var k=e.key;if(k==="+"||k==="="||k==="-"||k==="_"||k==="0")e.preventDefault()},true)'
  + '})()</script>';

function injectZoomGuard(html) {
  return injectIntoHead(html, ZOOM_GUARD);
}

// Sandboxed previews have no authenticated app origin. Route internal page links through
// the trusted Folio parent so page-to-page navigation keeps the session without loosening CSP.
const FOLIO_PAGE_NAV = '<script id="folio-page-nav">(function(){'
  + 'function navigate(href){var u;try{u=new URL(href,location.href)}catch(_){return false}'
  + 'var m=u.pathname.match(/^\\/view\\/([^/]+)$/);if(!m)return false;'
  + 'if(window.parent!==window){window.parent.postMessage({source:"folio-preview",type:"navigate-page",pageId:decodeURIComponent(m[1])},"*");return true}'
  + 'location.href=u.pathname+u.search+u.hash;return true}'
  + 'window.__folioNavigatePage=navigate;'
  + 'document.addEventListener("click",function(e){var a=e.target&&e.target.closest?e.target.closest("a[href]"):null;if(!a)return;'
  + 'var u;try{u=new URL(a.href,location.href)}catch(_){return}if(u.origin!==location.origin)return;'
  + 'if(/^\\/view\\/[^/]+$/.test(u.pathname)&&window.parent!==window){e.preventDefault();e.stopPropagation();navigate(u.href)}},true);'
  + '})()</script>';

export async function serveView(req, res, url, pathname) {
  const db = getDb();
  const m = pathname.match(/^\/view\/([^/]+)$/);
  if (!m) return false;
  const me = readSession(req);
  if (!me) {
    send(res, 401, '请先登录资产库。', { 'Content-Type': 'text/plain; charset=utf-8' });
    return true;
  }
  const page = db.pages.find(p => p.id === m[1]);
  // 回收站内的页面也允许预览（与 /raw 一致，仅对「看得到该页面」的人生效），
  // 这样回收站页可以用卡片展示真实缩略图；正式分享/访问入口另有 trashed 拦截。
  if (!page || !canSeePage(me, page)) {
    send(res, 404, '页面不存在。', { 'Content-Type': 'text/plain; charset=utf-8' });
    return true;
  }
  const rev = url.searchParams.get('rev') ? Number(url.searchParams.get('rev')) : page.currentRev;
  if (!page.revs.some(r => r.n === rev)) {
    send(res, 404, '版本不存在', { 'Content-Type': 'text/plain; charset=utf-8' });
    return true;
  }
  const html = await readRevisionHtml(page, rev);
  if (html === null) {
    send(res, 404, '版本文件缺失', { 'Content-Type': 'text/plain; charset=utf-8' });
    return true;
  }
  const inspect = url.searchParams.get('inspect') === '1' && canInspect(me);
  // 历史页面可能引用了 image.png 等相对路径：沙箱 iframe 取不到，统一内嵌修复
  let body = await repairHtmlAssets(page, html);
  // 预览内禁用浏览器缩放（Ctrl/⌘ + 滚轮、+/-/0）
  body = injectZoomGuard(body);
  body = injectIntoHead(body, FOLIO_PAGE_NAV);
  if (url.searchParams.get('frame') === '1') body = injectPreviewGuard(body);
  if (inspect) body = injectInspect(body);
  send(res, 200, body, {
    'Content-Type': 'text/html; charset=utf-8',
    'Content-Security-Policy': "default-src 'self' 'unsafe-inline' data: https:; sandbox allow-scripts",
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    'Cache-Control': 'no-store'
  });
  return true;
}

export async function serveRaw(req, res, url, pathname) {
  const db = getDb();
  const m = pathname.match(/^\/raw\/([^/]+)$/);
  if (!m) return false;
  const me = readSession(req);
  if (!me) return fail(res, 401, '请先登录');
  const page = db.pages.find(p => p.id === m[1]);
  if (!page || !canSeePage(me, page)) return fail(res, 404, '页面不存在');
  const rev = url.searchParams.get('rev') ? Number(url.searchParams.get('rev')) : page.currentRev;
  const html = await readRevisionHtml(page, rev);
  if (html === null) return fail(res, 404, '版本文件缺失');
  // 导出的 HTML 也应自带图片，避免离线打开时丢失 LOGO 等资源
  send(res, 200, await repairHtmlAssets(page, html), {
    'Content-Type': 'text/html; charset=utf-8',
    'Content-Disposition': `attachment; filename="${encodeURIComponent(page.title)}-v${rev}.html"`,
    'X-Content-Type-Options': 'nosniff'
  });
  return true;
}
