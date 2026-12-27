/**
 * 版本更新检查（双通道：Gitee + GitHub 互为备份）。
 *
 * 发布约定：在两个平台各发一个 Release，tag 形如 v2.1.0；
 * 附件命名需包含平台标识（Folio-macOS-arm64.dmg / Folio-macOS-x64.dmg / FolioSetup.exe），
 * 应用按当前平台匹配对应附件给出下载直链。
 *
 * 两个通道独立查询，取版本号更高的那个结果：
 *   - Gitee 的匿名 API 有 IP 级 WAF 限流（返回 403 Rate Limit Exceeded）
 *   - GitHub 匿名 API 额度是 60 次/小时
 * 两者都不可用时，再降级去抓各自的发布页 HTML（普通网页不受 API 限流影响）。
 *
 * 检查失败不静默：返回结构化 error 原因，界面据此提示「为什么没查到更新」。
 */
import { APP_VERSION } from './config.mjs';

const CHECK_INTERVAL_MS = 6 * 3600_000; // 6 小时查一次，结果缓存

let cache = { at: 0, data: null };

/**
 * 更新源列表。Gitee 与 GitHub 各自独立，任一可用即可；
 * 用环境变量覆盖仓库路径与令牌（私有仓库 / 提高限流额度时需要）。
 */
function sources() {
  const list = [];
  const giteeRepo = process.env.FOLIO_GITEE_REPO || 'hubzyy/folio';
  if (giteeRepo) {
    list.push({
      id: 'gitee',
      label: 'Gitee',
      repo: giteeRepo,
      token: process.env.FOLIO_GITEE_TOKEN || '',
      apiUrl: repo => `https://gitee.com/api/v5/repos/${repo}/releases/latest`,
      pageUrl: repo => `https://gitee.com/${repo}/releases`,
      tagUrl: (repo, tag) => `https://gitee.com/${repo}/releases/tag/${encodeURIComponent(tag)}`,
      auth: token => ({ Authorization: `token ${token}` })
    });
  }
  const githubRepo = process.env.FOLIO_GITHUB_REPO || 'hubzy/Folio';
  if (githubRepo) {
    list.push({
      id: 'github',
      label: 'GitHub',
      repo: githubRepo,
      token: process.env.FOLIO_GITHUB_TOKEN || '',
      apiUrl: repo => `https://api.github.com/repos/${repo}/releases/latest`,
      pageUrl: repo => `https://github.com/${repo}/releases`,
      tagUrl: (repo, tag) => `https://github.com/${repo}/releases/tag/${encodeURIComponent(tag)}`,
      auth: token => ({ Authorization: `Bearer ${token}` })
    });
  }
  return list;
}

/** 应用版本号：以 config.mjs 的 APP_VERSION 为唯一来源（打包态读 runtime/package.json） */
export async function currentVersion() {
  return APP_VERSION;
}

/** 语义化版本比较：a > b 返回 1，a < b 返回 -1，相等 0 */
export function compareSemver(a, b) {
  const pa = String(a).replace(/^v/, '').split('.').map(Number);
  const pb = String(b).replace(/^v/, '').split('.').map(Number);
  for (let i = 0; i < 3; i++) {
    const x = pa[i] || 0;
    const y = pb[i] || 0;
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

/** 两个平台的 Release 附件结构一致（assets[].name / browser_download_url），匹配规则可共用 */
function pickAsset(release, key) {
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
  if (status === 401) return '访问令牌无效或已过期（检查对应平台的 token）';
  if (status === 403) {
    if (text.includes('rate limit')) {
      return '触发了访问限流（本机 IP 的匿名 API 请求过多；配置 token 可大幅提高额度，过一会儿重试也行）';
    }
    return '仓库未公开或无访问权限（确认仓库已设为公开，或配置 token）';
  }
  if (status === 404) return '仓库不存在，或该仓库还没有发布任何 Release';
  if (status === 429) return '请求过于频繁，请稍后再试';
  return `返回 ${status}${text ? '：' + text.slice(0, 120) : ''}`;
}

/**
 * 兜底通道：API 被限流时，改抓发布页 HTML。
 * 发布页是普通网页（不受 API 的 WAF 限流影响），
 * 从 releases/tag/ 链接里提取版本号，取语义化版本最高的一个（不依赖页面排序）。
 */
async function fetchLatestTagFromPage(src) {
  const url = src.pageUrl(src.repo);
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

/** 查询单个通道：先 API，失败再降级发布页 */
async function checkSource(src, mine) {
  const fromPage = (page) => {
    const version = page.tag.replace(/^v/i, '');
    return {
      source: src.id,
      tag: page.tag,
      version,
      url: src.tagUrl(src.repo, page.tag),
      // 走发布页拿不到附件直链，界面会退回到打开 Release 页面让用户手动下载
      assetUrl: '',
      notes: '',
      newer: compareSemver(version, mine) > 0,
      current: mine,
      error: ''
    };
  };

  try {
    const headers = { 'User-Agent': 'folio-workbench', Accept: 'application/json' };
    if (src.token) Object.assign(headers, src.auth(src.token));
    const res = await fetch(src.apiUrl(src.repo), { headers, signal: AbortSignal.timeout(8000) });
    if (res.ok) {
      const release = await res.json();
      const tag = String(release.tag_name || '');
      const version = tag.replace(/^v/i, '');
      if (!version) return { ok: false, error: `${src.label} 返回的 Release 没有版本号` };
      return {
        source: src.id,
        tag,
        version,
        url: String(release.html_url || src.tagUrl(src.repo, tag)),
        assetUrl: pickAsset(release, platformAssetKey()),
        notes: String(release.body || '').slice(0, 2000),
        newer: compareSemver(version, mine) > 0,
        current: mine,
        error: ''
      };
    }
    // 限流/无权限时读响应体来区分原因（限流返回的是纯文本，不是 JSON）
    const bodyText = await res.text().catch(() => '');
    const apiReason = classifyHttpError(res.status, bodyText);
    const page = await fetchLatestTagFromPage(src);
    if (page.ok) return fromPage(page);
    return { ok: false, error: `${src.label}：${apiReason}；${page.reason}` };
  } catch (err) {
    const reason = `${src.label} 访问失败：${String(err?.message || err || '网络异常')}`;
    const page = await fetchLatestTagFromPage(src);
    if (page.ok) return fromPage(page);
    return { ok: false, error: `${reason}；${page.reason}` };
  }
}

/**
 * 查询所有通道；返回 { tag, version, url, assetUrl, notes, newer, current, via }。
 * 失败时返回带 error 原因的结构（不静默），界面据此给出可读提示。
 */
export async function checkForUpdate(force = false) {
  const now = Date.now();
  if (!force && cache.data && now - cache.at < CHECK_INTERVAL_MS) return cache.data;
  const mine = await currentVersion();
  const list = sources();
  if (!list.length) return { error: '未配置更新源仓库（FOLIO_GITEE_REPO / FOLIO_GITHUB_REPO）' };

  const results = await Promise.all(list.map(src => checkSource(src, mine)));
  const ok = results.filter(r => r && !r.error);
  if (ok.length) {
    // 多个通道都有结果时，取版本号更高的那个
    const best = ok.reduce((a, b) => (compareSemver(b.version, a.version) > 0 ? b : a));
    best.via = ok.map(r => r.source);
    cache = { at: now, data: best };
    return best;
  }
  const reasons = results.map(r => r && r.error).filter(Boolean);
  return { current: mine, error: reasons.join('；') || '没有可用的更新源' };
}
