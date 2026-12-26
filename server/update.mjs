/**
 * Gitee Release 更新检查。
 *
 * 发布约定：在 Gitee 仓库发 Release，tag 形如 v2.1.0；
 * 附件命名需包含平台标识（Folio-macOS-arm64.dmg / FolioSetup.exe / Folio-win-x64.exe），
 * 应用按当前平台匹配对应附件给出下载直链。
 *
 * 无需 token：走 Gitee 公开 API（仓库设为公开时）。私有仓库可配 FOLIO_GITEE_TOKEN。
 */
import { readFile } from 'node:fs/promises';
import path from 'node:path';

const DEFAULT_REPO = process['env'].FOLIO_GITEE_REPO || 'hubzyy/folio';
const TOKEN = process.env['FOLIO_GITEE_TOKEN'] || '';
const CHECK_INTERVAL_MS = 6 * 3600_000; // 6 小时查一次，结果缓存

let cache = { at: 0, data: null };

/** 读 package.json 版本号（应用包内 app/package.json 与源码同构） */
export async function currentVersion() {
  try {
    const pkg = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'));
    return String(pkg.version || '0.0.0');
  } catch {
    return '0.0.0';
  }
}

/** 语义化版本比较：a > b 返回 1，a < b 返回 -1，相等 0 */
export function compareSemver(a, b) {
  const pa = String(a).replace(/^v/, '').split('.').map(Number);
  const pb = String(b).replace(/^v/, '').split('.').map(Number);
  for (let i = 0; i < 3; i++) {
    const x = pa[i] || 0, y = pb[i] || 0;
    if (x > y) return 1;
    if (x < y) return -1;
  }
  return 0;
}

function platformAssetKey() {
  const platform = process.platform;
  const arch = process.arch;
  if (platform === 'darwin') return arch === 'arm64' ? 'macos-arm64' : 'macos-x64';
  if (platform === 'win32') return 'windows';
  return '';
}

function pickAsset(release, key) {
  const assets = release.branch || [];
  // Gitee API 的 attachments 字段名随版本略有差异，两种都试
  const list = Array.isArray(release.attachments) ? release.attachments
    : Array.isArray(release.attachments) ? release.attachments : [];
  const target = list.find(a => {
    const name = String(a.name || a.browser_download_url || '').toLowerCase();
    if (key === 'macos-arm64') return name.includes('macos') && name.includes('arm64') && name.endsWith('.dmg');
    if (key === 'macos-x64') return name.includes('macos') && name.includes('x64') && name.endsWith('.dmg');
    if (key === 'windows') return (name.includes('setup') || name.includes('win')) && name.endsWith('.exe');
    return false;
  });
  return target ? String(target.download_url || target.browser_download_url || '') : '';
}

/**
 * 查询 Gitee 最新 Release；返回 { tag, version, url, assetUrl, notes }。
 * 仓库未配置 / 网络失败时返回 null，调用方静默处理。
 */
export async function checkForUpdate(force = false) {
  if (!DEFAULT_REPO) return null;
  const now = Date.now();
  if (!force && cache.data && now - cache.at < CHECK_INTERVAL_MS) return cache.data;
  const url = `https://gitee.com/api/v5/repos/${DEFAULT_REPO}/releases/latest`;
  try {
    const headers = { 'User-Agent': 'folio-workbench' };
    if (TOKEN) headers.Authorization = `token ${TOKEN}`;
    const res = await fetch(url, { headers, signal: AbortSignal.timeout(8000) });
    if (!res.ok) return cache.data;
    const release = await res.json();
    const tag = String(release.tag_name || '');
    const version = tag.replace(/^v/, '');
    const mine = await currentVersion();
    const data = {
      tag,
      version,
      url: String(release.html_url || `https://gitee.com/${DEFAULT_REPO}/releases`),
      assetUrl: pickAsset(release, platformAssetKey()),
      notes: String(release.body || '').slice(0, 2000),
      newer: version ? compareSemver(version, mine) > 0 : false,
      current: mine
    };
    cache = { at: now, data };
    return data;
  } catch {
    return cache.data; // 网络失败回落到旧缓存
  }
}
