/**
 * 业务 API 主路由：状态、文件夹、项目、分组、页面、版本、标签、分享、回收站、成员
 *
 * 全部分支、状态码、错误文案与原 server.mjs 保持一致，仅做机械搬移。
 */
import crypto from 'node:crypto';
import { MAX_HTML_BYTES, PORT, TRASH_DAYS } from './config.mjs';
import { uid, digits6, b64url, nowIso, sha256 } from './util.mjs';
import { send, sendJson, fail, readJson } from './http.mjs';
import {
  canWrite, isAdmin, canInspect, canSeePage, canSeeProject, canCreateShare,
  publicMember, guardProject, guardEntity
} from './roles.mjs';
import {
  getDb, saveDb, stateFor, addRevision, defaultGroup, setPageTags, pageTagsOf,
  touchProject, purgePage, purgeProject, extractHtml, readRevisionHtml, slugify
} from './store.mjs';
import { handleAuthApi, readSession } from './auth.mjs';
import { handleShareApi } from './share.mjs';
import { handleCanvasApi, ensureAllPagesOnCanvas } from './canvas.mjs';
import { checkForUpdate, currentVersion } from './update.mjs';
import { currentTeam } from './context.mjs';
import { renameTeam } from './teams.mjs';
import { lineDiff, diffStats } from './diff.mjs';
import { handleProductWorkflowApi } from './product-workflow.mjs';
import { installProductWorkflowSkill, productWorkflowSetup } from './product-workflow-binding.mjs';

