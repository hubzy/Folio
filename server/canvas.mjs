/**
 * 画布 API：自由布局元素（页面卡片/文字/图片）与连线的读写。
 *
 * 元素统一存于 db.canvasItems，连线存于 db.canvasEdges；两者都随 db.sqlite
 * 一起持久化。位置更新走 PATCH /items/:id 或批量接口，前端拖动结束后调用，
 * 并用 updatedAt 做乐观锁，避免多端同时编辑时旧请求覆盖新位置。
 * 图片支持外链（content 直接存 http(s)/data URL）与本地上传（存 data/canvas-assets）。
 */
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { MAX_HTML_BYTES } from './config.mjs';
import { teamPath } from './context.mjs';
import { uid, nowIso } from './util.mjs';
import { send, sendJson, fail, readJson, readBinary } from './http.mjs';
import {
  getDb, saveDb, addRevision, defaultGroup, extractHtml, stateFor, readRevisionHtml, touchProject
} from './store.mjs';
import { canWrite, guardProject, guardEntity, guardProjectScope } from './roles.mjs';

const assetsDir = () => teamPath('canvas-assets');
const ITEM_TYPES = new Set(['page', 'text', 'image']);
const MAX_IMAGE_BYTES = 6 * 1024 * 1024;
/** 单次复制/粘贴的节点上限，避免一次请求携带超大画布 */
const MAX_CLONE_ITEMS = 100;
const MAX_CLONE_EDGES = 500;
const MIME_EXT = {
  'image/png': '.png', 'image/jpeg': '.jpg', 'image/gif': '.gif',
  'image/webp': '.webp', 'image/svg+xml': '.svg'
};
const EXT_MIME = Object.fromEntries(Object.entries(MIME_EXT).map(([k, v]) => [v, k]));

