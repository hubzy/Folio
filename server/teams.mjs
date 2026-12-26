/**
 * 团队注册表与运行时挂载
 *
 * 启动时不再绑定某个数据目录：
 *   - 注册表 teams.json 记录所有团队（名称 + 数据目录 <位置>/<团队名>.AssetHub）
 *   - 登录选中团队后，mountTeam() 打开该团队的 SQLite 并载入内存
 *   - 请求通过 AsyncLocalStorage 绑定团队，多团队可同时在线互不干扰
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {
  APP_DIR, REGISTRY_DIR, TEAMS_FILE, LEGACY_DATA_HOME, LEGACY_DIR_NAME, safeFileName
} from './config.mjs';
import { nowIso, uid, sha256 } from './util.mjs';
import { openDatabase } from './sqlite.mjs';
import { prepareTeamDir } from './workspace.mjs';
import { newDb, normalizeDb, saveDb } from './store.mjs';
import { runWithTeam } from './context.mjs';

let registry = { version: 1, teams: [] };
const mounted = new Map();

function persist() {
  fs.mkdirSync(REGISTRY_DIR, { recursive: true, mode: 0o700 });
  const tmp = TEAMS_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(registry, null, 2) + '\n', { mode: 0o600 });
  fs.renameSync(tmp, TEAMS_FILE);
}

export function loadRegistry() {
  if (!fs.existsSync(TEAMS_FILE)) {
    // 显式 --data 模式（测试/旧部署隔离实例）不导入仓库遗留注册表，
    // 避免测试实例带上开发机的旧团队、破坏单团队回退与隔离性。
    if (!LEGACY_DATA_HOME) {
      const legacyDir = path.join(APP_DIR, 'data');
      const legacyTeams = path.join(legacyDir, 'teams.json');
      if (fs.existsSync(legacyTeams)) {
        fs.mkdirSync(REGISTRY_DIR, { recursive: true, mode: 0o700 });
        fs.copyFileSync(legacyTeams, TEAMS_FILE, fs.constants.COPYFILE_EXCL);
        const legacySecret = path.join(legacyDir, '.secret');
        if (fs.existsSync(legacySecret) && !fs.existsSync(path.join(REGISTRY_DIR, '.secret'))) {
          fs.copyFileSync(legacySecret, path.join(REGISTRY_DIR, '.secret'), fs.constants.COPYFILE_EXCL);
        }
        try { fs.chmodSync(TEAMS_FILE, 0o600); } catch { /* ACL-based platforms may not support POSIX modes */ }
      }
    }
  }
  fs.mkdirSync(REGISTRY_DIR, { recursive: true, mode: 0o700 });
  try {
    const raw = JSON.parse(fs.readFileSync(TEAMS_FILE, 'utf8'));
    registry = { version: 1, teams: Array.isArray(raw?.teams) ? raw.teams : [] };
  } catch {
    registry = { version: 1, teams: [] };
  }
  registry.teams = registry.teams.filter(t => t && t.id && t.dir);
  return registry;
}

function publicTeam(team) {
  return {
    id: team.id,
    name: team.name,
    file: path.basename(team.dir),
    dir: team.dir,
    exists: fs.existsSync(team.dir),
    createdAt: team.createdAt || null,
    lastOpenedAt: team.lastOpenedAt || null,
    legacy: Boolean(team.legacy)
  };
}

export function listTeams() {
  return registry.teams.map(publicTeam);
}

export function getTeam(id) {
  return registry.teams.find(t => t.id === String(id || '')) || null;
}

export function teamByDir(dir) {
  const resolved = path.resolve(dir);
  return registry.teams.find(t => path.resolve(t.dir) === resolved) || null;
}

export function teamDataFile(team) {
  return path.join(team.dir, 'db.sqlite');
}

/**
 * 挂载团队：准备目录、打开 SQLite、把内存库放进运行时上下文。
 * 已挂载则直接复用，避免重复读库。
 */
export function mountTeam(id) {
  const team = getTeam(id);
  if (!team) return null;
  const existing = mounted.get(team.id);
  if (existing) return existing;

  if (!fs.existsSync(team.dir)) {
    throw new Error(`团队数据目录不存在，请检查存储位置：${team.dir}`);
  }
  prepareTeamDir(team.dir, team.name);
  const sqlite = openDatabase(teamDataFile(team));
  const db = sqlite.hasData()
    ? normalizeDb({ version: 1, ...sqlite.readAll() })
    : normalizeDb(newDb());
  if (!db.workspace.name) db.workspace.name = team.name;

  const ctx = { id: team.id, name: team.name, dir: team.dir, db, sqlite };
  mounted.set(team.id, ctx);
  team.lastOpenedAt = nowIso();
  persist();

  return ctx;
}

