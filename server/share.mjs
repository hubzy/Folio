/**
 * 只读分享：分享数据组装、分享 API 与嵌入页正文
 *
 * 本模块不再输出任何界面 HTML/CSS：非嵌入分享页由 SPA 兜底，
 * 嵌入请求只返回被管理的页面正文，失效时返回 410 纯文本原因。
 */
import { send, sendJson, fail } from './http.mjs';
import { getDb, saveDb, readRevisionHtml } from './store.mjs';
import { repairHtmlAssets } from './html-assets.mjs';

export function isShareValid(share) {
  if (!share || !share.enabled) return false;
  if (share.expiresAt && new Date(share.expiresAt).getTime() <= Date.now()) return false;
  return true;
}

export function sharePageMeta(page) {
  const db = getDb();
  return {
    id: page.id,
    projectId: page.projectId,
    groupId: page.groupId,
    title: page.title,
    kind: page.kind,
    state: page.state,
    viewportW: page.viewportW,
    viewportH: page.viewportH,
    currentRev: page.currentRev,
    bytes: page.bytes,
    createdAt: page.createdAt,
    updatedAt: page.updatedAt,
    revs: (page.revs || []).map(r => ({ n: r.n, bytes: r.bytes, hash: r.hash, note: r.note, actor: r.actor, restoredFrom: r.restoredFrom, createdAt: r.createdAt })),
    tags: db.pageTags.filter(pt => pt.pageId === page.id).map(pt => pt.tagId),
    externalDeps: page.externalDeps || []
  };
}

export function shareProjectMeta(project, pages) {
  return {
    id: project.id,
    name: project.name,
    color: project.color,
    visibility: project.visibility,
    status: project.status,
    createdAt: project.createdAt,
    updatedAt: project.updatedAt,
    pageCount: pages.length,
    groupCount: new Set(pages.map(p => p.groupId)).size
  };
}

export function shareWorkspace(share) {
  const db = getDb();
  if (!isShareValid(share)) return null;
  let project;
  let pages;
  if (share.scope === 'page') {
    const page = db.pages.find(p => p.id === share.targetId);
    if (!page || page.trashedAt) return null;
    project = db.projects.find(p => p.id === page.projectId);
    pages = [page];
  } else {
    project = db.projects.find(p => p.id === share.targetId);
    if (!project) return null;
    pages = db.pages
      .filter(p => p.projectId === project.id && !p.trashedAt)
      .sort((a, b) => (a.sort || 0) - (b.sort || 0) || String(a.title).localeCompare(String(b.title), 'zh'));
    if (!pages.length) return null;
  }
  if (!project) return null;
  const groups = db.groups.filter(g => g.projectId === project.id);
  return {
    share: {
      token: share.token,
      scope: share.scope,
      mode: share.mode,
      expiresAt: share.expiresAt,
      targetId: share.targetId
    },
    workspace: { name: db.workspace.name },
    project: shareProjectMeta(project, pages),
    groups: groups.map(g => ({ id: g.id, projectId: g.projectId, name: g.name, sort: g.sort, isDefault: g.isDefault })),
    pages: pages.map(sharePageMeta),
    tags: db.tags.map(t => ({ id: t.id, name: t.name, color: t.color, type: t.type })),
    activePageId: pages[0]?.id || null
  };
}

export async function handleShareApi(req, res, url) {
  const db = getDb();
  const pathname = url.pathname;
  let m = pathname.match(/^\/api\/share\/([^/]+)$/);
  if (m && req.method === 'GET') {
    const share = db.shares.find(s => s.token === m[1]);
    const data = shareWorkspace(share);
    if (!data) return fail(res, 410, '链接已失效');
    return sendJson(res, 200, data);
  }
  m = pathname.match(/^\/api\/share\/([^/]+)\/pages\/([^/]+)$/);
  if (m && req.method === 'GET') {
    const share = db.shares.find(s => s.token === m[1]);
    if (!isShareValid(share)) return fail(res, 410, '链接已失效');
    const page = db.pages.find(p => p.id === m[2]);
    if (!page || page.trashedAt) return fail(res, 404, '页面不存在或已移入回收站');
    if (share.scope === 'page' && page.id !== share.targetId) return fail(res, 403, '该页面不在分享范围内');
    const targetPage = share.scope === 'page' ? db.pages.find(p => p.id === share.targetId) : null;
    const projectId = targetPage ? targetPage.projectId : share.targetId;
    if (page.projectId !== projectId) return fail(res, 403, '该页面不在分享范围内');
    return sendJson(res, 200, {
      page: sharePageMeta(page),
      revisions: (page.revs || []).map(r => ({ n: r.n, bytes: r.bytes, hash: r.hash, note: r.note, actor: r.actor, restoredFrom: r.restoredFrom, createdAt: r.createdAt }))
    });
  }
  return fail(res, 404, '分享接口不存在');
}

// 分享嵌入页失效：仅返回纯文本原因，不带任何界面样式
function shareGone(res, reason) {
  send(res, 410, reason, { 'Content-Type': 'text/plain; charset=utf-8' });
  return true;
}

/**
 * 只读分享嵌入页（/s/:token/:pageId?embed=1）。
 * 非嵌入请求返回 false，由 server.mjs 交给 SPA 路由渲染。
 */
export async function serveShare(req, res, url, pathname, embedOnly = false) {
  const db = getDb();
  const m = pathname.match(/^\/s\/([^/]+)(?:\/([^/]+))?$/);
  if (!m) return false;
  // 只接管 ?embed=1 的只读内容请求，其余 /s/ 交给前端路由渲染
  if (embedOnly && url.searchParams.get('embed') !== '1') return false;
  const share = db.shares.find(s => s.token === m[1]);
  if (!isShareValid(share)) return shareGone(res, '分享链接已失效');
  share.hits = (share.hits || 0) + 1;
  saveDb();

  if (share.scope === 'page') {
    const page = db.pages.find(p => p.id === share.targetId);
    if (!page || page.trashedAt) return shareGone(res, '分享的页面已被移入回收站');
  } else {
    const project = db.projects.find(p => p.id === share.targetId);
    if (!project) return shareGone(res, '分享的项目不存在');
    const count = db.pages.filter(p => p.projectId === project.id && !p.trashedAt).length;
    if (!count) return shareGone(res, '该项目暂无页面');
  }

  const data = shareWorkspace(share);
  if (!data) return shareGone(res, '分享内容不存在');
  const pageId = m[2] || share.targetId;
  const page = db.pages.find(p => p.id === pageId && !p.trashedAt);
  const allowed = page && (share.scope === 'page' ? page.id === share.targetId : page.projectId === data.project.id);
  if (!allowed) return shareGone(res, '页面不在分享范围内');
  const rev = url.searchParams.get('rev') ? Number(url.searchParams.get('rev')) : page.currentRev;
  const html = await readRevisionHtml(page, rev);
  if (html === null) return shareGone(res, '页面内容不存在');
  // 分享页在沙箱内运行：把相对路径图片内嵌，避免 LOGO 等资源 404
  const body = await repairHtmlAssets(page, html);
  send(res, 200, body, {
    'Content-Type': 'text/html; charset=utf-8',
    'Content-Security-Policy': "default-src 'self' 'unsafe-inline' data: https:; sandbox allow-scripts",
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    'Cache-Control': 'no-store'
  });
  return true;
}
