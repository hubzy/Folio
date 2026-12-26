/**
 * Manifest → 页面自动同步
 *
 * Skill 写完 manifest.json 后，Folio 在读取项目工作流接口时自动把
 * manifest 中列出的 HTML 原型导入/更新为正式页面（出现在画布与页面工作区），
 * Agent 无需再手动调用 sync-prototypes 接口。
 *
 * 触发条件：manifest.updatedAt 与上次成功同步的值不同（记录在 manifest 同级
 * 的 .folio-sync.json 中）。同步失败不阻断接口返回，仅记录 lastError。
 */
import fsp from 'node:fs/promises';
import path from 'node:path';
import { defaultGroup, extractHtml, addRevision, readRevisionHtml, saveDb, pageDir, revFile, touchProject } from './store.mjs';
import { ensureAllPagesOnCanvas } from './canvas.mjs';
import { getDb } from './store.mjs';
import { rewritePrototypePageLinks } from './product-workflow-agent.mjs';
import { hash32, nowIso, uid } from './util.mjs';

const SYNC_STATE_FILE = '.folio-sync.json';

async function readSyncState(root) {
  try {
    return JSON.parse(await fsp.readFile(path.join(root, SYNC_STATE_FILE), 'utf8'));
  } catch {
    return null;
  }
}

async function writeSyncState(root, state) {
  await fsp.writeFile(path.join(root, SYNC_STATE_FILE), JSON.stringify(state, null, 2));
}

/**
 * 覆盖当前版本内容（版本号不变）：只重写版本文件与元数据（hash/bytes/时间），
 * 不追加新版本号。用于自动同步的内容更新——版本代表用户认可的里程碑，
 * 系统侧的连续修复不应该让版本数膨胀。
 */
async function overwriteCurrentRevision(page, html) {
  const n = page.currentRev;
  if (!n) { await addRevision(page, html, { note: 'Folio Skill 导入画布', actor: 'agent' }); return; }
  await fsp.mkdir(pageDir(page.id), { recursive: true, mode: 0o700 });
  await fsp.writeFile(revFile(page.id, n), html, 'utf8');
  const meta = page.revs.find(r => r.n === n);
  if (meta) {
    meta.hash = hash32(html);
    meta.bytes = Buffer.byteLength(html, 'utf8');
    meta.updatedAt = nowIso();
  }
  const ex = extractHtml(html);
  page.bytes = meta?.bytes ?? Buffer.byteLength(html, 'utf8');
  page.textIndex = ex.textIndex;
  page.selfContained = ex.selfContained;
  page.externalDeps = ex.externalDeps;
  page.thumbState = 'dirty';
  page.thumbDirtyAt = nowIso();
  page.updatedAt = nowIso();
  await touchProject(page.projectId);
  await saveDb();
}

/**
 * 若 manifest 相对上次同步有变化，则导入/更新原型页面。
 * 返回 null 表示无需同步或状态未变；返回对象表示一次同步结果。
 */
export async function syncPrototypesIfChanged(teamDir, project) {
  const root = path.join(teamDir, 'product-workflow', project.slug);
  let manifest;
  try {
    manifest = JSON.parse(await fsp.readFile(path.join(root, 'manifest.json'), 'utf8'));
  } catch {
    return null; // 没有 manifest，无从同步
  }
  if (manifest.projectSlug !== project.slug || !Array.isArray(manifest.artifacts)) return null;

  const updatedAt = String(manifest.updatedAt || '');
  const state = await readSyncState(root);
  if (state?.syncedUpdatedAt && state.syncedUpdatedAt === updatedAt) return null;

  const db = getDb();
  const group = defaultGroup(project.id);
  if (!group) return null;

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
    // 同目录 css/js/图片内联进来，导入的页面才能自带样式。
    // 相对路径以原型文件所在目录为基准（如 prototypes/high/index.html 引用 css/style.css）。
    const { html: inlined } = await inlineLocalAssets(path.dirname(file), html);
    prepared.push({ artifact, html: inlined, rel, title });
  }

  // 先解析全部目标 ID，页面间跳转才能改写成 Folio 的真实页面地址。
  for (const item of prepared) {
    item.existing = db.pages.find(page =>
      !page.trashedAt && page.projectId === project.id && page.groupId === group.id
      && page.title.trim() === item.title.trim());
    item.pageId = item.existing?.id || uid('pg_');
  }
  const pageIdsByFile = new Map();
  for (const item of prepared) pageIdsByFile.set(path.basename(item.rel), item.pageId);

  const imported = [];
  for (const item of prepared) {
    const { artifact, title, pageId } = item;
    if (item.existing) {
      // 已导入页面以源文件为准。版本策略：版本是「用户认可的里程碑」，
      // 自动同步的内容更新不追加版本，而是覆盖当前版本内容（版本号不变），
      // 避免同一问题的反复修复刷出一串 v2/v3/v4；内容完全一致时什么都不做。
      const fixedHtml = rewritePrototypePageLinks(item.html, pageIdsByFile);
      const currentHtml = await readRevisionHtml(item.existing, item.existing.currentRev);
      if (currentHtml === null || currentHtml !== fixedHtml) {
        await overwriteCurrentRevision(item.existing, fixedHtml);
        imported.push({ title, pageId, created: false, updated: true, currentRev: item.existing.currentRev });
      } else {
        imported.push({ title, pageId, created: false, updated: false, currentRev: item.existing.currentRev });
      }
      continue;
    }
    const html = item.html;
    const fixedHtml = rewritePrototypePageLinks(html, pageIdsByFile);
    const ex = extractHtml(fixedHtml);
    const page = {
      id: pageId, projectId: project.id, groupId: group.id, title,
      kind: 'other', state: artifact.status === '已完成' ? 'ready' : 'draft',
      viewportW: ex.viewportW, viewportH: ex.viewportH,
      renderHints: { fontStack: 'Noto Sans SC, PingFang SC, sans-serif', dpr: 1, bg: '#f3f5f8' },
      selfContained: ex.selfContained, externalDeps: ex.externalDeps, textIndex: ex.textIndex, bytes: ex.bytes,
      currentRev: 0, revs: [], sort: db.pages.filter(p => p.groupId === group.id).length,
      thumbState: 'dirty', thumbDirtyAt: nowIso(), createdBy: 'agent', createdAt: nowIso(), updatedAt: nowIso(), trashedAt: null
    };
    db.pages.push(page);
    await addRevision(page, fixedHtml, { note: '由 Folio Skill 导入画布', actor: 'agent' });
    imported.push({ title, pageId: page.id, created: true, currentRev: page.currentRev });
  }
  await ensureAllPagesOnCanvas(db, project.id, 'agent');
  await saveDb();
  await writeSyncState(root, { syncedUpdatedAt: updatedAt, syncedAt: nowIso() });
  return { imported };
}
// ---------------------------------------------------------------- 本地资源内联

