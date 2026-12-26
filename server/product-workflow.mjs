/** Read-only bridge from product-workflow Skill files to the project preview UI. */
import fsp from 'node:fs/promises';
import path from 'node:path';
import { currentTeam } from './context.mjs';
import { getDb } from './store.mjs';
import { canSeeProject } from './roles.mjs';
import { fail, send, sendJson } from './http.mjs';
import { syncPrototypesIfChanged } from './product-workflow-sync.mjs';

const MAX_ARTIFACT_BYTES = 4 * 1024 * 1024;
const ALLOWED_EXT = new Set(['.md', '.html', '.css', '.js', '.json']);
const reject = (res, status, message) => { fail(res, status, message); return true; };

function projectFor(me, id) {
  const project = getDb()?.projects?.find(item => item.id === id || item.slug === id);
  if (!project) return { error: '项目不存在', status: 404 };
  if (!canSeeProject(me, project)) return { error: '无权访问该项目', status: 403 };
  return { project };
}

function safeRelativePath(value) {
  const rel = String(value || '').replaceAll('\\', '/');
  if (!rel || rel.startsWith('/') || rel.split('/').some(part => !part || part === '.' || part === '..')) return null;
  if (!ALLOWED_EXT.has(path.extname(rel).toLowerCase())) return null;
  return rel;
}

async function realFile(root, rel) {
  const rootReal = await fsp.realpath(root);
  const candidate = await fsp.realpath(path.resolve(rootReal, rel));
  if (!candidate.startsWith(rootReal + path.sep)) return null;
  const stat = await fsp.stat(candidate);
  if (!stat.isFile() || stat.size > MAX_ARTIFACT_BYTES) return null;
  return candidate;
}

export async function handleProductWorkflowApi(req, res, url, me) {
  const match = url.pathname.match(/^\/api\/projects\/([^/]+)\/product-workflow(?:\/file)?$/);
  if (!match) return false;
  if (req.method !== 'GET') return reject(res, 405, '只读产物接口');
  const found = projectFor(me, decodeURIComponent(match[1]));
  if (found.error) return reject(res, found.status, found.error);

  const team = currentTeam();
  const root = path.join(team?.dir || '', 'product-workflow', found.project.slug);
  if (url.pathname.endsWith('/file')) {
    const rel = safeRelativePath(url.searchParams.get('path'));
    if (!rel) return reject(res, 400, '产物路径不合法');
    try {
      const file = await realFile(root, rel);
      if (!file) return reject(res, 404, '产物不存在');
      const ext = path.extname(file).toLowerCase();
      const data = await fsp.readFile(file);
      if (ext === '.html') {
        send(res, 200, data, {
          'Content-Type': 'text/html; charset=utf-8',
          'Cache-Control': 'no-store',
          'X-Content-Type-Options': 'nosniff',
          'Content-Security-Policy': "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; sandbox allow-scripts"
        });
      } else {
        sendJson(res, 200, { path: rel, content: data.toString('utf8') });
      }
      return true;
    } catch (err) {
      if (err?.code === 'ENOENT') return reject(res, 404, '产物不存在');
      return reject(res, 500, '读取产物失败');
    }
  }

  let manifest = null;
  try {
    const file = await realFile(root, 'manifest.json');
    if (file) {
      const raw = await fsp.readFile(file, 'utf8');
      const parsed = JSON.parse(raw);
      if (parsed && parsed.projectSlug === found.project.slug && Array.isArray(parsed.artifacts)) {
        manifest = {
          projectName: String(parsed.projectName || found.project.name).slice(0, 160),
          currentPhase: String(parsed.currentPhase || '需求整理').slice(0, 80),
          updatedAt: String(parsed.updatedAt || '').slice(0, 80),
          summary: String(parsed.summary || '').slice(0, 500),
          artifacts: parsed.artifacts.slice(0, 300).filter(item =>
            item && typeof item === 'object' && safeRelativePath(item.path)
          ).map(item => ({
            id: String(item.id || '').slice(0, 80),
            title: String(item.title || path.basename(item.path)).slice(0, 160),
            type: String(item.type || 'document').slice(0, 40),
            status: String(item.status || '草稿').slice(0, 80),
            requirementId: String(item.requirementId || '').slice(0, 80),
            path: item.path
          }))
        };
      }
    }
  } catch (err) {
    if (err?.code !== 'ENOENT') return reject(res, 400, 'product-workflow/manifest.json 格式无效');
  }

  // manifest 有更新时自动把原型页面同步进画布，Agent 无需手动触发。
  // 同步失败不阻断列表返回。
  let sync = null;
  try {
    if (team?.dir && manifest) sync = await syncPrototypesIfChanged(team.dir, found.project);
  } catch { /* 同步失败时仅跳过本次 */ }

  sendJson(res, 200, {
    ok: true,
    project: { id: found.project.id, slug: found.project.slug, name: found.project.name },
    workspacePath: root,
    manifest
  });
  return true;
}
