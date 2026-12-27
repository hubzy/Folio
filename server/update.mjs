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
 * 把 HTTP 状态翻译成可操作的提示。
 * 403 有两种完全不同的原因：仓库未公开（需要 token），以及 IP 级访问限流
 * （响应体是纯文本 "Rate Limit Exceeded"，不是 JSON）——必须区分开。
 */
function classifyHttpError(status, bodyText) {
  const text = String(bodyText || '').toLowerCase();
  if (status === 401) return 'Gitee 返回 401：访问令牌无效或已过期（检查 FOLIO_GITEE_TOKEN）';
  if (status === 403) {
    if (text.includes('rate limit')) {
      return 'Gitee 返回 403：触发了访问限流（本机 IP 的匿名 API 请求过多；配置 FOLIO_GITEE_TOKEN 可大幅提高额度，过一会儿重试也行）';
    }
    return 'Gitee 返回 403：仓库未公开或无访问权限（确认仓库已设为公开，或配置 FOLIO_GITEE_TOKEN）';
  }
  if (status === 404) return 'Gitee 返回 404：仓库不存在，或该仓库还没有发布任何 Release';
  if (status === 429) return 'Gitee 返回 429：请求过于频繁，请稍后再试';
  return `Gitee 返回 ${status}${text ? '：' + text.slice(0, 120) : ''}`;
}

/**
 * 兜底通道：API 被限流时，改抓发布页 HTML。
 * Gitee 的发布页是普通网页（不受 API 的 WAF 限流影响），
 * 从 releases/tag/ 链接里提取版本号，取语义化版本最高的一个（不依赖页面排序）。
 */
async function fetchLatestTagFromPage() {
  const url = `https://gitee.com/${DEFAULT_REPO}/releases`;
  try {
    const res = await fetch(url, {
      headers: { 'User-Agent': 'folio-workbench' },
      signal: AbortSignal.timeout(8000)
    });
    if (!res.ok) return { ok: false, reason: `发布页返回 ${res.status}` };
    const html = await res.text();
    const tags = [...html.matchAll(/releases\/tag\/([^"'?#<>\s]+)/g)]
      .map(m => { try { return decodeURIComponent(m[1]) } catch { return m[1] } });
    if (!tags.length) return { ok: false, reason: '该仓库还没有发布任何 Release' };
    let best = '';
    for (const tag of tags) {
      const v = tag.replace(/^v/i, '');
      if (!/^\d+\.\d+\.\d+/.test(v)) continue;
      if (!best || compareSemver(v, best.replace(/^v/i, '')) > 0) best = tag;
    }
    if (!best) return { ok: false, reason: '发布页里没有找到语义化版本号' };
    return { ok: true, tag: best };
  } catch (err) {
    return { ok: false, reason: `发布页访问失败：${String(err?.message || err)}` };
  }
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
      // 限流/无权限时读响应体来区分原因（限流返回的是纯文本，不是 JSON）
      const bodyText = await res.text().catch(() => '');
      const apiReason = classifyHttpError(res.status, bodyText);
      // 兜底：改走发布页 HTML（不受 API 的 WAF 限流影响）
      const page = await fetchLatestTagFromPage();
      if (page.ok) {
        const version = page.tag.replace(/^v/i, '');
        const data = {
          tag: page.tag,
          version,
          url: `https://gitee.com/${DEFAULT_REPO}/releases/tag/${encodeURIComponent(page.tag)}`,
          // 走发布页拿不到附件直链，界面会退回到打开 Release 页面让用户手动下载
          assetUrl: '',
          notes: '',
          newer: compareSemver(version, mine) > 0,
          current: mine,
          error: ''
        };
        cache = { at: now, data };
        return data;
      }
      const parts = [apiReason, page.reason].filter(Boolean);
      return { ...(cache.data || {}), current: mine, error: parts.join('；') };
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