const LOCAL_REF_RE = /(href|src)\s*=\s*(["'])([^"']+?)\2/gi;
const SKIP_REF_RE = /^(?:data:|https?:|\/\/|mailto:|tel:|#|javascript:)/i;
const INLINEABLE_EXT = new Set(['.css', '.js', '.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg']);
const MIME = {
  '.css': 'text/css', '.js': 'text/javascript', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp', '.svg': 'image/svg+xml'
};
const MAX_INLINE_TOTAL = 6 * 1024 * 1024;

/**
 * 原型常引用同目录的 css/js/图片（如 css/style.css、img/hero.png）。
 * 沙箱预览 iframe 里这些相对路径取不到，导入时统一内联为 <style>/<script>/data URL，
 * 使每个版本文件真正自包含。内联失败的引用保持原样，不影响导入。
 */
export async function inlineLocalAssets(root, html) {
  let result = String(html);
  let used = 0;
  const inlined = new Set(); // 成功内联的原始引用值（调用方据此移除原标签）
  const removed = new Set(); // 被内联替换掉的完整标签原文（从结果中删除，避免留下残破标签）
  const seen = new Map(); // 相对路径 → 内联结果（同一资源多页引用时只读一次）

  async function load(rel) {
    if (seen.has(rel)) return seen.get(rel);
    let value = null;
    try {
      const clean = rel.trim().split(/[?#]/)[0];
      if (clean && !clean.startsWith('/') && !clean.split('/').some(p => !p || p === '.' || p === '..')) {
        const file = path.resolve(root, clean.replaceAll('\\', '/'));
        if (file.startsWith(path.resolve(root) + path.sep)) {
          const stat = await fsp.stat(file);
          const ext = path.extname(file).toLowerCase();
          if (stat.isFile() && stat.size <= MAX_INLINE_TOTAL - used
              && INLINEABLE_EXT.has(ext) && (ext !== '.svg' || !/\.svgz$/i.test(file))) {
            const data = await fsp.readFile(file);
            if (ext === '.css' || ext === '.js') {
              value = { kind: ext === '.css' ? 'css' : 'js', text: data.toString('utf8') };
            } else {
              value = { kind: 'data', url: `data:${MIME[ext]};base64,${data.toString('base64')}` };
            }
            used += data.length;
          }
        }
      }
    } catch { /* 资源不存在或不可读，保持原引用 */ }
    seen.set(rel, value);
    return value;
  }

  // 先把引用所在的完整标签包起来（含 <link>/<script>/<img> 本身），
  // 内联时整体替换或移除，避免留下 "<link rel=stylesheet" 这类残破标签。
  const TAG_RE = /<(link|script|img)\b[^>]*>/gi;
  const pending = [];
  result = result.replace(TAG_RE, tag => {
    const ref = tag.match(/(?:href|src)\s*=\s*(["'])([^"']+)\1/i);
    if (!ref) return tag;
    const raw = ref[2];
    if (SKIP_REF_RE.test(raw)) return tag;
    const ext = path.extname(raw.trim().split(/[?#]/)[0]).toLowerCase();
    if (!INLINEABLE_EXT.has(ext)) return tag;
    pending.push({ index: pending.length, raw, asset: load(raw) });
    return `\u0000FOLIO_TAG_${pending.length - 1}\u0000`;
  });
  const assets = await Promise.all(pending.map(item => item.asset));

  result = result.replace(/\u0000FOLIO_TAG_(\d+)\u0000/g, (_match, index) => {
    const item = pending[Number(index)];
    const asset = assets[Number(index)];
    if (!asset) return ''; // 资源读不到时移除该标签（沙箱里本来也加载不了）
    inlined.add(item.raw);
    if (asset.kind === 'css') {
      return `<style data-folio-inline="css">${asset.text}</style>`;
    }
    if (asset.kind === 'js') {
      return `<script data-folio-inline="js">${asset.text}</script>`;
    }
    return `<img src="${asset.url}" alt="">`;
  });
  return { html: result, inlined };
}
