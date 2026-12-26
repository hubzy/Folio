#!/usr/bin/env node
/**
 * 团队 HTML 资源管理器 · 归档 CLI
 *
 * 用法：
 *   node tools/archive.mjs page.html --project 询报价 --tags 列表,已交付 \
 *        --url http://127.0.0.1:5288 --member hubzy --code 888888
 *
 *   node tools/archive.mjs page.html --project quote --group 列表页 --note "AI 生成"
 *
 * 说明：
 *   - 同项目同分组下已存在同名页面时，默认追加为新版本（与网页端「同名转版本」一致）
 *   - 认证复用本地登录接口，cookie 会缓存在 tools/.archive-session.json
 *   - 只需要 Node 18+，无第三方依赖
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function parseArgs(argv) {
  const args = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const key = a.slice(2);
      const next = argv[i + 1];
      if (next && !next.startsWith('--')) {
        args[key] = next;
        i++;
      } else {
        args[key] = true;
      }
    } else {
      args._.push(a);
    }
  }
  return args;
}

const args = parseArgs(process.argv.slice(2));
const file = args._[0];
if (!file) {
  console.error('用法: node tools/archive.mjs <page.html> --project <项目名|slug|id> [--group 分组] [--tags a,b] [--note 说明]');
  process.exit(1);
}

const BASE = (args.url || process.env.ASSET_HUB_URL || 'http://127.0.0.1:5288').replace(/\/$/, '');
const MEMBER = args.member || process.env.ASSET_HUB_MEMBER || 'hubzy';
const CODE = args.code || process.env.ASSET_HUB_CODE || '888888';
const SESSION_FILE = path.join(__dirname, '.archive-session.json');

function loadCookie() {
  try {
    const saved = JSON.parse(fs.readFileSync(SESSION_FILE, 'utf8'));
    return saved.base === BASE ? saved.cookie : null;
  } catch {
    return null;
  }
}

function saveCookie(cookie) {
  try {
    fs.writeFileSync(SESSION_FILE, JSON.stringify({ base: BASE, cookie }), 'utf8');
  } catch { /* 忽略缓存失败 */ }
}

async function request(method, pathname, body, cookie) {
  const res = await fetch(BASE + pathname, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(cookie ? { Cookie: cookie } : {})
    },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  const setCookie = res.headers.getSetCookie?.() || [];
  const text = await res.text();
  let data;
  try { data = JSON.parse(text); } catch { data = { raw: text }; }
  return { status: res.status, data, setCookie };
}

async function login() {
  const { status, data, setCookie } = await request('POST', '/api/auth/login', {
    member: MEMBER,
    code: CODE
  });
  if (status !== 200) {
    throw new Error(`登录失败：${data.error || status}`);
  }
  const cookie = (setCookie.find(c => c.startsWith('sid=')) || '').split(';')[0];
  if (!cookie) throw new Error('登录成功但未拿到会话 cookie');
  saveCookie(cookie);
  return cookie;
}

async function getState(cookie) {
  const { status, data } = await request('GET', '/api/state', undefined, cookie);
  if (status !== 200) throw new Error(`读取状态失败：${data.error || status}`);
  return data;
}

function normalize(s) {
  return String(s || '').trim().toLowerCase();
}

async function main() {
  const html = fs.readFileSync(file, 'utf8');
  let cookie = loadCookie();
  let state;

  if (cookie) {
    state = await getState(cookie).catch(() => null);
  }
  if (!state) {
    cookie = await login();
    state = await getState(cookie);
  }

  const needle = normalize(args.project);
  const project = state.projects.find(p =>
    normalize(p.id) === needle || normalize(p.name) === needle || normalize(p.slug) === needle
  );
  if (!project) {
    throw new Error(`未找到项目「${args.project}」，可用项目：${state.projects.map(p => p.name).join(' / ')}`);
  }

  const groups = state.groups.filter(g => g.projectId === project.id);
  let group = null;
  if (args.group) {
    group = groups.find(g => g.name === args.group);
    if (!group) throw new Error(`项目内无分组「${args.group}」`);
  } else {
    group = groups.find(g => g.isDefault) || groups[0];
  }

  const title = args.title || html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1]?.trim() || '未命名页面';
  const tagNames = String(args.tags || '').split(',').map(s => s.trim()).filter(Boolean);
  const tagIds = tagNames.map(name => {
    const tag = state.tags.find(t => t.name === name);
    if (!tag) throw new Error(`标签「${name}」不存在，请先在网页端创建`);
    return tag.id;
  });

  const existing = state.pages.find(p =>
    p.projectId === project.id && p.groupId === group.id && p.title.trim() === title.trim() && !p.trashedAt
  );

  if (existing) {
    const detail = await request('GET', `/api/pages/${existing.id}`, undefined, cookie);
    const baseRev = detail.data?.page?.currentRev;
    const result = await request('POST', `/api/pages/${existing.id}/revisions`, {
      html,
      note: args.note || `CLI 归档：${path.basename(file)}`,
      baseRev
    }, cookie);
    if (result.status === 409) {
      throw new Error(`版本冲突：当前已是 v${result.data.currentRev}，请重试`);
    }
    if (result.status !== 200) throw new Error(`追加版本失败：${result.data.error}`);
    console.log(`已追加版本 v${result.data.revision?.n ?? '?'} → ${existing.title}`);
    console.log(`${BASE}/#/page/${existing.id}`);
    return;
  }

  const result = await request('POST', '/api/pages', {
    projectId: project.id,
    groupId: group.id,
    title,
    html,
    tags: tagIds,
    note: args.note || `CLI 归档：${path.basename(file)}`,
    prompt: args.prompt,
    model: args.model || 'cli'
  }, cookie);

  if (result.status !== 200) throw new Error(`入库失败：${result.data.error}`);
  console.log(`已入库「${result.data.page?.title}」v1 → ${project.name} / ${group.name}`);
  console.log(`${BASE}/#/page/${result.data.page?.id}`);
}

main().catch(err => {
  console.error(err.message);
  process.exit(1);
});
