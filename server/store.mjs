/**
 * 数据存储层：db 单例、索引读写、页面版本文件与状态序列化
 *
 * db 在本模块内保持单一实例，其他模块统一通过 getDb() 访问，避免各模块各自
 * 持有副本导致状态不一致；索引持久化由 sqlite.mjs（Node 内置 node:sqlite）负责。
 */
import fsp from 'node:fs/promises';
import path from 'node:path';
import { APP_DIR, PORT } from './config.mjs';
import { currentTeam } from './context.mjs';
import { nowIso, decodeEntities, hash32, slugify as slugifyBase } from './util.mjs';
import { bindDb, canSeeProject, capsFor, isAdmin, publicMember } from './roles.mjs';
import { readFileSync } from 'node:fs';

// 应用版本：直接读 package.json（store.mjs 位于 server/，package.json 在上一级），避免版本号漂移
const APP_VERSION = (() => {
  try {
    const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
    return String(pkg.version || '0.0.0');
  } catch {
    return '0.0.0';
  }
})();

/**
 * 当前请求的团队内存库（由 teams.mjs 挂载后放进 AsyncLocalStorage）。
 * 单进程可同时挂载多个团队，getDb() 只返回当前请求所属团队。
 */
export function getDb() {
  return currentTeam()?.db || null;
}

export function setDb(next) {
  const team = currentTeam();
  if (team) team.db = next;
}

// 角色模块按页面所属项目判断可见性，这里注入 db 读取器，保持依赖单向
bindDb(getDb);

export function newDb() {
  return {
    version: 1,
    workspace: { name: '资产库', defaultInviteRole: 'design', createdAt: nowIso() },
    members: [],
    categories: [],
    projects: [],
    groups: [],
    pages: [],
    tags: [],
    pageTags: [],
    shares: [],
    canvasItems: [],
    canvasEdges: []
  };
}

/** 补齐旧库缺失字段，不改变已有数据。 */
export function normalizeDb(db) {
  db.members ||= [];
  db.categories ||= [];
  db.projects ||= [];
  db.groups ||= [];
  db.pages ||= [];
  db.tags ||= [];
  db.pageTags ||= [];
  db.shares ||= [];
  db.canvasItems ||= [];
  db.canvasEdges ||= [];
  db.projects.forEach(p => { if (p.categoryId === undefined) p.categoryId = null; });
  db.workspace ||= { name: '资产库' };
  db.workspace.defaultInviteRole ||= 'design';
  db.members.forEach(m => {
    if (m.status === 'invited' && !m.inviteExpiresAt) {
      m.inviteExpiresAt = new Date(new Date(m.createdAt).getTime() + 7 * 86400_000).toISOString();
    }
  });
  return db;
}

export async function saveDb() {
  const team = currentTeam();
  if (!team?.db || !team?.sqlite) return;
  try {
    team.sqlite.writeAll(team.db);
  } catch (err) {
    console.error('[db] 写入失败', err);
  }
}