export async function handleApi(req, res, url) {
  const pathname = url.pathname;
  const method = req.method;

  if (pathname.startsWith('/api/auth/') || pathname === '/api/join'
    || pathname.startsWith('/api/teams') || pathname.startsWith('/api/system/')) {
    const handled = await handleAuthApi(req, res, url);
    if (handled || res.headersSent) return;
  }

  if (pathname.startsWith('/api/share/')) {
    await handleShareApi(req, res, url);
    return;
  }

  const db = getDb();
  if (!db) return fail(res, 401, '请先登录');

  const me = readSession(req);
  if (!me) return fail(res, 401, '请先登录');

  // ---------- Alma product-workflow artifacts (filesystem-backed, read-only)
  if (pathname === '/api/product-workflow/setup' && method === 'GET') {
    return sendJson(res, 200, productWorkflowSetup(currentTeam()));
  }
  if (pathname === '/api/product-workflow/install-skill' && method === 'POST') {
    const remote = String(req.socket?.remoteAddress || '');
    if (!['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(remote)) return fail(res, 403, 'Skill 安装只允许本机应用执行');
    try {
      const body = await readJson(req);
      const results = installProductWorkflowSkill(String(body.agent || ''));
      return sendJson(res, 200, { ok: true, results });
    } catch (err) {
      return fail(res, 400, err instanceof Error ? err.message : '安装 Skill 失败');
    }
  }
  if (pathname.startsWith('/api/projects/') && pathname.includes('/product-workflow')) {
    const handled = await handleProductWorkflowApi(req, res, url, me);
    if (handled) return;
  }

  // ---------- 画布元素与连线（自由布局）
  if (pathname.startsWith('/api/canvas/')) {
    const handled = await handleCanvasApi(req, res, url, me);
    if (handled) return;
  }

  // ---------- 状态
  // ---------- 版本更新检查（Gitee Release）
  if (pathname === '/api/version' && method === 'GET') {
    return sendJson(res, 200, { ok: true, version: await currentVersion() });
  }

  if (pathname === '/api/update/check' && method === 'GET') {
    const info = await checkForUpdate(Boolean(url.searchParams.get('force')));
    return sendJson(res, 200, { ok: true, current: await currentVersion(), update: info });
  }

  if (pathname === '/api/state' && method === 'GET') {
    if (!me.lastSeenAt || Date.now() - new Date(me.lastSeenAt).getTime() > 3600_000) {
      me.lastSeenAt = nowIso();
      saveDb();
    }
    return sendJson(res, 200, stateFor(me));
  }

  // ---------- 工作区设置
  if (pathname === '/api/workspace' && method === 'PATCH') {
    if (!isAdmin(me)) return fail(res, 403, '仅管理员可修改团队设置');
    const body = await readJson(req);
    if (body.name !== undefined) {
      const name = String(body.name || '').trim();
      if (!name) return fail(res, 400, '团队名称不能为空');
      if (name.length > 40) return fail(res, 400, '团队名称最多 40 个字符');
      db.workspace.name = name;
      if (currentTeam()) renameTeam(currentTeam().id, name);
    }
    if (body.defaultInviteRole !== undefined) {
      const role = ['admin', 'design', 'dev', 'preview'].includes(body.defaultInviteRole) ? body.defaultInviteRole : null;
      if (!role) return fail(res, 400, '默认角色不合法');
      db.workspace.defaultInviteRole = role;
    }
    await saveDb();
    return sendJson(res, 200, { ok: true, state: stateFor(me) });
  }

  if (pathname === '/api/fetch-url' && method === 'POST') {
    if (!canWrite(me)) return fail(res, 403, '当前角色不能导入页面');
    const body = await readJson(req);
    const target = String(body.url || '').trim();
    if (!/^https?:\/\//i.test(target)) return fail(res, 400, '请输入 http(s) 地址');
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 12000);
      const r = await fetch(target, { signal: ctrl.signal, redirect: 'follow' });
      clearTimeout(timer);
      if (!r.ok) return fail(res, 400, `抓取失败：HTTP ${r.status}`);
      const buf = Buffer.from(await r.arrayBuffer());
      if (buf.length > MAX_HTML_BYTES) return fail(res, 413, '抓取内容超过 8MB');
      return sendJson(res, 200, { ok: true, html: buf.toString('utf8'), finalUrl: r.url || target });
    } catch (err) {
      return fail(res, 400, '抓取失败：' + (err.name === 'AbortError' ? '请求超时' : err.message));
    }
  }

  if (pathname === '/api/search' && method === 'GET') {
    const q = (url.searchParams.get('q') || '').trim().toLowerCase();
    const project = url.searchParams.get('project') || '';
    const kind = url.searchParams.get('kind') || '';
    const tag = url.searchParams.get('tag') || '';
    const state = url.searchParams.get('state') || '';

    // 项目结果：命中项目名 / 文件夹名就返回项目本身（卡片），不把项目下所有页面都当成命中
    const projectResults = [];
    for (const p of db.projects) {
      if (!canSeeProject(me, p)) continue;
      if (project && p.id !== project) continue;
      const name = (p.name || '').toLowerCase();
      const cat = db.categories.find(c => c.id === p.categoryId);
      const catName = (cat?.name || '').toLowerCase();
      const inName = q ? name.includes(q) : false;
      const inCategory = q ? Boolean(catName) && catName.includes(q) : false;
      if (!q || (!inName && !inCategory)) continue;
      const pagesIn = db.pages.filter(pg => pg.projectId === p.id && !pg.trashedAt);
      projectResults.push({
        id: p.id,
        name: p.name,
        slug: p.slug,
        revision: p.revision,
        status: p.status,
        visibility: p.visibility,
        color: p.color,
        categoryId: p.categoryId,
        categoryName: cat?.name || '',
        starred: p.starred,
        pageCount: pagesIn.length,
        groupCount: db.groups.filter(g => g.projectId === p.id).length,
        createdAt: p.createdAt,
        updatedAt: p.updatedAt,
        score: (inName ? 6 : 0) + (inCategory ? 2 : 0),
        matchedBy: inName ? 'name' : 'category'
      });
    }
    projectResults.sort((a, b) => b.score - a.score || String(a.name).localeCompare(String(b.name), 'zh'));

    // 页面结果只按页面标题与正文匹配，项目名命中不再牵连项目下的页面
    const results = [];
    for (const page of db.pages) {
      if (page.trashedAt) continue;
      if (!canSeePage(me, page)) continue;
      if (project && page.projectId !== project) continue;
      if (kind && page.kind !== kind) continue;
      if (state && page.state !== state) continue;
      if (tag && !pageTagsOf(page.id).includes(tag)) continue;

      const proj = db.projects.find(p => p.id === page.projectId);
      const group = db.groups.find(g => g.id === page.groupId);

      let score = 0;
      let snippet = '';
      if (q) {
        const title = (page.title || '').toLowerCase();
        const text = (page.textIndex || '').toLowerCase();
        const inTitle = title.includes(q);
        const inText = text.includes(q);
        if (!inTitle && !inText) continue;
        score = (inTitle ? 6 : 0) + (inText ? 1 : 0);
        if (inText) {
          const idx = text.indexOf(q);
          const from = Math.max(0, idx - 40);
          snippet = (page.textIndex || '').slice(from, idx + q.length + 60).trim();
        } else {
          snippet = (page.textIndex || '').slice(0, 100);
        }
      } else {
        snippet = (page.textIndex || '').slice(0, 100);
      }
      results.push({
        id: page.id,
        title: page.title,
        projectId: page.projectId,
        projectName: proj?.name || '',
        groupName: group?.name || '',
        kind: page.kind,
        state: page.state,
        currentRev: page.currentRev,
        updatedAt: page.updatedAt,
        viewportW: page.viewportW,
        viewportH: page.viewportH,
        bytes: page.bytes,
        tags: pageTagsOf(page.id),
        score,
        snippet
      });
    }
    results.sort((a, b) => b.score - a.score || String(b.updatedAt).localeCompare(String(a.updatedAt)));
    return sendJson(res, 200, {
      total: projectResults.length + results.length,
      projects: projectResults,
      items: results
    });
  }

  // ---------- 文件夹
  if (pathname === '/api/categories' && method === 'POST') {
    if (!isAdmin(me)) return fail(res, 403, '仅管理员可新建文件夹');
    const body = await readJson(req);
    const name = String(body.name || '').trim().slice(0, 20);
    if (!name) return fail(res, 400, '文件夹名称不能为空');
    if (db.categories.some(c => c.name === name)) return fail(res, 409, '文件夹名称已存在');
    const category = { id: uid('cat_'), name, sort: db.categories.length, createdAt: nowIso() };
    db.categories.push(category);
    await saveDb();
    return sendJson(res, 200, { ok: true, category, state: stateFor(me) });
  }
  const cm = pathname.match(/^\/api\/categories\/([^/]+)$/);
  if (cm) {
    const category = db.categories.find(c => c.id === cm[1]);
    if (!category) return fail(res, 404, '文件夹不存在');
    if (!isAdmin(me)) return fail(res, 403, '仅管理员可管理文件夹');
    if (method === 'PATCH') {
      const body = await readJson(req);
      const name = String(body.name || '').trim().slice(0, 20);
      if (!name) return fail(res, 400, '文件夹名称不能为空');
      if (db.categories.some(c => c.id !== category.id && c.name === name)) return fail(res, 409, '文件夹名称已存在');
      category.name = name;
      await saveDb();
      return sendJson(res, 200, { ok: true, state: stateFor(me) });
    }
    if (method === 'DELETE') {
      db.categories = db.categories.filter(c => c.id !== category.id);
      db.projects.forEach(p => { if (p.categoryId === category.id) p.categoryId = null; });
      await saveDb();
      return sendJson(res, 200, { ok: true, state: stateFor(me) });
    }
    return fail(res, 405, '方法不支持');
  }

  // ---------- 项目
  if (pathname === '/api/projects' && method === 'POST') {
    if (!isAdmin(me)) return fail(res, 403, '仅管理员可新建项目');
    const body = await readJson(req);
    const name = String(body.name || '').trim();
    if (!name) return fail(res, 400, '项目名称不能为空');
    const project = {
      id: uid('prj_'),
      name,
      slug: '',
      revision: 1,
      status: 'active',
      visibility: body.visibility === 'private' ? 'private' : 'team',
      color: body.color || '#185fa5',
      categoryId: body.categoryId && db.categories.some(c => c.id === body.categoryId) ? body.categoryId : null,
      starred: body.starred ? 1 : 0,
      sort: db.projects.length,
      createdBy: me.id,
      createdAt: nowIso(),
      updatedAt: nowIso()
    };
    db.projects.push(project);
    project.slug = slugify(name);
    db.groups.push({
      id: uid('grp_'),
      projectId: project.id,
      name: '默认分组',
      parentId: null,
      isDefault: 1,
      sort: 0
    });
    await saveDb();
    return sendJson(res, 200, { ok: true, project, state: stateFor(me) });
  }

  let m = pathname.match(/^\/api\/projects\/([^/]+)(\/archive|\/unarchive|\/trash|\/restore|\/purge)?$/);
  if (m) {
    const project = db.projects.find(p => p.id === m[1] || p.slug === m[1]);
    if (!project) return fail(res, 404, '项目不存在');
    if (method === 'PATCH' && !m[2]) {
      if (!guardProject(res, me, project, { write: true, allowArchived: false })) return;
      const body = await readJson(req);
      if (!isAdmin(me)) {
        if (body.visibility !== undefined && body.visibility !== project.visibility) {
          return fail(res, 403, '仅管理员可修改项目可见性');
        }
        delete body.visibility;
      }
      if (body.name !== undefined) project.name = String(body.name).trim() || project.name;
      if (body.visibility !== undefined) project.visibility = body.visibility === 'private' ? 'private' : 'team';
      if (body.color !== undefined) project.color = String(body.color);
      if (body.categoryId !== undefined) {
        const cid = body.categoryId ? String(body.categoryId) : null;
        if (cid && !db.categories.some(c => c.id === cid)) return fail(res, 400, '文件夹不存在');
        project.categoryId = cid;
      }
      if (body.starred !== undefined) project.starred = body.starred ? 1 : 0;
      if (body.sort !== undefined) project.sort = Number(body.sort) || 0;
      project.updatedAt = nowIso();
      await saveDb();
      return sendJson(res, 200, { ok: true, state: stateFor(me) });
    }
    if (method === 'POST' && m[2] === '/archive') {
      if (!guardProject(res, me, project, { write: true, adminOnly: true })) return;
      project.status = 'archived';
      project.updatedAt = nowIso();
      await saveDb();
      return sendJson(res, 200, { ok: true, state: stateFor(me) });
    }
    if (method === 'POST' && m[2] === '/unarchive') {
      if (!guardProject(res, me, project, { write: true, adminOnly: true })) return;
      project.status = 'active';
      project.updatedAt = nowIso();
      await saveDb();
      return sendJson(res, 200, { ok: true, state: stateFor(me) });
    }
    if (method === 'POST' && m[2] === '/trash') {
      if (!guardProject(res, me, project, { write: true, adminOnly: true })) return;
      project.trashedAt = nowIso();
      project.updatedAt = nowIso();
      await saveDb();
      return sendJson(res, 200, { ok: true, state: stateFor(me) });
    }
    if (method === 'POST' && m[2] === '/restore') {
      if (!guardProject(res, me, project, { write: true, adminOnly: true })) return;
      if (!project.trashedAt) return fail(res, 400, '项目不在回收站');
      project.trashedAt = null;
      project.updatedAt = nowIso();
      await saveDb();
      return sendJson(res, 200, { ok: true, state: stateFor(me) });
    }
    if (method === 'DELETE' && m[2] === '/purge') {
      if (me.role !== 'owner') return fail(res, 403, '仅 owner 可彻底删除');
      if (!project.trashedAt) return fail(res, 400, '请先将项目移入回收站');
      await purgeProject(project);
      await saveDb();
      return sendJson(res, 200, { ok: true, state: stateFor(me) });
    }
    return fail(res, 405, '方法不支持');
  }

  // ---------- 分组
  if (pathname === '/api/groups' && method === 'POST') {
    const body = await readJson(req);
    const project = db.projects.find(p => p.id === body.projectId);
    if (!guardProject(res, me, project, { write: true, adminOnly: true, allowArchived: false })) return;
    const name = String(body.name || '').trim();
    if (!name) return fail(res, 400, '分组名称不能为空');
    const group = {
      id: uid('grp_'),
      projectId: project.id,
      name,
      parentId: body.parentId || null,
      isDefault: 0,
      sort: db.groups.filter(g => g.projectId === project.id).length
    };
    db.groups.push(group);
    await touchProject(project.id);
    await saveDb();
    return sendJson(res, 200, { ok: true, group, state: stateFor(me) });
  }

  // ---------- 分组排序（左侧树拖拽）
  if (pathname === '/api/groups/reorder' && method === 'POST') {
    const body = await readJson(req);
    const project = db.projects.find(p => p.id === body.projectId);
    if (!guardProject(res, me, project, { write: true, adminOnly: true, allowArchived: false })) return;
    const items = Array.isArray(body.items) ? body.items.slice(0, 500) : [];
    let changed = false;
    for (const entry of items) {
      const group = db.groups.find(g => g.id === entry.id && g.projectId === project.id);
      if (!group) continue;
      const sort = Math.max(0, Math.floor(Number(entry.sort) || 0));
      if (group.sort !== sort) {
        group.sort = sort;
        changed = true;
      }
    }
    if (changed) {
      await touchProject(project.id);
      await saveDb();
    }
    return sendJson(res, 200, { ok: true, state: stateFor(me) });
  }

  m = pathname.match(/^\/api\/groups\/([^/]+)$/);
  if (m) {
    const group = db.groups.find(g => g.id === m[1]);
    if (!group) return fail(res, 404, '分组不存在');
    if (!guardEntity(res, me, group, { write: true, adminOnly: true, allowArchived: false })) return;
    if (method === 'PATCH') {
      const body = await readJson(req);
      if (body.name !== undefined) group.name = String(body.name).trim() || group.name;
      if (body.sort !== undefined) group.sort = Number(body.sort) || 0;
      if (body.parentId !== undefined) group.parentId = body.parentId || null;
      await saveDb();
      return sendJson(res, 200, { ok: true, state: stateFor(me) });
    }
    if (method === 'DELETE') {
      if (group.isDefault) return fail(res, 400, '默认分组不可删除');
      const fallback = defaultGroup(group.projectId);
      db.pages.forEach(p => {
        if (p.groupId === group.id) p.groupId = fallback.id;
      });
      db.groups = db.groups.filter(g => g.id !== group.id);
      await touchProject(group.projectId);
      await saveDb();
      return sendJson(res, 200, { ok: true, state: stateFor(me) });
    }
    return fail(res, 405, '方法不支持');
  }

  // ---------- 页面
  if (pathname === '/api/pages' && method === 'POST') {
    const body = await readJson(req);
    const project = db.projects.find(p => p.id === body.projectId);
    if (!guardProject(res, me, project, { write: true, allowArchived: false })) return;
    const html = String(body.html || '');
    if (!html.trim()) return fail(res, 400, 'HTML 内容不能为空');
    if (Buffer.byteLength(html, 'utf8') > MAX_HTML_BYTES) {
      return fail(res, 413, '单文件超过 8MB，请压缩图片或拆成多页');
    }
    const group = db.groups.find(g => g.id === body.groupId && g.projectId === project.id) || defaultGroup(project.id);
    if (!group) return fail(res, 400, '项目缺少默认分组');
    const ex = extractHtml(html);
    const title = String(body.title || '').trim() || ex.title;

    const duplicate = db.pages.find(p =>
      !p.trashedAt && p.projectId === project.id && p.groupId === group.id &&
      p.title.trim() === title.trim()
    );
    if (duplicate && !body.strategy) {
      return fail(res, 409, '同分组下已存在同名页面', {
        code: 'DUPLICATE_TITLE',
        existing: { id: duplicate.id, title: duplicate.title, currentRev: duplicate.currentRev }
      });
    }
    if (duplicate && body.strategy === 'version') {
      if (body.baseRev !== undefined && Number(body.baseRev) !== duplicate.currentRev) {
        return fail(res, 409, `页面已更新到 v${duplicate.currentRev}，你的修改基于 v${body.baseRev}`, {
          code: 'REVISION_CONFLICT',
          currentRev: duplicate.currentRev
        });
      }
      const rev = await addRevision(duplicate, html, { note: body.note || '同名文件更新', actor: me.id });
      if (Array.isArray(body.tags) && body.tags.length) setPageTags(duplicate.id, body.tags);
      await saveDb();
      return sendJson(res, 200, { ok: true, mode: 'version', page: duplicate, revision: rev, state: stateFor(me) });
    }

    const page = {
      id: uid('pg_'),
      projectId: project.id,
      groupId: group.id,
      title,
      kind: ['board', 'form', 'list', 'detail', 'doc', 'other'].includes(body.kind) ? body.kind : 'other',
      state: ['draft', 'ready', 'delivered', 'deprecated'].includes(body.state) ? body.state : 'draft',
      viewportW: ex.viewportW,
      viewportH: ex.viewportH,
      renderHints: { fontStack: 'Noto Sans SC, PingFang SC, sans-serif', dpr: 1, bg: '#f3f5f8' },
      selfContained: ex.selfContained,
      externalDeps: ex.externalDeps,
      textIndex: ex.textIndex,
      bytes: ex.bytes,
      currentRev: 0,
      revs: [],
      sort: db.pages.filter(p => p.groupId === group.id).length,
      thumbState: 'dirty',
      thumbDirtyAt: nowIso(),
      createdBy: me.id,
      createdAt: nowIso(),
      updatedAt: nowIso(),
      trashedAt: null
    };
    db.pages.push(page);
    if (Array.isArray(body.tags)) setPageTags(page.id, body.tags);
    const rev = await addRevision(page, html, { note: body.note || '初始版本', actor: me.id });
    // 页面入库（如导入 HTML）同样要出现在画布上，保持页面与画布节点 1:1
    await ensureAllPagesOnCanvas(db, project.id, me.id);
    await saveDb();
    return sendJson(res, 200, { ok: true, mode: 'page', page, revision: rev, state: stateFor(me) });
  }

  // ---------- 页面排序 / 跨分组合并（左侧树拖拽）
  if (pathname === '/api/pages/reorder' && method === 'POST') {
    const body = await readJson(req);
    const project = db.projects.find(p => p.id === body.projectId);
    if (!guardProject(res, me, project, { write: true, allowArchived: false })) return;
    const items = Array.isArray(body.items) ? body.items.slice(0, 1000) : [];
    let changed = false;
    for (const entry of items) {
      const page = db.pages.find(p => p.id === entry.id && p.projectId === project.id && !p.trashedAt);
      if (!page) continue;
      if (entry.groupId) {
        const group = db.groups.find(g => g.id === entry.groupId && g.projectId === project.id);
        if (group && page.groupId !== group.id) {
          page.groupId = group.id;
          changed = true;
        }
      }
      if (entry.sort !== undefined) {
        const sort = Math.max(0, Math.floor(Number(entry.sort) || 0));
        if (page.sort !== sort) {
          page.sort = sort;
          changed = true;
        }
      }
    }
    if (changed) {
      await touchProject(project.id);
      await saveDb();
    }
    return sendJson(res, 200, { ok: true, state: stateFor(me) });
  }

  m = pathname.match(/^\/api\/pages\/([^/]+)$/);
  if (m) {
    const page = db.pages.find(p => p.id === m[1]);
    const write = method === 'PATCH' || method === 'DELETE';
    if (!guardEntity(res, me, page, {
      write, allowArchived: !write, notFoundMessage: '页面不存在'
    })) return;

    if (method === 'GET') {
      const project = db.projects.find(p => p.id === page.projectId);
      const group = db.groups.find(g => g.id === page.groupId);
      return sendJson(res, 200, {
        page: { ...page, tags: pageTagsOf(page.id) },
        revs: [...page.revs].sort((a, b) => a.n - b.n),
        tags: pageTagsOf(page.id),
        project: project ? { id: project.id, name: project.name, status: project.status } : null,
        group: group ? { id: group.id, name: group.name } : null,
        shareCount: db.shares.filter(s => s.scope === 'page' && s.targetId === page.id && s.enabled).length
      });
    }

    if (method === 'PATCH') {
      const body = await readJson(req);
      if (body.title !== undefined) page.title = String(body.title).trim() || page.title;
      if (body.kind !== undefined && ['board', 'form', 'list', 'detail', 'doc', 'other'].includes(body.kind)) page.kind = body.kind;
      if (body.state !== undefined) {
        const labels = { draft: '草稿', ready: '就绪', delivered: '已交付', deprecated: '废弃' };
        const flow = {
          draft: ['draft', 'ready'],
          ready: ['ready', 'draft', 'delivered', 'deprecated'],
          delivered: ['delivered', 'deprecated'],
          deprecated: ['deprecated', 'draft']
        };
        const next = String(body.state);
        if (!labels[next]) return fail(res, 400, '状态取值无效');
        if (!(flow[page.state] || []).includes(next)) {
          return fail(res, 400, `不能从「${labels[page.state] || page.state}」切换到「${labels[next]}」`);
        }
        page.state = next;
      }
      if (body.groupId !== undefined) {
        const group = db.groups.find(g => g.id === body.groupId && g.projectId === page.projectId);
        if (group) page.groupId = group.id;
      }
      if (body.sort !== undefined) page.sort = Number(body.sort) || 0;
      if (Array.isArray(body.tags)) setPageTags(page.id, body.tags);
      page.updatedAt = nowIso();
      await touchProject(page.projectId);
      await saveDb();
      return sendJson(res, 200, { ok: true, page: { ...page, tags: pageTagsOf(page.id) }, state: stateFor(me) });
    }

    if (method === 'DELETE') {
      page.trashedAt = nowIso();
      page.updatedAt = nowIso();
      await touchProject(page.projectId);
      await saveDb();
      return sendJson(res, 200, { ok: true, state: stateFor(me) });
    }
    return fail(res, 405, '方法不支持');
  }

  m = pathname.match(/^\/api\/pages\/([^/]+)\/restore$/);
  if (m && method === 'POST') {
    const page = db.pages.find(p => p.id === m[1]);
    if (!guardEntity(res, me, page, {
      write: true, allowArchived: false, notFoundMessage: '页面不存在'
    })) return;
    if (!page.trashedAt) return fail(res, 400, '页面不在回收站');
    if (!db.groups.some(g => g.id === page.groupId)) page.groupId = defaultGroup(page.projectId).id;
    page.trashedAt = null;
    page.updatedAt = nowIso();
    await touchProject(page.projectId);
    await saveDb();
    return sendJson(res, 200, { ok: true, state: stateFor(me) });
  }

  m = pathname.match(/^\/api\/pages\/([^/]+)\/purge$/);
  if (m && method === 'DELETE') {
    if (me.role !== 'owner') return fail(res, 403, '仅 owner 可彻底删除');
    const page = db.pages.find(p => p.id === m[1]);
    if (!page) return fail(res, 404, '页面不存在');
    if (!page.trashedAt) return fail(res, 400, '请先将页面移入回收站');
    await purgePage(page);
    await saveDb();
    return sendJson(res, 200, { ok: true, state: stateFor(me) });
  }

  // ---------- 版本
  m = pathname.match(/^\/api\/pages\/([^/]+)\/revisions$/);
  if (m) {
    const page = db.pages.find(p => p.id === m[1]);
    if (!guardEntity(res, me, page, {
      write: method === 'POST', allowArchived: method !== 'POST', notFoundMessage: '页面不存在'
    })) return;
    if (method === 'GET') {
      return sendJson(res, 200, { revs: [...page.revs].sort((a, b) => b.n - a.n) });
    }
    if (method === 'POST') {
      if (page.trashedAt) return fail(res, 400, '页面在回收站中，无法提交新版本');
      const body = await readJson(req);
      const html = String(body.html || '');
      if (!html.trim()) return fail(res, 400, 'HTML 内容不能为空');
      if (Buffer.byteLength(html, 'utf8') > MAX_HTML_BYTES) {
        return fail(res, 413, '单文件超过 8MB，请压缩图片或拆成多页');
      }
      if (body.baseRev !== undefined && body.baseRev !== null && Number(body.baseRev) !== page.currentRev) {
        return fail(res, 409, `页面已更新到 v${page.currentRev}，你的修改基于 v${body.baseRev}`, {
          code: 'REVISION_CONFLICT',
          currentRev: page.currentRev
        });
      }
      const rev = await addRevision(page, html, { note: body.note || `更新到 v${page.currentRev + 1}`, actor: me.id });
      await saveDb();
      return sendJson(res, 200, { ok: true, revision: rev, currentRev: page.currentRev, state: stateFor(me) });
    }
    return fail(res, 405, '方法不支持');
  }

  m = pathname.match(/^\/api\/pages\/([^/]+)\/revisions\/(\d+)(\/raw|\/restore)?$/);
  if (m) {
    const page = db.pages.find(p => p.id === m[1]);
    const write = method === 'POST' && m[3] === '/restore';
    if (!guardEntity(res, me, page, {
      write, allowArchived: !write, notFoundMessage: '页面不存在'
    })) return;
    const n = Number(m[2]);
    const meta = page.revs.find(r => r.n === n);
    if (!meta) return fail(res, 404, '版本不存在');

    if (method === 'GET' && !m[3]) {
      return sendJson(res, 200, { revision: meta, pageId: page.id, title: page.title });
    }
    if (method === 'GET' && m[3] === '/raw') {
      const html = await readRevisionHtml(page, n);
      if (html === null) return fail(res, 404, '版本文件缺失');
      return send(res, 200, html, {
        'Content-Type': 'text/html; charset=utf-8',
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': 'no-store'
      });
    }
    if (method === 'POST' && m[3] === '/restore') {
      if (page.trashedAt) return fail(res, 400, '页面在回收站中');
      const html = await readRevisionHtml(page, n);
      if (html === null) return fail(res, 404, '版本文件缺失');
      const rev = await addRevision(page, html, {
        note: `回滚到 v${n}`,
        actor: me.id,
        restoredFrom: n
      });
      await saveDb();
      return sendJson(res, 200, { ok: true, revision: rev, state: stateFor(me) });
    }
    return fail(res, 405, '方法不支持');
  }

  m = pathname.match(/^\/api\/pages\/([^/]+)\/diff$/);
  if (m) {
    const page = db.pages.find(p => p.id === m[1]);
    if (!guardEntity(res, me, page, {
      write: false, allowArchived: true, notFoundMessage: '页面不存在'
    })) return;
    const to = Number(url.searchParams.get('to') || page.currentRev);
    const revisions = [...page.revs].sort((a, b) => a.n - b.n).map(r => r.n);
    const from = Number(url.searchParams.get('from') || revisions.filter(n => n < to).pop() || to);
    if (!page.revs.some(r => r.n === from) || !page.revs.some(r => r.n === to)) {
      return fail(res, 404, '对比的版本不存在');
    }
    const fromHtml = await readRevisionHtml(page, from);
    const toHtml = await readRevisionHtml(page, to);
    if (fromHtml === null || toHtml === null) return fail(res, 404, '版本文件缺失');
    const rows = lineDiff(fromHtml, toHtml);
    return sendJson(res, 200, { ok: true, pageId: page.id, from, to, rows, stats: diffStats(rows) });
  }

  // ---------- 开发视角：页面结构与样式检查
  m = pathname.match(/^\/api\/pages\/([^/]+)\/insights$/);
  if (m && method === 'GET') {
    const page = db.pages.find(p => p.id === m[1]);
    if (!page) return fail(res, 404, '页面不存在');
    if (!canSeePage(me, page)) return fail(res, 403, '无权访问该页面');
    if (!canInspect(me)) return fail(res, 403, '仅管理员与开发角色可查看样式检查');
    if (page.trashedAt) return fail(res, 400, '页面在回收站中');
    const html = (await readRevisionHtml(page, page.currentRev)) || '';
    const styleBlocks = (html.match(/<style[\s\S]*?<\/style>/gi) || []).length;
    const inlineStyleAttrs = (html.match(/\sstyle\s*=/gi) || []).length;
    const scriptBlocks = (html.match(/<script[\s\S]*?<\/script>/gi) || []).length;
    const images = (html.match(/<img\b/gi) || []).length;
    const tables = (html.match(/<table\b/gi) || []).length;
    const headings = (html.match(/<h[1-6]\b/gi) || []).length;
    const cssVars = new Set((html.match(/--[a-zA-Z0-9_-]+\s*:/g) || []).map(s => s.replace(/\s*:$/, ''))).size;
    const colorSet = new Set((html.match(/#[0-9a-fA-F]{6}\b/g) || []).map(s => s.toLowerCase()));
    const hexColors = colorSet.size;
    const fontSet = new Set(
      (html.match(/font-family\s*:\s*([^;}]+)/gi) || [])
        .map(s => s.replace(/font-family\s*:\s*/i, '').replace(/["']/g, '').trim())
        .filter(Boolean)
    );
    const varNames = [...new Set((html.match(/--[a-zA-Z0-9_-]+\s*:/g) || []).map(s => s.replace(/\s*:$/, '')))].slice(0, 16);

    const hints = [];
    if (page.externalDeps?.length) {
      hints.push({ level: 'warn', text: `存在 ${page.externalDeps.length} 个外部域名（${page.externalDeps.slice(0, 4).join('、')}），离线或域名失效后字体/图标会变化，建议内联或改用系统字体。` });
    } else {
      hints.push({ level: 'ok', text: '页面完全自包含，无外部依赖，适合长期归档与离线分享。' });
    }
    hints.push({
      level: page.viewportW >= 1200 ? 'ok' : 'info',
      text: `登记视口 ${page.viewportW}×${page.viewportH}，缩略图按此尺寸 + DPR 1 渲染，横向比较才有意义。`
    });
    if (scriptBlocks > 0) {
      hints.push({ level: 'info', text: `页面含 ${scriptBlocks} 段脚本，预览在 sandbox（allow-scripts）中执行，拿不到 cookie 与 /api/*。` });
    }
    if (inlineStyleAttrs > 40) {
      hints.push({ level: 'info', text: `内联 style 属性 ${inlineStyleAttrs} 处，CSP 保留 unsafe-inline 以兼容生成页面，体积尚可接受。` });
    }
    if (page.bytes > 2 * 1024 * 1024) {
      hints.push({ level: 'warn', text: `文件 ${(page.bytes / 1024 / 1024).toFixed(1)}MB，接近 8MB 上限，建议压缩图片或拆页。` });
    }
    if (cssVars > 0) {
      hints.push({ level: 'ok', text: `检测到 ${cssVars} 个 CSS 变量，可在设计模式中复用为全局色板。` });
    }
    if (page.currentRev > 1) {
      hints.push({ level: 'ok', text: `已积累 ${page.currentRev} 个不可变版本，任何一版都可回滚为新版本。` });
    }

    return sendJson(res, 200, {
      pageId: page.id,
      currentRev: page.currentRev,
      stats: {
        bytes: page.bytes,
        styleBlocks,
        inlineStyleAttrs,
        scriptBlocks,
        images,
        tables,
        headings,
        cssVars,
        hexColors,
        externalDeps: page.externalDeps || [],
        selfContained: page.selfContained,
        viewportW: page.viewportW,
        viewportH: page.viewportH
      },
      hints,
      tokens: {
        colors: [...colorSet].slice(0, 12),
        fonts: [...fontSet].slice(0, 5),
        cssVars: varNames
      }
    });
  }

  // ---------- 标签
  if (pathname === '/api/tags') {
    if (method === 'GET') {
      return sendJson(res, 200, { tags: db.tags.map(t => ({ ...t, count: db.pageTags.filter(pt => pt.tagId === t.id).length })) });
    }
    if (method === 'POST') {
      if (!canWrite(me)) return fail(res, 403, '当前角色只能查看');
      const body = await readJson(req);
      const name = String(body.name || '').trim();
      if (!name) return fail(res, 400, '标签名不能为空');
      if (db.tags.some(t => t.name === name)) return fail(res, 409, '标签已存在');
      const tag = {
        id: uid('tag_'),
        name,
        color: String(body.color || '#185fa5'),
        type: body.type === 'status' ? 'status' : 'normal'
      };
      db.tags.push(tag);
      await saveDb();
      return sendJson(res, 200, { ok: true, tag, state: stateFor(me) });
    }
  }

  m = pathname.match(/^\/api\/tags\/([^/]+)$/);
  if (m) {
    const tag = db.tags.find(t => t.id === m[1]);
    if (!tag) return fail(res, 404, '标签不存在');
    if (!canWrite(me)) return fail(res, 403, '当前角色只能查看');
    if (method === 'PATCH') {
      const body = await readJson(req);
      if (body.name !== undefined) {
        const name = String(body.name).trim();
        if (!name) return fail(res, 400, '标签名不能为空');
        if (db.tags.some(t => t.name === name && t.id !== tag.id)) return fail(res, 409, '标签名重复');
        tag.name = name;
      }
      if (body.color !== undefined) tag.color = String(body.color);
      if (body.type !== undefined) tag.type = body.type === 'status' ? 'status' : 'normal';
      await saveDb();
      return sendJson(res, 200, { ok: true, state: stateFor(me) });
    }
    if (method === 'DELETE') {
      db.tags = db.tags.filter(t => t.id !== tag.id);
      db.pageTags = db.pageTags.filter(pt => pt.tagId !== tag.id);
      await saveDb();
      return sendJson(res, 200, { ok: true, state: stateFor(me) });
    }
    return fail(res, 405, '方法不支持');
  }

  // ---------- 分享
  if (pathname === '/api/shares') {
    if (method === 'GET') {
      if (!isAdmin(me)) return fail(res, 403, '仅管理员可管理分享链接');
      return sendJson(res, 200, { shares: stateFor(me).shares || [] });
    }
    if (method === 'POST') {
      if (!canCreateShare(me)) return fail(res, 403, '当前角色不能创建分享链接');
      const body = await readJson(req);
      const scope = body.scope === 'project' ? 'project' : 'page';
      let target = null;
      if (scope === 'page') {
        target = db.pages.find(p => p.id === body.targetId && !p.trashedAt);
        if (!target) return fail(res, 404, '页面不存在');
        if (!canSeePage(me, target)) return fail(res, 403, '无权分享该页面');
      } else {
        target = db.projects.find(p => p.id === body.targetId);
        if (!target) return fail(res, 404, '项目不存在');
        if (!canSeeProject(me, target)) return fail(res, 403, '无权分享该项目');
      }
      let expiresAt = null;
      if (body.expiresAt === null) expiresAt = null;
      else if (body.expiresAt) expiresAt = new Date(body.expiresAt).toISOString();
      else if (body.expiresDays === 0) expiresAt = null;
      else {
        const days = body.expiresDays === undefined ? 14 : Number(body.expiresDays);
        expiresAt = new Date(Date.now() + days * 86400_000).toISOString();
      }
      const share = {
        id: uid('shr_'),
        token: b64url(crypto.randomBytes(18)),
        scope,
        targetId: target.id,
        mode: scope === 'page' ? 'preview' : 'browse',
        expiresAt,
        enabled: 1,
        hits: 0,
        createdBy: me.id,
        createdAt: nowIso()
      };
      db.shares.push(share);
      await saveDb();
      const host = req.headers.host || `127.0.0.1:${PORT}`;
      return sendJson(res, 200, { ok: true, share, url: `/s/${share.token}`, absUrl: `http://${host}/s/${share.token}`, state: stateFor(me) });
    }
  }

  m = pathname.match(/^\/api\/shares\/([^/]+)(\/rotate|\/enable)?$/);
  if (m) {
    const share = db.shares.find(s => s.id === m[1]);
    if (!share) return fail(res, 404, '分享不存在');
    if (!isAdmin(me)) return fail(res, 403, '仅管理员可管理分享链接');
    if (method === 'DELETE' && !m[2]) {
      share.enabled = 0;
      share.revokedAt = nowIso();
      await saveDb();
      return sendJson(res, 200, { ok: true, state: stateFor(me) });
    }
    if (method === 'POST' && m[2] === '/enable') {
      share.enabled = 1;
      share.revokedAt = null;
      await saveDb();
      const host = req.headers.host || `127.0.0.1:${PORT}`;
      return sendJson(res, 200, {
        ok: true,
        share,
        url: `/s/${share.token}`,
        absUrl: `http://${host}/s/${share.token}`,
        state: stateFor(me)
      });
    }
    if (method === 'PATCH') {
      const body = await readJson(req);
      if (body.expiresDays !== undefined || body.expiresAt !== undefined) {
        if (body.expiresAt === null || Number(body.expiresDays) === 0) {
          share.expiresAt = null;
        } else if (body.expiresAt) {
          share.expiresAt = new Date(body.expiresAt).toISOString();
        } else {
          const days = Math.max(1, Math.min(365, Number(body.expiresDays) || 14));
          share.expiresAt = new Date(Date.now() + days * 86400_000).toISOString();
        }
      }
      await saveDb();
      const host = req.headers.host || `127.0.0.1:${PORT}`;
      return sendJson(res, 200, {
        ok: true,
        share,
        url: `/s/${share.token}`,
        absUrl: `http://${host}/s/${share.token}`,
        state: stateFor(me)
      });
    }
    if (method === 'POST' && m[2] === '/rotate') {
      share.token = b64url(crypto.randomBytes(18));
      share.enabled = 1;
      share.hits = 0;
      share.revokedAt = null;
      if (!share.expiresAt || new Date(share.expiresAt).getTime() <= Date.now()) {
        share.expiresAt = new Date(Date.now() + 14 * 86400_000).toISOString();
      }
      await saveDb();
      const host = req.headers.host || `127.0.0.1:${PORT}`;
      return sendJson(res, 200, { ok: true, share, url: `/s/${share.token}`, absUrl: `http://${host}/s/${share.token}`, state: stateFor(me) });
    }
    return fail(res, 405, '方法不支持');
  }

  // ---------- 回收站
  if (pathname === '/api/trash' && method === 'GET') {
    // 回收站里的项目：kind='project'，restore/purge 走 /api/projects/:id 的对应接口
    const projectItems = db.projects
      .filter(p => p.trashedAt && canSeeProject(me, p))
      .sort((a, b) => String(b.trashedAt).localeCompare(String(a.trashedAt)))
      .map(p => {
        const elapsed = Date.now() - new Date(p.trashedAt).getTime();
        return {
          id: p.id,
          title: p.name,
          kind: 'project',
          state: p.status,
          color: p.color,
          pageCount: db.pages.filter(pg => pg.projectId === p.id && !pg.trashedAt).length,
          groupCount: db.groups.filter(g => g.projectId === p.id).length,
          projectId: p.id,
          projectName: p.name,
          groupName: '',
          trashedAt: p.trashedAt,
          daysLeft: Math.max(0, TRASH_DAYS - Math.floor(elapsed / 86400_000))
        };
      });
    const pageItems = db.pages
      .filter(p => p.trashedAt && canSeePage(me, p))
      .sort((a, b) => String(b.trashedAt).localeCompare(String(a.trashedAt)))
      .map(p => {
        const project = db.projects.find(x => x.id === p.projectId);
        const group = db.groups.find(g => g.id === p.groupId);
        const elapsed = Date.now() - new Date(p.trashedAt).getTime();
        return {
          id: p.id,
          title: p.title,
          kind: p.kind,
          state: p.state,
          currentRev: p.currentRev,
          bytes: p.bytes,
          viewportW: p.viewportW,
          viewportH: p.viewportH,
          projectId: p.projectId,
          projectName: project?.name || '',
          groupName: group?.name || '',
          trashedAt: p.trashedAt,
          daysLeft: Math.max(0, TRASH_DAYS - Math.floor(elapsed / 86400_000))
        };
      });
    const items = [...projectItems, ...pageItems]
      .sort((a, b) => String(b.trashedAt).localeCompare(String(a.trashedAt)));
    return sendJson(res, 200, { items, total: items.length, retentionDays: TRASH_DAYS });
  }

  if (pathname === '/api/trash/empty' && method === 'POST') {
    if (me.role !== 'owner') return fail(res, 403, '仅 owner 可清空回收站');
    const targets = db.pages.filter(p => p.trashedAt);
    for (const page of targets) await purgePage(page);
    const trashedProjects = db.projects.filter(p => p.trashedAt);
    for (const project of trashedProjects) await purgeProject(project);
    await saveDb();
    return sendJson(res, 200, { ok: true, purged: targets.length + trashedProjects.length, state: stateFor(me) });
  }

  // ---------- 成员
  if (pathname === '/api/members') {
    if (method === 'GET') {
      if (!isAdmin(me)) return fail(res, 403, '仅管理员可查看成员');
      return sendJson(res, 200, { members: db.members.map(publicMember) });
    }
    if (method === 'POST') {
      if (!isAdmin(me)) return fail(res, 403, '仅管理员可邀请成员');
      const body = await readJson(req);
      const email = String(body.email || '').trim();
      if (!email || !email.includes('@')) return fail(res, 400, '请填写有效邮箱');
      if (db.members.some(m => m.email === email)) return fail(res, 409, '该邮箱已存在');
      const inviteCode = digits6() + digits6().slice(0, 2);
      const inviteExpiresAt = new Date(Date.now() + 7 * 86400_000).toISOString();
      const wantedRole = body.role || db.workspace.defaultInviteRole || 'design';
      const member = {
        id: uid('usr_'),
        name: String(body.name || email.split('@')[0]).trim(),
        email,
        role: ['admin', 'design', 'dev', 'preview'].includes(wantedRole) ? wantedRole : 'design',
        status: 'invited',
        accessCodeHash: null,
        inviteCode,
        inviteExpiresAt,
        credentialVersion: 1,
        createdAt: nowIso(),
        lastSeenAt: null
      };
      db.members.push(member);
      await saveDb();
      return sendJson(res, 200, {
        ok: true,
        member: publicMember(member),
        inviteCode,
        joinPath: '/join/' + inviteCode,
        state: stateFor(me)
      });
    }
  }

  m = pathname.match(/^\/api\/members\/([^/]+)(\/invite)?$/);
  if (m) {
    const member = db.members.find(x => x.id === m[1]);
    if (!member) return fail(res, 404, '成员不存在');
    if (!isAdmin(me)) return fail(res, 403, '仅管理员可管理成员');

    if (method === 'POST' && m[2] === '/invite') {
      if (member.status !== 'invited') return fail(res, 400, '该成员已激活，无需邀请链接');
      member.inviteCode = digits6() + digits6().slice(0, 2);
      member.inviteExpiresAt = new Date(Date.now() + 7 * 86400_000).toISOString();
      await saveDb();
      return sendJson(res, 200, {
        ok: true,
        inviteCode: member.inviteCode,
        joinPath: '/join/' + member.inviteCode,
        member: publicMember(member),
        state: stateFor(me)
      });
    }

    if (method === 'PATCH') {
      const body = await readJson(req);
      if (body.role !== undefined) {
        const role = ['owner', 'admin', 'design', 'dev', 'preview'].includes(body.role) ? body.role : null;
        if (!role) return fail(res, 400, '角色不合法');
        if (member.role === 'owner' && role !== 'owner') return fail(res, 400, 'owner 不可被降级');
        if (role === 'owner' && member.role !== 'owner') return fail(res, 400, 'owner 唯一，不可转移');
        if (member.role === 'admin' && role !== 'admin' && member.id === me.id) return fail(res, 400, '不能降低自己的管理员角色');
        member.role = role;
      }
      if (body.status !== undefined) {
        const status = ['active', 'disabled'].includes(body.status) ? body.status : null;
        if (!status) return fail(res, 400, '状态不合法');
        if (member.role === 'owner' && status === 'disabled') return fail(res, 400, '不能禁用 owner');
        if (member.id === me.id && status === 'disabled') return fail(res, 400, '不能禁用自己');
        member.status = status;
        if (status === 'disabled') member.credentialVersion += 1;
      }
      if (body.resetAccess) {
        const code = digits6();
        member.accessCodeHash = sha256(code);
        member.credentialVersion += 1;
        member.status = member.status === 'invited' ? 'invited' : 'active';
        await saveDb();
        return sendJson(res, 200, { ok: true, accessCode: code, state: stateFor(me) });
      }
      await saveDb();
      return sendJson(res, 200, { ok: true, state: stateFor(me) });
    }

    if (method === 'DELETE') {
      if (member.role === 'owner') return fail(res, 400, '不能移除 owner');
      if (member.id === me.id) return fail(res, 400, '不能移除自己');
      db.members = db.members.filter(x => x.id !== member.id);
      await saveDb();
      return sendJson(res, 200, { ok: true, state: stateFor(me) });
    }
    return fail(res, 405, '方法不支持');
  }

  return fail(res, 404, '接口不存在');
}
