import fsp from 'node:fs/promises';
import path from 'node:path';
import { teamPath } from './context.mjs';
import { getDb } from './store.mjs';

const MAX_IMAGE_BYTES = 1.5 * 1024 * 1024;
const MAX_TOTAL_BYTES = 4 * 1024 * 1024;
const ASSET_RE = /\/api\/canvas\/asset\/(img_[a-f0-9]{4,}\.(?:png|jpg|gif|webp|svg))/gi;
const MIME = { '.png': 'image/png', '.jpg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp', '.svg': 'image/svg+xml' };
const cache = new Map();

async function readCanvasAsset(name) {
  if (cache.has(name)) return cache.get(name);
  let value = null;
  try {
    const data = await fsp.readFile(teamPath('canvas-assets', name));
    if (data.length && data.length <= MAX_IMAGE_BYTES) {
      value = `data:${MIME[path.extname(name).toLowerCase()] || 'image/png'};base64,${data.toString('base64')}`;
    }
  } catch { /* missing asset */ }
  cache.set(name, value);
  return value;
}

function dataUrlBytes(value) {
  const comma = value.indexOf(',');
  return comma < 0 ? Infinity : Math.floor((value.length - comma - 1) * 0.75);
}

async function inlineDirectAssets(html) {
  const names = new Set([...html.matchAll(ASSET_RE)].map(match => match[1]));
  const replacements = new Map();
  let used = 0;
  for (const name of names) {
    const value = await readCanvasAsset(name);
    if (!value) continue;
    const bytes = dataUrlBytes(value);
    if (used + bytes > MAX_TOTAL_BYTES) continue;
    used += bytes;
    replacements.set(name, value);
  }
  return html.replace(ASSET_RE, (match, name) => replacements.get(name) || match);
}

async function imageValue(content) {
  const value = String(content || '').trim();
  if (/^data:image\//i.test(value)) return dataUrlBytes(value) <= MAX_IMAGE_BYTES ? value : null;
  const match = value.match(/^\/api\/canvas\/asset\/(img_[a-f0-9]{4,}\.(?:png|jpg|gif|webp|svg))$/i);
  return match ? readCanvasAsset(match[1]) : null;
}

// 历史版本里残留的相对路径资源引用（如 <link href="css/style.css">）：
// 沙箱 iframe 里这些请求会被 CORB 拦截且永远 404，直接移除标签，避免样式表警告刷屏。
const BROKEN_REL_REF_RE = /<(link[^>]*rel=["']stylesheet["'][^>]*|script[^>]*src=["'][^"']+["'][^>]*|img[^>]*src=["'][^"']+["'][^>]*)>/gi;
const EXTERNAL_REF_RE = /^(?:data:|https?:|\/\/|mailto:|tel:|#|blob:)/i;

function stripBrokenRelativeRefs(html) {
  return html.replace(BROKEN_REL_REF_RE, tag => {
    const raw = (tag.match(/(?:href|src)\s*=\s*(["'])([^"']+)\1/i) || [])[2] || '';
    if (!raw || EXTERNAL_REF_RE.test(raw) || raw.startsWith('/')) return tag;
    return '';
  });
}

export async function repairHtmlAssets(page, html) {
  if (!page || !html) return html;
  let result = stripBrokenRelativeRefs(await inlineDirectAssets(html));
  const db = getDb();
  const items = (db?.canvasItems || []).filter(item => item.projectId === page.projectId && item.type === 'image');
  if (!items.length) return result;
  const replacements = new Map();
  let used = 0;
  for (const item of items) {
    const value = await imageValue(item.content);
    if (!value) continue;
    const bytes = dataUrlBytes(value);
    if (used + bytes > MAX_TOTAL_BYTES) continue;
    used += bytes;
    const file = String(item.content || '').match(/\/api\/canvas\/asset\/([^/?#]+)$/i)?.[1] || '';
    const names = [file, String(item.title || '').trim()].filter(Boolean).map(name => name.toLowerCase());
    for (const name of names) replacements.set(name, value);
  }
  return result.replace(/((?:src|data-src|poster)\s*=\s*)(["'])([^"']{1,300})\2/gi, (match, prefix, quote, raw) => {
    if (/^(?:data:|https?:\/\/|blob:|#|\/\/)/i.test(raw)) return match;
    const clean = raw.trim().split(/[?#]/)[0];
    const asset = replacements.get(clean.toLowerCase()) || replacements.get(clean.split('/').pop().toLowerCase());
    return asset ? `${prefix}${quote}${asset}${quote}` : match;
  });
}
