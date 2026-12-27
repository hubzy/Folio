import crypto from 'node:crypto';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { readJson, fail, sendJson } from './http.mjs';
import { productWorkflowAgentConfig } from './product-workflow-binding.mjs';
import { mountTeam } from './teams.mjs';
import { runWithTeam } from './context.mjs';
import { getDb, saveDb, slugify, extractHtml, addRevision, readRevisionHtml, defaultGroup } from './store.mjs';
import { ensureAllPagesOnCanvas } from './canvas.mjs';
import { inlineLocalAssets } from './product-workflow-sync.mjs';
import { uid, nowIso } from './util.mjs';

const LOOPBACK = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);

/** Agent prototypes often link to source filenames; Folio previews are addressed by page ID. */
export function rewritePrototypePageLinks(html, pageIdsByFile) {
  const linked = html.replace(/(["'])([^"']+?\.html)([?#][^"']*)?\1/gi, (match, quote, rawPath, suffix = '') => {
    if (/^(?:https?:|mailto:|tel:|data:|#)/i.test(rawPath)) return match;
    const basename = path.basename(String(rawPath).replaceAll('\\', '/'));
    let decoded = basename;
    try { decoded = decodeURIComponent(basename); } catch { /* keep the literal filename */ }
    const pageId = pageIdsByFile.get(decoded) || pageIdsByFile.get(basename);
    return pageId ? `${quote}/view/${pageId}${suffix}${quote}` : match;
  });
  return linked.replace(/(?:window\.)?location(?:\.href)?\s*=\s*(["'])(\/view\/[^"']+)\1/g, (_match, quote, href) =>
    `window.__folioNavigatePage(${JSON.stringify(href)})`
  );
}

export async function handleProductWorkflowAgentApi(req, res) {
  if (req.method !== 'POST') return fail(res, 405, '仅支持 POST');
  if (!LOOPBACK.has(String(req.socket?.remoteAddress || ''))) return fail(res, 403, '仅允许本机 Agent 调用');
  const config = productWorkflowAgentConfig();
  const supplied = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  if (!config.agentToken || supplied.length !== config.agentToken.length
      || !crypto.timingSafeEqual(Buffer.from(supplied), Buffer.from(config.agentToken))) {
    return fail(res, 401, 'Agent 凭证无效');
  }
  const team = mountTeam(config.activeTeamId);
  if (!team) return fail(res, 409, 'Folio 尚未绑定活动团队，请先登录 Folio');
  let body;
  try { body = await readJson(req); }
  catch { return fail(res, 400, '请求 JSON 无效'); }
  const name = String(body.name || '').trim();

  return runWithTeam(team, async () => {
    const db = getDb();
    if (body.action === 'sync-prototypes') {
      const project = db.projects.find(item => item.slug === String(body.projectSlug || ''));
      if (!project) return fail(res, 404, 'Folio 项目不存在');
      const root = path.join(team.dir, 'product-workflow', project.slug);
      let manifest;
      try { manifest = JSON.parse(await fsp.readFile(path.join(root, 'manifest.json'), 'utf8')); }
      catch { return fail(res, 400, '项目 manifest.json 不存在或格式无效'); }
      if (manifest.projectSlug !== project.slug || !Array.isArray(manifest.artifacts)) return fail(res, 400, 'manifest 与 Folio 项目不匹配');
      const prepared = [];
      for (const artifact of manifest.artifacts.slice(0, 100)) {
        if (artifact?.type !== 'prototype' || path.extname(String(artifact.path || '')).toLowerCase() !== '.html') continue;
        const rel = String(artifact.path).replaceAll('\\', '/');
        if (!rel || rel.startsWith('/') || rel.split('/').some(part => !part || part === '.' || part === '..')) continue;
        const file = path.resolve(root, rel);
        if (!file.startsWith(path.resolve(root) + path.sep)) continue;
        let html;
        try { html = await fsp.readFile(file, 'utf8'); } catch { continue; }
        if (!html.trim() || Buffer.byteLength(html, 'utf8') > 8 * 1024 * 1024) continue;
        const title = String(artifact.title || extractHtml(html).title).slice(0, 160);
        // 同目录 css/js/图片内联进来，导入的页面才能自带样式（相对路径以原型文件所在目录为基准）
        const { html: inlined } = await inlineLocalAssets(path.dirname(file), html);
        prepared.push({ artifact, html: inlined, rel, title });
      }
      const group = defaultGroup(project.id);
      if (!group) return fail(res, 409, '项目缺少默认分组');

      // Resolve every target ID first so cross-page links can use Folio's real page URLs.
      for (const item of prepared) {
        item.existing = db.pages.find(page => !page.trashedAt && page.projectId === project.id && page.groupId === group.id && page.title.trim() === item.title.trim());
        item.pageId = item.existing?.id || uid('pg_');
      }
      const pageIdsByFile = new Map();
      for (const item of prepared) pageIdsByFile.set(path.basename(item.rel), item.pageId);

      const imported = [];
      for (const item of prepared) {
        const { artifact, title, pageId } = item;
        let html;
        if (item.existing) {
          const currentHtml = await readRevisionHtml(item.existing, item.existing.currentRev);
          html = currentHtml ?? item.html;
        } else {
          html = item.html;
        }
        const fixedHtml = rewritePrototypePageLinks(html, pageIdsByFile);
        if (item.existing) {
          if (fixedHtml !== html) {
            const revision = await addRevision(item.existing, fixedHtml, { note: '修复原型页面间跳转', actor: 'agent' });
            imported.push({ title, pageId, created: false, updated: true, currentRev: revision.n });
          } else {
            imported.push({ title, pageId, created: false, updated: false, currentRev: item.existing.currentRev });
          }
          continue;
        }
        const ex = extractHtml(fixedHtml);
        const page = {
          id: pageId, projectId: project.id, groupId: group.id, title,
          kind: 'other', state: artifact.status === '已完成' ? 'ready' : 'draft',
          viewportW: ex.viewportW, viewportH: ex.viewportH,
          renderHints: { fontStack: 'Noto Sans SC, PingFang SC, sans-serif', dpr: 1, bg: '#f3f5f8' },
          selfContained: ex.selfContained, externalDeps: ex.externalDeps, textIndex: ex.textIndex, bytes: ex.bytes,
          currentRev: 0, revs: [], sort: db.pages.filter(item => item.groupId === group.id).length,
          thumbState: 'dirty', thumbDirtyAt: nowIso(), createdBy: 'agent', createdAt: nowIso(), updatedAt: nowIso(), trashedAt: null
        };
        db.pages.push(page);
        await addRevision(page, fixedHtml, { note: '由 Folio Skill 导入画布', actor: 'agent' });
        imported.push({ title, pageId: page.id, created: true, currentRev: page.currentRev });
      }
      await ensureAllPagesOnCanvas(db, project.id, 'agent');
      await saveDb();
      return sendJson(res, 200, { ok: true, project, imported });
    }
    // 孤儿产物兜底：Agent 已经把产物和 manifest 写到 artifactRoot 但没建项目时
    // （skill 流程被跳过的常见事故），扫描 product-workflow/ 下的 manifest.json
    // 自动补建项目，让工作台能读到产物，而不是静默丢失。
    if (!name) {
      const orphan = [];
      const wfRoot = path.join(team.dir, 'product-workflow');
      let entries = [];
      try { entries = await fsp.readdir(wfRoot, { withFileTypes: true }); } catch { /* 目录不存在 */ }
      for (const entry of entries) {
        if (!entry.isDirectory()) continue;
        if (db.projects.some(item => item.slug === entry.name)) continue;
        let manifest;
        try { manifest = JSON.parse(await fsp.readFile(path.join(wfRoot, entry.name, 'manifest.json'), 'utf8')); }
        catch { continue; }
        if (!manifest || typeof manifest !== 'object' || !Array.isArray(manifest.artifacts)) continue;
        const projectName = String(manifest.projectName || entry.name).trim().slice(0, 160) || entry.name;
        const project = {
          id: uid('prj_'), name: projectName, slug: entry.name, revision: 1, status: 'active',
          visibility: 'team', color: '#185fa5', categoryId: null, starred: 0,
          sort: db.projects.length, createdBy: 'agent', createdAt: nowIso(), updatedAt: nowIso()
        };
        db.projects.push(project);
        db.groups.push({ id: uid('grp_'), projectId: project.id, name: '默认分组', parentId: null, isDefault: 1, sort: 0 });
        orphan.push({ slug: entry.name, name: projectName, id: project.id });
      }
      if (orphan.length) {
        await saveDb();
        return sendJson(res, 200, { ok: true, created: true, adopted: orphan });
      }
      return fail(res, 400, '项目名称需为 1 至 160 个字符');
    }
    if (name.length > 160) return fail(res, 400, '项目名称需为 1 至 160 个字符');
    const projectSlug = slugify(name);
    const existing = db.projects.find(project => project.slug === projectSlug);
    if (existing) return sendJson(res, 200, { ok: true, created: false, project: existing });
    const project = {
      id: uid('prj_'), name, slug: projectSlug, revision: 1, status: 'active',
      visibility: 'team', color: '#185fa5', categoryId: null, starred: 0,
      sort: db.projects.length, createdBy: 'agent', createdAt: nowIso(), updatedAt: nowIso()
    };
    db.projects.push(project);
    db.groups.push({ id: uid('grp_'), projectId: project.id, name: '默认分组', parentId: null, isDefault: 1, sort: 0 });
    await saveDb();
    return sendJson(res, 200, { ok: true, created: true, project });
  });
}