// ---------------------------------------------------------------- 内容提取
export function extractHtml(html) {
  const src = String(html || '');
  let title = '';
  const t = src.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  if (t) title = decodeEntities(t[1]).replace(/\s+/g, ' ').trim();
  if (!title) {
    const h1 = src.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i);
    if (h1) title = decodeEntities(h1[1].replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
  }
  if (!title) title = '未命名页面';

  let viewportW = 1440;
  let viewportH = 900;
  const bodyTag = src.match(/<body[^>]*>/i)?.[0] || '';
  const dw = bodyTag.match(/data-width\s*=\s*["']?(\d{2,5})/i);
  const dh = bodyTag.match(/data-height\s*=\s*["']?(\d{2,5})/i);
  const sw = bodyTag.match(/style\s*=\s*["'][^"']*width\s*:\s*(\d{2,5})px/i);
  const sh = bodyTag.match(/style\s*=\s*["'][^"']*height\s*:\s*(\d{2,5})px/i);
  if (dw) viewportW = Number(dw[1]);
  if (dh) viewportH = Number(dh[1]);
  if (!dw && sw) viewportW = Number(sw[1]);
  if (!dh && sh) viewportH = Number(sh[1]);
  // 生成页常把设计宽度写在 CSS 或 meta viewport 里（如 body/.app width:1920px），
  // 只看 body 属性会误判为 1440，导致画布预览右侧被裁切。
  const bodyCss = src.match(/body\s*\{[^}]*\}/i)?.[0] || '';
  if (!dw && !sw) {
    const widths = [];
    const metaW = src.match(/<meta[^>]+name=["']viewport["'][^>]*content=["'][^"']*width\s*=\s*(\d{3,5})/i);
    if (metaW) widths.push(Number(metaW[1]));
    const bodyW = bodyCss.match(/(?:min-)?width\s*:\s*(\d{3,5})px/i);
    if (bodyW) widths.push(Number(bodyW[1]));
    const blockRe = /(?:^|[\s,}])(?:\.app|\.page|\.container|#app|#root)\s*\{[^}]*?(?:min-)?width\s*:\s*(\d{3,5})px/gi;
    let bm;
    while ((bm = blockRe.exec(src))) widths.push(Number(bm[1]));
    const candidates = widths.filter(w => w > viewportW && w >= 1280);
    if (candidates.length) viewportW = Math.max(...candidates);
  }
  if (!dh && !sh) {
    const bodyH = bodyCss.match(/min-height\s*:\s*(\d{3,5})px/i);
    if (bodyH && Number(bodyH[1]) > viewportH) viewportH = Number(bodyH[1]);
  }
  viewportW = Math.min(5000, Math.max(320, viewportW || 1440));
  viewportH = Math.min(5000, Math.max(240, viewportH || 900));

  const deps = new Set();
  const re = /(?:src|href)\s*=\s*["'](?:https?:)?\/\/([^\/"'\s>]+)/gi;
  let m;
  while ((m = re.exec(src))) {
    const host = m[1].toLowerCase();
    if (host && !host.startsWith('data:')) deps.add(host);
  }
  const externalDeps = [...deps];

  const text = decodeEntities(
    src
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
      .replace(/<!--[\s\S]*?-->/g, ' ')
      .replace(/<[^>]+>/g, ' ')
  ).replace(/\s+/g, ' ').trim().slice(0, 8000);

  return {
    title,
    viewportW,
    viewportH,
    selfContained: externalDeps.length ? 0 : 1,
    externalDeps,
    textIndex: text,
    bytes: Buffer.byteLength(src, 'utf8')
  };
}

// ---------------------------------------------------------------- 存储助手
export const pageDir = pageId => path.join(currentTeam()?.dir || '', 'pages', pageId);
export const revFile = (pageId, n) => path.join(pageDir(pageId), `r${n}.html`);

export async function touchProject(projectId) {
  const db = getDb();
  const project = db.projects.find(p => p.id === projectId);
  if (project) {
    project.revision = (project.revision || 0) + 1;
    project.updatedAt = nowIso();
  }
}

export function pageTagsOf(pageId) {
  const db = getDb();
  return db.pageTags.filter(pt => pt.pageId === pageId).map(pt => pt.tagId);
}

export function setPageTags(pageId, tagIds) {
  const db = getDb();
  const ids = [...new Set((tagIds || []).filter(id => db.tags.some(t => t.id === id)))];
  const statusIds = ids.filter(id => db.tags.find(t => t.id === id)?.type === 'status');
  const finalIds = [];
  for (const id of ids) {
    if (statusIds.includes(id) && finalIds.some(f => statusIds.includes(f))) continue;
    finalIds.push(id);
  }
  db.pageTags = db.pageTags.filter(pt => pt.pageId !== pageId);
  for (const tagId of finalIds) db.pageTags.push({ pageId, tagId });
}

/**
 * 画布新建空白页写入的占位版本：只是为了页面能正常渲染，不算一次真实保存。
 * 页面仍然是它时，第一次真实内容（手动编辑 / 导入）直接覆盖，避免版本列表里
 * 多出一条空白页面版本。
 */
function isPlaceholderPage(page) {
  const revs = Array.isArray(page.revs) ? page.revs : [];
  if (page.currentRev !== 1 || revs.length !== 1) return false;
  const first = revs[0];
  if (typeof first.placeholder === 'boolean') return first.placeholder;
  return first.note === '画布创建';
}

export async function addRevision(page, html, { note, actor, restoredFrom = null, placeholder = false } = {}) {
  // 覆盖占位版本时复用 v1（而不是追加 v2），并丢弃旧占位元数据
  const replacing = !placeholder && isPlaceholderPage(page);
  // 内容去重：应用草稿后、取消审阅后再点「存版本」等场景不应写出完全相同的重复版本。
  // 按当前版本正文精确比较，命中则直接返回现有版本，不写文件、不改 updatedAt。
  if (!placeholder && !replacing && page.currentRev > 0) {
    const currentHtml = await readRevisionHtml(page, page.currentRev);
    if (currentHtml !== null && currentHtml === html) {
      const current = page.revs.find(item => item.n === page.currentRev);
      return current ? { ...current, deduped: true } : { n: page.currentRev, deduped: true };
    }
  }
  if (replacing) {
    page.revs = [];
    page.currentRev = 0;
  }

  const n = page.currentRev + 1;
  const dir = pageDir(page.id);
  await fsp.mkdir(dir, { recursive: true, mode: 0o700 });
  await fsp.writeFile(revFile(page.id, n), html, 'utf8');

  const meta = {
    n,
    hash: hash32(html),
    note: note || (n === 1 ? '初始版本' : `更新到 v${n}`),
    actor,
    bytes: Buffer.byteLength(html, 'utf8'),
    restoredFrom,
    createdAt: nowIso()
  };
  if (placeholder) meta.placeholder = true;
  page.revs.push(meta);
  page.currentRev = n;

  const ex = extractHtml(html);
  page.bytes = meta.bytes;
  page.textIndex = ex.textIndex;
  page.selfContained = ex.selfContained;
  page.externalDeps = ex.externalDeps;
  page.thumbState = 'dirty';
  page.thumbDirtyAt = nowIso();
  page.updatedAt = meta.createdAt;
  if (!page.viewportW) page.viewportW = ex.viewportW;
  if (!page.viewportH) page.viewportH = ex.viewportH;

  await touchProject(page.projectId);
  await saveDb();
  return meta;
}

export async function readRevisionHtml(page, n) {
  try {
    return await fsp.readFile(revFile(page.id, Number(n)), 'utf8');
  } catch {
    return null;
  }
}

export function defaultGroup(projectId) {
  const db = getDb();
  return db.groups.find(g => g.projectId === projectId && g.isDefault === 1)
    || db.groups.find(g => g.projectId === projectId);
}

export const slugify = name =>
  slugifyBase(name, slug => getDb().projects.some(p => p.slug === slug));

// ---------------------------------------------------------------- 状态序列化
export function stateFor(member) {
  const db = getDb();
  // 回收站里的项目及其页面不出现在主状态里
  const projects = db.projects
    .filter(p => !p.trashedAt && canSeeProject(member, p))
    .sort((a, b) => (b.starred || 0) - (a.starred || 0) || String(a.name).localeCompare(String(b.name), 'zh'));
  const projectIds = new Set(projects.map(p => p.id));
  const pages = db.pages.filter(p => !p.trashedAt && projectIds.has(p.projectId));
  const tags = db.tags.map(t => ({
    ...t,
    count: db.pageTags.filter(pt => pt.tagId === t.id).length
  }));
  const trashCount = db.pages.filter(p => p.trashedAt && projectIds.has(p.projectId)).length;

  const out = {
    me: publicMember(member),
    caps: capsFor(member),
    info: {
      dataDir: currentTeam()?.dir || '',
      appDir: APP_DIR,
      port: PORT,
      version: APP_VERSION
    },
    workspace: { name: db.workspace.name, defaultInviteRole: db.workspace.defaultInviteRole || 'design' },
    categories: db.categories
      .slice()
      .sort((a, b) => (a.sort || 0) - (b.sort || 0) || String(a.name).localeCompare(String(b.name), 'zh'))
      .map(c => ({
        id: c.id,
        name: c.name,
        sort: c.sort || 0,
        count: projects.filter(p => p.status !== 'archived' && (p.categoryId || null) === c.id).length
      })),
    projects: projects.map(p => ({
      id: p.id,
      name: p.name,
      slug: p.slug,
      revision: p.revision,
      status: p.status,
      visibility: p.visibility,
      color: p.color,
      categoryId: p.categoryId || null,
      starred: p.starred,
      sort: p.sort,
      createdBy: p.createdBy,
      createdAt: p.createdAt,
      updatedAt: p.updatedAt,
      pageCount: pages.filter(pg => pg.projectId === p.id).length,
      groupCount: db.groups.filter(g => g.projectId === p.id).length
    })),
    groups: db.groups
      .filter(g => projectIds.has(g.projectId))
      .sort((a, b) => (a.sort || 0) - (b.sort || 0) || String(a.name).localeCompare(String(b.name), 'zh')),
    pages: pages
      .sort((a, b) => (a.sort || 0) - (b.sort || 0) || String(b.updatedAt).localeCompare(String(a.updatedAt)))
      .map(p => ({
        id: p.id,
        projectId: p.projectId,
        groupId: p.groupId,
        title: p.title,
        kind: p.kind,
        state: p.state,
        viewportW: p.viewportW,
        viewportH: p.viewportH,
        renderHints: p.renderHints,
        selfContained: p.selfContained,
        externalDeps: p.externalDeps,
        bytes: p.bytes,
        currentRev: p.currentRev,
        sort: p.sort,
        thumbState: p.thumbState,
        createdBy: p.createdBy,
        createdAt: p.createdAt,
        updatedAt: p.updatedAt,
        tags: pageTagsOf(p.id)
      })),
    tags,
    // 画布元素与连线：只返回可见项目内的记录，前端据此渲染自由布局画布
    canvasItems: (db.canvasItems || [])
      .filter(c => projectIds.has(c.projectId))
      .sort((a, b) => (a.z || 0) - (b.z || 0)),
    canvasEdges: (db.canvasEdges || [])
      .filter(e => projectIds.has(e.projectId)),
    trashCount,
    stats: {
      projects: projects.filter(p => p.status === 'active').length,
      pages: pages.length,
      tags: tags.length
    }
  };

  if (isAdmin(member)) {
    out.members = db.members.map(publicMember);
  }
  if (isAdmin(member)) {
    const pageMap = new Map(db.pages.map(p => [p.id, p]));
    out.shares = db.shares
      .filter(s => {
        if (s.scope === 'page') {
          const pg = pageMap.get(s.targetId);
          return pg && projectIds.has(pg.projectId);
        }
        return projectIds.has(s.targetId);
      })
      .map(s => {
        const target = s.scope === 'page' ? pageMap.get(s.targetId) : db.projects.find(p => p.id === s.targetId);
        const expired = Boolean(s.expiresAt && new Date(s.expiresAt).getTime() <= Date.now());
        return {
          ...s,
          targetTitle: target ? (s.scope === 'page' ? target.title : target.name) : '（已删除）',
          url: '/s/' + s.token,
          expired,
          state: !s.enabled ? 'revoked' : expired ? 'expired' : 'active'
        };
      })
      .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
  }
  return out;
}

// ---------------------------------------------------------------- 页面路由辅助
export function pageJson(p) {
  return { ...p, tags: pageTagsOf(p.id) };
}

/** 彻底删除项目：页面/分组/画布元素/分享一并清除（仅在确认不可恢复后调用） */
export async function purgeProject(project) {
  const db = getDb();
  const pageIds = new Set(db.pages.filter(p => p.projectId === project.id).map(p => p.id));
  for (const page of db.pages.filter(p => p.projectId === project.id)) {
    await fsp.rm(pageDir(page.id), { recursive: true, force: true });
  }
  db.pages = db.pages.filter(p => p.projectId !== project.id);
  db.pageTags = db.pageTags.filter(pt => !pageIds.has(pt.pageId));
  db.groups = db.groups.filter(g => g.projectId !== project.id);
  db.canvasItems = db.canvasItems.filter(it => !(it.type === 'page' && pageIds.has(it.refId)));
  db.shares.forEach(share => {
    if (share.scope === 'page' && pageIds.has(share.targetId)) share.enabled = 0;
    if (share.scope === 'project' && share.targetId === project.id) share.enabled = 0;
  });
  db.projects = db.projects.filter(p => p.id !== project.id);
}

export async function purgePage(page) {
  const db = getDb();
  db.pages = db.pages.filter(p => p.id !== page.id);
  db.pageTags = db.pageTags.filter(pt => pt.pageId !== page.id);
  db.shares.forEach(s => {
    if (s.scope === 'page' && s.targetId === page.id) s.enabled = 0;
  });
  await fsp.rm(pageDir(page.id), { recursive: true, force: true });
  await touchProject(page.projectId);
}
