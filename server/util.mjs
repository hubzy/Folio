/**
 * 通用工具：时间、ID、HTML 转义、slug 与 base64url
 *
 * slugify 需要查询已有项目名，为避免 util 反向依赖存储层，
 * 由调用方传入「是否已占用」的判断函数。
 */
import crypto from 'node:crypto';

export const nowIso = () => new Date().toISOString();
export const sha256 = s => crypto.createHash('sha256').update(s).digest('hex');
export const hash32 = s => sha256(s).slice(0, 32);
export const uid = prefix => prefix + crypto.randomBytes(6).toString('hex');
export const digits6 = () => String(Math.floor(100000 + Math.random() * 900000));

export function esc(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function decodeEntities(s) {
  return String(s || '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/gi, '&');
}

export function slugify(name, isTaken = () => false) {
  const base = String(name || '')
    .trim()
    .toLowerCase()
    .replace(/[^\w\u4e00-\u9fa5]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
  let slug = base || 'project';
  let i = 2;
  while (isTaken(slug)) slug = `${base}-${i++}`;
  return slug;
}

export function b64url(buf) {
  return Buffer.from(buf).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