export function unmountTeam(id) {
  const ctx = mounted.get(id);
  if (!ctx) return;
  ctx.sqlite?.close();
  mounted.delete(id);
}

/** 注册表里登记一个已存在的目录（旧数据平滑升级用），不创建成员 */
export function registerTeamDir(dir, name) {
  const resolved = path.resolve(dir);
  const existing = teamByDir(resolved);
  if (existing) return existing;
  const entry = {
    id: 'team_' + crypto.randomBytes(6).toString('hex'),
    name: String(name || path.basename(resolved).replace(/\.AssetHub$/i, '')).trim() || '团队',
    dir: resolved,
    createdAt: nowIso(),
    lastOpenedAt: null,
    legacy: true
  };
  registry.teams.push(entry);
  persist();
  return entry;
}

/**
 * 注册新团队：在用户选择的存储位置创建 <团队名>.AssetHub/，
 * 写入拥有者账号后挂载，并返回可直接登录的团队上下文。
 */
export function createTeam({ name, storageDir, account, accessCode }) {
  const teamName = String(name || '').trim().slice(0, 40);
  if (!teamName) throw new Error('团队名称不能为空');
  if (registry.teams.some(t => t.name === teamName)) {
    throw new Error(`已存在同名团队「${teamName}」，请换一个名称`);
  }
  const root = String(storageDir || '').trim();
  if (!root) throw new Error('请选择存储位置');

  const base = safeFileName(teamName).replace(/\.AssetHub$/i, '');
  const dirName = `${base}.AssetHub`;
  const dir = path.join(path.resolve(root), dirName);

  if (fs.existsSync(dir)) {
    const entries = fs.readdirSync(dir);
    if (entries.length) throw new Error(`该位置已存在同名团队文件夹：${dirName}`);
  }

  prepareTeamDir(dir, teamName);
  const entry = {
    id: 'team_' + crypto.randomBytes(6).toString('hex'),
    name: teamName,
    dir,
    createdAt: nowIso(),
    lastOpenedAt: nowIso()
  };
  registry.teams.push(entry);
  persist();

  const ctx = mountTeam(entry.id);
  runWithTeam(ctx, () => {
    ctx.db.workspace.name = teamName;
    ctx.db.members.push({
      id: uid('usr_'),
      name: String(account).trim(),
      email: `${String(account).trim()}@local`,
      role: 'owner',
      status: 'active',
      accessCodeHash: sha256(String(accessCode).trim()),
      inviteCode: '',
      credentialVersion: 1,
      createdAt: nowIso(),
      lastSeenAt: nowIso()
    });
    saveDb();
  });

  return { team: publicTeam(entry), ctx };
}

/** 团队设置里改团队名后，同步注册表显示名 */
export function renameTeam(id, name) {
  const team = getTeam(id);
  if (!team) return;
  team.name = String(name || '').trim().slice(0, 40) || team.name;
  persist();
}

/**
 * 旧版单团队数据平滑升级：
 *   - --data <目录> 指定的 <目录>/AssetHub（测试与旧部署）
 *   - 注册表目录下已有的 AssetHub（当前演示数据）
 * 只登记、不复制，数据原地保留。
 */
export function adoptLegacyTeams() {
  const candidates = [];
  if (LEGACY_DATA_HOME) {
    candidates.push(path.join(LEGACY_DATA_HOME, LEGACY_DIR_NAME));
  } else {
    candidates.push(path.join(REGISTRY_DIR, 'AssetHub'));
  }

  const adopted = [];
  for (const dir of candidates) {
    if (!fs.existsSync(dir)) continue;
    const hasDb = fs.existsSync(path.join(dir, 'db.sqlite'));
    const hasMeta = fs.existsSync(path.join(dir, 'workspace.json'));
    if (!hasDb && !hasMeta) continue;
    let name = path.basename(dir).replace(/\.AssetHub$/i, '');
    try {
      const meta = JSON.parse(fs.readFileSync(path.join(dir, 'workspace.json'), 'utf8'));
      name = String(meta.workspaceName || name).split(' · ')[0] || name;
    } catch { /* 没有标记文件，用目录名 */ }
    adopted.push(registerTeamDir(dir, name));
  }
  return adopted;
}

/**
 * 分享链接没有团队前缀：遍历注册表找到持有该 token 的团队。
 * 团队数量有限，挂载是惰性的，找不到就返回 null（视为失效链接）。
 */
export function findTeamByShareToken(token) {
  if (!token) return null;
  for (const team of registry.teams) {
    if (!fs.existsSync(team.dir)) continue;
    try {
      const ctx = mountTeam(team.id);
      if (ctx?.db?.shares?.some(share => share.token === token)) return ctx;
    } catch { /* 单个团队损坏不影响其他团队 */ }
  }
  return null;
}
