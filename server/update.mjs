/**
 * Gitee Release 更新检查。
 *
 * 发布约定：在 Gitee 仓库发 Release，tag 形如 v2.1.0；
 * 附件命名需包含平台标识（Folio-macOS-arm64.dmg / Folio-macOS-x64.dmg / FolioSetup.exe），
 * 应用按当前平台匹配对应附件给出下载直链。
 *
 * 无需 token：走 Gitee 公开 API（仓库设为公开时）。私有仓库可配 FOLIO_GITEE_TOKEN。
 *
 * 检查失败不静默：返回结构化 error 原因，界面据此提示「为什么没查到更新」。
 */
import { APP_VERSION } from './config.mjs';

const DEFAULT_REPO = process['env'].FOLIO_GITEE_REPO || 'hubzyy/folio';
const TOKEN = process.env['FOLIO_GITEE_TOKEN'] || '';
const CHECK_INTERVAL_MS = 6 * 3600_000; // 6 小时查一次，结果缓存

let cache = { at: 0, data: null };

/** 应用版本号：以 config.mjs 的 APP_VERSION 为唯一来源（打包态读 runtime/package.json） */
export async function currentVersion() {
  return APP_VERSION;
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
  // Gitee API 的附件字段名随版本略有差异（attachments / assets），两种都试
  const list = Array.isArray(release.assets) ? release.assets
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
 * 查询 Gitee 最新 Release；返回 { tag, version, url, assetUrl, notes, newer, current }。
 * 失败时返回带 error 原因的结构（不静默），界面据此给出可读提示。
 */
export async function checkForUpdate(force = false) {
  if (!DEFAULT_REPO) return { error: '未配置更新源仓库（FOLIO_GITEE_REPO）' };
  const now = Date.now();
  if (!force && cache.data && now - cache.at < CHECK_INTERVAL_MS) return cache.data;
  const url = `https://gitee.com/api/v5/repos/${DEFAULT_REPO}/releases/latest`;
  const mine = await currentVersion();
  try {
    const headers = { 'User-Agent': 'folio-workbench' };
    if (TOKEN) headers.Authorization = `token ${TOKEN}`;
    const res = await fetch(url, { headers, signal: AbortSignal.timeout(8000) });
    if (!res.ok) {
      const reason = res.status === 403
        ? 'Gitee 返回 403：仓库未公开（需配置 FOLIO_GITEE_TOKEN）或触发了访问限流'
        : res.status === 404
          ? 'Gitee 返回 404：仓库或 Release 不存在'
          : `Gitee 返回 ${res.status}`;
      return { ...(cache.data || {}), current: mine, error: reason };
    }
    const release = await res.json();
    const tag = String(release.tag_name || '');
    const version = tag.replace(/^v/, '');
    const data = {
      tag,
      version,
      url: String(release.html_url || `https://gitee.com/${DEFAULT_REPO}/releases`),
      assetUrl: pickAsset(release, platformAssetKey()),
      notes: String(release.body || '').slice(0, 2000),
      newer: version ? compareSemver(version, mine) > 0 : false,
      current: mine,
      error: ''
    };
    cache = { at: now, data };
    return data;
  } catch (err) {
    // 网络不可达（断网 / Gitee 限流 / DNS 失败）：给出原因并回落到旧缓存
    const reason = `无法访问 Gitee：${String(err?.message || err || '网络异常')}`;
    return { ...(cache.data || {}), current: mine, error: reason };
  }
}