function num(v, fallback = 0) {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

function sanitizeStyle(style) {
  if (!style || typeof style !== 'object' || Array.isArray(style)) return null;
  const out = {};
  for (const key of ['color', 'fontSize', 'fontWeight', 'textAlign', 'background', 'radius', 'objectFit']) {
    if (style[key] !== undefined) out[key] = style[key];
  }
  return Object.keys(out).length ? out : null;
}

function sanitizeMeta(meta) {
  if (!meta || typeof meta !== 'object' || Array.isArray(meta)) return null;
  // meta 保持开放结构供画布扩展使用；仅限制体积
  const json = JSON.stringify(meta);
  if (json.length > 20000) return null;
  return meta;
}

/** 复制节点时深拷贝 style/meta，避免源节点与副本共享同一对象引用 */
function cloneJson(value) {
  if (value == null) return null;
  try { return JSON.parse(JSON.stringify(value)); } catch { return null; }
}

/**
 * 外部粘贴的 HTML：完整文档原样保留，片段包装成一份可独立渲染的文档。
 * 只做包装与体积限制，不解析、不主动请求其中的外链资源。
 */
function normalizePastedHtml(input) {
  const src = String(input || '');
  if (/<!doctype\s+html/i.test(src) || /<html[\s>]/i.test(src)) return src;
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>粘贴页面</title></head>`
    + `<body style="margin:0;font-family:'Noto Sans SC','PingFang SC',sans-serif">${src}</body></html>`;
}

/**
 * 新建空白页的占位内容。
 * 用一张温暖的空状态页替代冷冰冰的「空白页面 · 标题」，同时也作为旧空白页升级模板。
 */
export function blankPageHtml(title = '未命名页面') {
  const safe = String(title).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  return `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><title>${safe}</title>
<style>
*{box-sizing:border-box}
body{margin:0;min-height:900px;display:flex;align-items:center;justify-content:center;
background:radial-gradient(900px 520px at 50% 0%,#eef4ff 0%,#f7f9fc 48%,#f1f4f8 100%);
font-family:'Noto Sans SC','PingFang SC','Microsoft YaHei',sans-serif;color:#2b3648}
.empty{max-width:620px;padding:56px 40px;text-align:center}
.spark{width:64px;height:64px;margin:0 auto 26px;border-radius:20px;display:flex;align-items:center;justify-content:center;
background:linear-gradient(135deg,#eaf1ff,#f7faff);border:1px solid #dbe6fb;color:#2f6fed;
box-shadow:0 10px 30px rgba(47,111,237,.12)}
h1{margin:0 0 16px;font-size:30px;font-weight:600;letter-spacing:.4px}
p{margin:0 auto;max-width:520px;font-size:15px;line-height:1.9;color:#6b7789}
.tips{display:flex;gap:10px;justify-content:center;flex-wrap:wrap;margin-top:30px}
.tip{padding:8px 15px;border-radius:999px;background:#fff;border:1px solid #e3e9f2;font-size:13px;color:#5b6778}
.note{margin-top:22px;font-size:12px;color:#9aa4b2}
</style></head>
<body data-width="1440" data-height="900">
<div class="empty">
<div class="spark"><svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor"
stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v3.2M12 17.8V21M3 12h3.2M17.8 12H21
M5.6 5.6l2.3 2.3M16.1 16.1l2.3 2.3M18.4 5.6l-2.3 2.3M7.9 16.1l-2.3 2.3"/></svg></div>
<h1>这里还是一张白纸</h1>
<p>不着急填满它。可以导入 HTML 页面，也可以从一张画布卡片开始逐步整理。</p>
<div class="tips"><span class="tip">一句话生成整页</span><span class="tip">从 HTML 开始</span><span class="tip">拖入素材继续编排</span></div>
<div class="note">也可以直接编辑 HTML，从标题、导航或一张主图开始。</div>
</div>
</body></html>`;
}

function itemForClient(item) {
  return { ...item };
}

/**
 * 画布只返回仍然可见的节点：
 * 页面节点必须指向当前项目里未删除且存在的页面，避免回收站页面继续出现在画布上。
 */
function visibleCanvasItems(db, projectId) {
  const livePages = new Set(
    db.pages.filter(p => p.projectId === projectId && !p.trashedAt).map(p => p.id)
  );
  return db.canvasItems.filter(item =>
    item.projectId === projectId
    && (item.type !== 'page' || Boolean(item.refId && livePages.has(item.refId)))
  );
}

/** 连线只在两端节点都可见时返回，避免指向已删除页面节点的悬空连线 */
function visibleCanvasEdges(db, projectId, items) {
  const ids = new Set(items.map(item => item.id));
  return db.canvasEdges.filter(edge =>
    edge.projectId === projectId && ids.has(edge.fromId) && ids.has(edge.toId)
  );
}

/**
 * 维护「页面与画布节点 1:1」不变量：
 * 项目里每个未删除页面都必须有且展示一个画布节点，缺失的自动补到现有节点右侧的空位。
 * 返回本次补齐的节点数。
 */
export async function ensureAllPagesOnCanvas(db, projectId, actorId) {
  const livePages = db.pages.filter(p => p.projectId === projectId && !p.trashedAt);
  if (!livePages.length) return 0;

  const bound = new Set(
    db.canvasItems
      .filter(item => item.projectId === projectId && item.type === 'page' && item.refId)
      .map(item => item.refId)
  );
  const missing = livePages.filter(page => !bound.has(page.id));
  if (!missing.length) return 0;

  const existing = db.canvasItems.filter(item => item.projectId === projectId);
  const startX = existing.length
    ? Math.max(...existing.map(item => (Number(item.x) || 0) + (Number(item.w) || 0))) + 80
    : 40;
  const startY = existing.length ? Math.min(...existing.map(item => Number(item.y) || 0)) : 40;
  let maxZ = existing.reduce((max, item) => Math.max(max, Number(item.z) || 0), 0);
  let x = startX;
  let y = startY;
  let rowH = 0;
  const now = nowIso();

  missing.forEach((page, index) => {
    if (index > 0 && index % 3 === 0) {
      x = startX;
      y += rowH + 80;
      rowH = 0;
    }
    const vw = Number(page.viewportW) || 1440;
    const vh = Number(page.viewportH) || 900;
    const w = 800;
    const h = Math.max(200, Math.round(w * vh / vw));
    maxZ += 1;
    db.canvasItems.push({
      id: uid('ci_'),
      projectId,
      type: 'page',
      refId: page.id,
      title: page.title,
      content: '',
      x,
      y,
      w,
      h,
      z: maxZ,
      style: null,
      meta: { ensuredBy: 'canvas-invariant' },
      createdBy: actorId,
      createdAt: now,
      updatedAt: now
    });
    x += w + 64;
    rowH = Math.max(rowH, h);
  });

  await saveDb();
  return missing.length;
}

/**
 * 处理画布 API。返回 true 表示已处理；false 表示不属于本模块。
 * me 由 api.mjs 完成鉴权后传入。
 */
export async function handleCanvasApi(req, res, url, me) {
  const pathname = url.pathname;
  const method = req.method;
  const db = getDb();

  // 本地图片：上传与读取
  if (pathname === '/api/canvas/asset' && method === 'POST') {
    if (!canWrite(me)) return fail(res, 403, '当前角色不能上传图片'), true;
    const contentType = String(req.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
    if (!MIME_EXT[contentType]) return fail(res, 400, '仅支持 png/jpeg/gif/webp/svg 图片'), true;
    let buf;
    try { buf = await readBinary(req, MAX_IMAGE_BYTES); }
    catch { return fail(res, 413, '图片过大'), true; }
    if (!buf.length) return fail(res, 400, '图片内容为空'), true;
    const id = uid('img_');
    const ext = MIME_EXT[contentType];
    await fsp.mkdir(assetsDir(), { recursive: true, mode: 0o700 });
    await fsp.writeFile(path.join(assetsDir(), id + ext), buf);
    return sendJson(res, 200, { ok: true, url: `/api/canvas/asset/${id}${ext}` }), true;
  }

  let m = pathname.match(/^\/api\/canvas\/asset\/([^/]+)$/);
  if (m && method === 'GET') {
    const name = m[1];
    if (!/^img_[a-f0-9]+\.(png|jpg|gif|webp|svg)$/i.test(name)) return fail(res, 400, '非法图片名'), true;
    const file = path.join(assetsDir(), name);
    try {
      const data = await fsp.readFile(file);
      const mime = EXT_MIME[path.extname(name).toLowerCase()] || 'application/octet-stream';
      send(res, 200, data, { 'Content-Type': mime, 'Cache-Control': 'public, max-age=86400', 'X-Content-Type-Options': 'nosniff' });
    } catch {
      return fail(res, 404, '图片不存在'), true;
    }
    return true;
  }

  // 读取项目画布
  m = pathname.match(/^\/api\/canvas\/([^/]+)$/);
  if (m && method === 'GET') {
    const project = db.projects.find(p => p.id === m[1] || p.slug === m[1]);
    if (!guardProject(res, me, project)) return true;
    // 不变量：画布必须展示项目里的所有页面；历史缺失节点在这里补齐（仅写权限成员触发）
    if (canWrite(me)) await ensureAllPagesOnCanvas(db, project.id, me.id);
    const items = visibleCanvasItems(db, project.id);
    return sendJson(res, 200, {
      ok: true,
      items: items.map(itemForClient),
      edges: visibleCanvasEdges(db, project.id, items)
    }), true;
  }

  // 右键创建页面节点：一步创建「空白页面 + 画布 page 元素」，用于工作流式编排。
  // 也用于粘贴外部 HTML：body.html 有值时以该内容作为页面初始版本。
  // 空白页面可在页面编辑器里继续完善。
  if (pathname === '/api/canvas/page' && method === 'POST') {
    const body = await readJson(req);
    const project = db.projects.find(p => p.id === body.projectId);
    if (!guardProject(res, me, project, { write: true, allowArchived: false })) return true;

    const rawHtml = body.html != null ? String(body.html) : '';
    if (rawHtml && Buffer.byteLength(rawHtml, 'utf8') > MAX_HTML_BYTES) {
      return fail(res, 413, '页面内容超过 8MB 限制'), true;
    }
    const html = rawHtml ? normalizePastedHtml(rawHtml) : '';
    const ex = html ? extractHtml(html) : null;

    const title = (String(body.title || '').trim() || ex?.title || '未命名页面').slice(0, 120);
    const group = db.groups.find(g => g.id === body.groupId && g.projectId === project.id) || defaultGroup(project.id);
    if (!group) return fail(res, 400, '项目缺少默认分组'), true;
    const blankHtml = blankPageHtml(title);
    const baseHtml = html || blankHtml;
    const meta = ex || extractHtml(blankHtml);
    const now = nowIso();
    const page = {
      id: uid('pg_'), projectId: project.id, groupId: group.id, title,
      kind: 'other', state: 'draft',
      viewportW: meta.viewportW, viewportH: meta.viewportH,
      renderHints: { fontStack: 'Noto Sans SC, PingFang SC, sans-serif', dpr: 1, bg: '#f3f5f8' },
      selfContained: meta.selfContained, externalDeps: meta.externalDeps, textIndex: meta.textIndex,
      bytes: meta.bytes, currentRev: 0, revs: [],
      sort: db.pages.filter(p => p.groupId === group.id).length,
      thumbState: 'dirty', thumbDirtyAt: now, createdBy: me.id, createdAt: now, updatedAt: now, trashedAt: null
    };
    db.pages.push(page);
    // 粘贴的真实 HTML 不是占位版本，后续保存会正常追加版本
    await addRevision(page, baseHtml, { note: html ? '粘贴创建' : '画布创建', actor: me.id, placeholder: !html });

    const item = {
      id: uid('ci_'), projectId: project.id, type: 'page', refId: page.id, title, content: '',
      x: num(body.x), y: num(body.y), w: Math.max(40, num(body.w, 461)), h: Math.max(24, num(body.h, 288)),
      z: num(body.z, db.canvasItems.filter(c => c.projectId === project.id).length),
      style: null, meta: sanitizeMeta(body.meta), createdBy: me.id, createdAt: now, updatedAt: now
    };
    db.canvasItems.push(item);
    await saveDb();
    return sendJson(res, 200, { ok: true, page, item: itemForClient(item), state: stateFor(me) }), true;
  }

  // 首次进入项目：把旧版自动布局一次性物化为画布元素
  if (pathname === '/api/canvas/items/materialize' && method === 'POST') {
    const body = await readJson(req);
    const project = db.projects.find(p => p.id === body.projectId);
    if (!guardProject(res, me, project, { write: true, allowArchived: false })) return true;
    // 已有元素则不重复物化（幂等）
    if (db.canvasItems.some(c => c.projectId === project.id)) {
      return sendJson(res, 200, { ok: true, items: visibleCanvasItems(db, project.id).map(itemForClient) }), true;
    }
    const frames = Array.isArray(body.items) ? body.items.slice(0, 500) : [];
    const now = nowIso();
    const created = [];
    frames.forEach((f, index) => {
      const item = {
        id: uid('ci_'), projectId: project.id, type: 'page',
        refId: f.refId || null, title: f.title || '', content: '',
        x: num(f.x), y: num(f.y), w: Math.max(40, num(f.w, 320)), h: Math.max(24, num(f.h, 200)),
        z: num(f.z, index), style: null, meta: null,
        createdBy: me.id, createdAt: now, updatedAt: now
      };
      if (!item.refId || !db.pages.some(p => p.id === item.refId && p.projectId === project.id && !p.trashedAt)) return;
      db.canvasItems.push(item);
      created.push(item);
    });
    await saveDb();
    return sendJson(res, 200, { ok: true, items: created.map(itemForClient) }), true;
  }

  // 批量更新位置/内容：拖动结束防抖提交，或首次自动物化布局
  if (pathname === '/api/canvas/items/batch' && method === 'POST') {
    const body = await readJson(req);
    if (!guardProjectScope(res, body.projectId)) return true;
    const project = db.projects.find(p => p.id === body.projectId);
    if (!guardProject(res, me, project, { write: true, allowArchived: false })) return true;
    const updates = Array.isArray(body.items) ? body.items : [];
    const targets = updates
      .map(up => ({ up, item: db.canvasItems.find(c => c.id === up.id) }))
      .filter(target => target.item);

    // 整批先鉴权再写入，避免后面的越权元素导致前面的元素已被修改。
    for (const { item } of targets) {
      if (!guardEntity(res, me, item, {
        write: true, allowArchived: false, expectedProjectId: project.id
      })) return true;
    }

    const removed = [];
    const now = nowIso();
    for (const { up, item } of targets) {
      if (up.expectedUpdatedAt && item.updatedAt && up.expectedUpdatedAt !== item.updatedAt) {
        removed.push({ id: item.id, conflict: true, current: itemForClient(item) });
        continue;
      }
      if (up.x !== undefined) item.x = num(up.x, item.x);
      if (up.y !== undefined) item.y = num(up.y, item.y);
      if (up.w !== undefined) item.w = Math.max(40, num(up.w, item.w));
      if (up.h !== undefined) item.h = Math.max(24, num(up.h, item.h));
      if (up.z !== undefined) item.z = num(up.z, item.z);
      if (up.title !== undefined) item.title = String(up.title).slice(0, 200);
      if (up.content !== undefined) item.content = String(up.content).slice(0, 200000);
      if (up.style !== undefined) item.style = sanitizeStyle(up.style) || item.style;
      if (up.meta !== undefined) item.meta = sanitizeMeta(up.meta) || item.meta;
      item.updatedAt = now;
    }
    await saveDb();
    return sendJson(res, 200, {
      ok: true,
      conflicts: removed,
      items: visibleCanvasItems(db, project.id).map(itemForClient)
    }), true;
  }

  // 复制/粘贴节点：以服务端源记录为准，重新生成节点与连线 ID。
  // 跨项目时页面卡片需要深拷贝当前 HTML 到目标项目，避免目标节点继续引用源项目资源。
  if (pathname === '/api/canvas/clone' && method === 'POST') {
    const body = await readJson(req);
    const sourceProject = db.projects.find(p => p.id === body.sourceProjectId);
    // 源只要求可读：私有项目越权取用在这里被拒绝
    if (!guardProject(res, me, sourceProject)) return true;
    const targetProject = db.projects.find(p => p.id === body.targetProjectId);
    if (!guardProject(res, me, targetProject, { write: true, allowArchived: false })) return true;

    const wanted = Array.isArray(body.items) ? body.items.slice(0, MAX_CLONE_ITEMS) : [];
    if (!wanted.length) return fail(res, 400, '没有可复制的节点'), true;

    const sources = [];
    for (const entry of wanted) {
      const item = db.canvasItems.find(c => c.id === entry.id && c.projectId === sourceProject.id);
      if (!item) return fail(res, 400, '复制源节点不存在或不属于源项目'), true;
      sources.push({ item, x: num(entry.x, item.x), y: num(entry.y, item.y) });
    }

    const sameProject = sourceProject.id === targetProject.id;
    const group = defaultGroup(targetProject.id);
    if (!group) return fail(res, 400, '目标项目缺少默认分组'), true;

    // 跨项目：先预检所有页面源可读、HTML 可用，再统一创建，避免半成品
    const pageSources = new Map();
    if (!sameProject) {
      for (const { item } of sources) {
        if (item.type !== 'page' || !item.refId || pageSources.has(item.refId)) continue;
        const page = db.pages.find(p => p.id === item.refId && p.projectId === sourceProject.id && !p.trashedAt);
        // 已删除页面的节点不参与复制，避免卡住整个复制流程
        if (!page) continue;
        const html = await readRevisionHtml(page, page.currentRev);
        if (!html) return fail(res, 400, '页面内容不可用'), true;
        pageSources.set(item.refId, { page, html });
      }
    }

    const now = nowIso();
    const pageIdMap = new Map();
    const createdPages = [];
    for (const [sourcePageId, { page, html }] of pageSources) {
      const ex = extractHtml(html);
      const copy = {
        id: uid('pg_'), projectId: targetProject.id, groupId: group.id,
        title: String(page.title || ex.title || '复制页面').slice(0, 120),
        kind: page.kind || 'other', state: 'draft',
        viewportW: ex.viewportW, viewportH: ex.viewportH,
        renderHints: cloneJson(page.renderHints),
        selfContained: ex.selfContained, externalDeps: ex.externalDeps, textIndex: ex.textIndex,
        bytes: ex.bytes, currentRev: 0, revs: [],
        sort: db.pages.filter(p => p.groupId === group.id).length,
        thumbState: 'dirty', thumbDirtyAt: now,
        createdBy: me.id, createdAt: now, updatedAt: now, trashedAt: null
      };
      db.pages.push(copy);
      await addRevision(copy, html, { note: `从项目「${sourceProject.name}」复制`, actor: me.id });
      pageIdMap.set(sourcePageId, copy.id);
      createdPages.push(copy);
    }

    let z = db.canvasItems.filter(c => c.projectId === targetProject.id).length;
    const idMap = new Map();
    const createdItems = [];
    for (const { item, x, y } of sources) {
      let refId = null;
      if (item.type === 'page') {
        refId = sameProject ? item.refId : (pageIdMap.get(item.refId) || null);
        const alive = refId && db.pages.some(p => p.id === refId && p.projectId === targetProject.id && !p.trashedAt);
        if (!alive) continue;
      }
      const next = {
        id: uid('ci_'), projectId: targetProject.id, type: item.type,
        refId,
        title: String(item.title || '').slice(0, 200),
        content: String(item.content || '').slice(0, 200000),
        x: Math.round(x), y: Math.round(y),
        w: Math.max(40, num(item.w, 320)), h: Math.max(24, num(item.h, 200)),
        z: z++,
        style: cloneJson(sanitizeStyle(item.style)),
        meta: cloneJson(sanitizeMeta(item.meta)),
        createdBy: me.id, createdAt: now, updatedAt: now
      };
      db.canvasItems.push(next);
      idMap.set(item.id, next.id);
      createdItems.push(next);
    }

    const createdEdges = [];
    for (const edge of Array.isArray(body.edges) ? body.edges.slice(0, MAX_CLONE_EDGES) : []) {
      const fromId = idMap.get(edge.fromId);
      const toId = idMap.get(edge.toId);
      // 只保留两端都被复制的连线；目标节点仍须满足「终点必须是页面节点」的规则
      if (!fromId || !toId) continue;
      const to = db.canvasItems.find(c => c.id === toId);
      if (!to || to.type !== 'page') continue;
      const record = {
        id: uid('ce_'), projectId: targetProject.id, fromId, toId,
        label: edge.label != null ? String(edge.label).slice(0, 200) : '',
        style: cloneJson(sanitizeStyle(edge.style)), meta: cloneJson(sanitizeMeta(edge.meta)),
        createdBy: me.id, createdAt: now, updatedAt: now
      };
      db.canvasEdges.push(record);
      createdEdges.push(record);
    }

    await touchProject(targetProject.id);
    await saveDb();
    return sendJson(res, 200, {
      ok: true,
      items: createdItems.map(itemForClient),
      edges: createdEdges,
      pages: createdPages.map(p => p.id)
    }), true;
  }

  // 新增元素 / 连线
  if (pathname === '/api/canvas/items' && method === 'POST') {
    const body = await readJson(req);
    const project = db.projects.find(p => p.id === body.projectId);
    if (!guardProject(res, me, project, { write: true, allowArchived: false })) return true;
    const type = String(body.type || '');
    if (!ITEM_TYPES.has(type)) return fail(res, 400, '元素类型不支持'), true;
    const now = nowIso();
    const item = {
      id: uid('ci_'),
      projectId: project.id,
      type,
      refId: type === 'page' ? (body.refId || null) : null,
      title: body.title != null ? String(body.title).slice(0, 200) : '',
      content: body.content != null ? String(body.content).slice(0, 200000) : '',
      x: num(body.x), y: num(body.y),
      w: Math.max(40, num(body.w, 320)), h: Math.max(24, num(body.h, 200)),
      z: num(body.z, db.canvasItems.filter(c => c.projectId === project.id).length),
      style: sanitizeStyle(body.style),
      meta: sanitizeMeta(body.meta),
      createdBy: me.id, createdAt: now, updatedAt: now
    };
    if (type === 'page') {
      if (!item.refId || !db.pages.some(p => p.id === item.refId && p.projectId === project.id && !p.trashedAt)) {
        return fail(res, 400, '页面不存在或已删除'), true;
      }
    }
    db.canvasItems.push(item);
    await saveDb();
    return sendJson(res, 200, { ok: true, item: itemForClient(item) }), true;
  }

  if (pathname === '/api/canvas/edges' && method === 'POST') {
    const body = await readJson(req);
    const project = db.projects.find(p => p.id === body.projectId);
    if (!guardProject(res, me, project, { write: true, allowArchived: false })) return true;
    const from = db.canvasItems.find(c => c.id === body.fromId);
    const to = db.canvasItems.find(c => c.id === body.toId);
    if (!guardEntity(res, me, from, { expectedProjectId: project.id, notFoundMessage: '连线起点不存在' })) return true;
    if (!guardEntity(res, me, to, { expectedProjectId: project.id, notFoundMessage: '连线终点不存在' })) return true;
    // 工作流规则：任意节点可作为起点，但只有页面节点能作为终点
    if (to.type !== 'page') return fail(res, 400, '连线目标必须是页面节点'), true;
    const now = nowIso();
    const edge = {
      id: uid('ce_'), projectId: project.id,
      fromId: from.id, toId: to.id,
      label: body.label != null ? String(body.label).slice(0, 200) : '',
      style: sanitizeStyle(body.style), meta: sanitizeMeta(body.meta),
      createdBy: me.id, createdAt: now, updatedAt: now
    };
    db.canvasEdges.push(edge);
    await saveDb();
    return sendJson(res, 200, { ok: true, edge }), true;
  }

  // 更新/删除单个元素或连线
  m = pathname.match(/^\/api\/canvas\/(items|edges)\/([^/]+)$/);
  if (m) {
    const [, kind, id] = m;
    const list = kind === 'items' ? db.canvasItems : db.canvasEdges;
    const entity = list.find(x => x.id === id);
    if (!guardEntity(res, me, entity, { write: true, allowArchived: false })) return true;

    if (method === 'PATCH') {
      const body = await readJson(req);
      if (body.expectedUpdatedAt && entity.updatedAt && body.expectedUpdatedAt !== entity.updatedAt) {
        return sendJson(res, 409, { error: '画布元素已被其他操作更新', current: kind === 'items' ? itemForClient(entity) : entity }), true;
      }
      if (kind === 'items') {
        if (body.x !== undefined) entity.x = num(body.x, entity.x);
        if (body.y !== undefined) entity.y = num(body.y, entity.y);
        if (body.w !== undefined) entity.w = Math.max(40, num(body.w, entity.w));
        if (body.h !== undefined) entity.h = Math.max(24, num(body.h, entity.h));
        if (body.z !== undefined) entity.z = num(body.z, entity.z);
        if (body.title !== undefined) entity.title = String(body.title).slice(0, 200);
        if (body.content !== undefined) entity.content = String(body.content).slice(0, 200000);
        if (body.style !== undefined) entity.style = sanitizeStyle(body.style) || entity.style;
        if (body.meta !== undefined) entity.meta = sanitizeMeta(body.meta) || entity.meta;
      } else {
        if (body.label !== undefined) entity.label = String(body.label).slice(0, 200);
        if (body.style !== undefined) entity.style = sanitizeStyle(body.style) || entity.style;
        if (body.meta !== undefined) entity.meta = sanitizeMeta(body.meta) || entity.meta;
      }
      entity.updatedAt = nowIso();
      await saveDb();
      return sendJson(res, 200, { ok: true, [kind === 'items' ? 'item' : 'edge']: kind === 'items' ? itemForClient(entity) : entity }), true;
    }

    if (method === 'DELETE') {
      const idx = list.indexOf(entity);
      if (idx >= 0) list.splice(idx, 1);
      // 删除元素时清理关联连线
      let pageTrashed = null;
      if (kind === 'items') {
        db.canvasEdges = db.canvasEdges.filter(e => e.fromId !== id && e.toId !== id);
        // 页面节点是页面的画布视图：删节点等于删页面（进回收站），避免出现“页面还在但画布没有节点”
        if (entity.type === 'page' && entity.refId) {
          const page = db.pages.find(p => p.id === entity.refId && p.projectId === entity.projectId);
          if (page && !page.trashedAt) {
            page.trashedAt = nowIso();
            page.updatedAt = page.trashedAt;
            pageTrashed = page.id;
          }
        }
      }
      await saveDb();
      return sendJson(res, 200, { ok: true, pageTrashed }), true;
    }
    return fail(res, 405, '方法不支持'), true;
  }

  return false;
}
