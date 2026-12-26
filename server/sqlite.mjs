/**
 * 轻量存储：Node 内置 node:sqlite（零运行时依赖）
 *
 * 设计：
 *   - 单文件库 data/db.sqlite，一次事务写多表，避免整份 JSON 重写与半写状态；
 *   - 业务层仍使用内存数组模型（getDb()），本模块只负责「库 -> 内存快照」与
 *     「内存 -> 库」两个方向，尽量不改动 API 分支；
 *   - 持久化按行签名做增量 upsert，并删除内存中已不存在的行；
 *   - HTML 版本正文不进库，仍落在 data/pages/<pageId>/r<n>.html，这里只存版本元信息。
 */
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

// 每个团队一个 SqliteStore 实例，实例内持有连接与行签名缓存。

const json = v => (v === undefined ? null : JSON.stringify(v));
const parseJson = (v, fallback) => {
  if (v === null || v === undefined) return fallback;
  try {
    return JSON.parse(v);
  } catch {
    return fallback;
  }
};
const num = v => (Number(v) || 0);

// ---------------------------------------------------------------- 表定义
// 每张表：columns 与 encode 返回值一一对应，pk 为冲突键，decode 还原业务字段名。
function spec(table, columns, pk, encode, decode, rows) {
  return {
    table,
    columns,
    pk,
    encode,
    decode,
    rows,
    pkIdx: pk.map(c => columns.indexOf(c)),
    buildSql() {
      const nonPk = this.columns.filter(c => !this.pk.includes(c));
      const marks = this.columns.map(() => '?').join(', ');
      const conflict = this.pk.join(', ');
      const update = nonPk.length
        ? `DO UPDATE SET ${nonPk.map(c => `${c} = excluded.${c}`).join(', ')}`
        : 'DO NOTHING';
      this.upsertSql = `INSERT INTO ${this.table} (${this.columns.join(', ')}) VALUES (${marks}) ON CONFLICT (${conflict}) ${update}`;
      this.deleteSql = `DELETE FROM ${this.table} WHERE ${this.pk.map(c => `${c} = ?`).join(' AND ')}`;
      return this;
    }
  };
}

const workspaceSpec = spec(
  'workspace',
  ['id', 'name', 'default_invite_role', 'created_at'],
  ['id'],
  w => [1, w?.name ?? null, w?.defaultInviteRole ?? null, w?.createdAt ?? null],
  r => ({ name: r.name, defaultInviteRole: r.default_invite_role || 'design', createdAt: r.created_at }),
  db => [db.workspace]
);

const memberSpec = spec(
  'members',
  ['id', 'name', 'email', 'role', 'status', 'access_code_hash', 'invite_code',
    'invite_expires_at', 'credential_version', 'created_at', 'last_seen_at'],
  ['id'],
  m => [m.id, m.name ?? null, m.email ?? null, m.role ?? null, m.status ?? null,
    m.accessCodeHash ?? null, m.inviteCode ?? null, m.inviteExpiresAt ?? null,
    num(m.credentialVersion), m.createdAt ?? null, m.lastSeenAt ?? null],
  r => ({
    id: r.id,
    name: r.name,
    email: r.email,
    role: r.role,
    status: r.status,
    accessCodeHash: r.access_code_hash,
    inviteCode: r.invite_code || '',
    inviteExpiresAt: r.invite_expires_at,
    credentialVersion: r.credential_version,
    createdAt: r.created_at,
    lastSeenAt: r.last_seen_at
  }),
  db => db.members
);

const categorySpec = spec(
  'categories',
  ['id', 'name', 'sort', 'created_at'],
  ['id'],
  c => [c.id, c.name ?? null, num(c.sort), c.createdAt ?? null],
  r => ({ id: r.id, name: r.name, sort: r.sort, createdAt: r.created_at }),
  db => db.categories
);

const projectSpec = spec(
  'projects',
  ['id', 'name', 'slug', 'revision', 'status', 'visibility', 'color', 'category_id',
    'starred', 'sort', 'created_by', 'created_at', 'updated_at', 'trashed_at'],
  ['id'],
  p => [p.id, p.name ?? null, p.slug ?? null, num(p.revision), p.status ?? null,
    p.visibility ?? null, p.color ?? null, p.categoryId ?? null, p.starred ? 1 : 0,
    num(p.sort), p.createdBy ?? null, p.createdAt ?? null, p.updatedAt ?? null,
    p.trashedAt ?? null],
  r => ({
    id: r.id,
    name: r.name,
    slug: r.slug,
    revision: r.revision,
    status: r.status,
    visibility: r.visibility,
    color: r.color,
    categoryId: r.category_id,
    starred: r.starred,
    sort: r.sort,
    createdBy: r.created_by,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    trashedAt: r.trashed_at
  }),
  db => db.projects
);

const groupSpec = spec(
  'groups',
  ['id', 'project_id', 'name', 'parent_id', 'is_default', 'sort'],
  ['id'],
  g => [g.id, g.projectId ?? null, g.name ?? null, g.parentId ?? null,
    g.isDefault ? 1 : 0, num(g.sort)],
  r => ({
    id: r.id,
    projectId: r.project_id,
    name: r.name,
    parentId: r.parent_id,
    isDefault: r.is_default,
    sort: r.sort
  }),
  db => db.groups
);

const pageSpec = spec(
  'pages',
  ['id', 'project_id', 'group_id', 'title', 'kind', 'state',
    'viewport_w', 'viewport_h', 'render_hints', 'self_contained', 'external_deps',
    'text_index', 'bytes', 'current_rev', 'sort', 'thumb_state', 'thumb_dirty_at',
    'created_by', 'created_at', 'updated_at', 'trashed_at'],
  ['id'],
  p => [p.id, p.projectId ?? null, p.groupId ?? null, p.title ?? null, p.kind ?? null,
    p.state ?? null, num(p.viewportW), num(p.viewportH),
    json(p.renderHints), p.selfContained ? 1 : 0, json(p.externalDeps || []),
    p.textIndex ?? '', num(p.bytes), num(p.currentRev), num(p.sort),
    p.thumbState ?? null, p.thumbDirtyAt ?? null, p.createdBy ?? null,
    p.createdAt ?? null, p.updatedAt ?? null, p.trashedAt ?? null],
  r => ({
    id: r.id,
    projectId: r.project_id,
    groupId: r.group_id,
    title: r.title,
    kind: r.kind,
    state: r.state,
    viewportW: r.viewport_w,
    viewportH: r.viewport_h,
    renderHints: parseJson(r.render_hints, null),
    selfContained: r.self_contained,
    externalDeps: parseJson(r.external_deps, []),
    textIndex: r.text_index,
    bytes: r.bytes,
    currentRev: r.current_rev,
    sort: r.sort,
    thumbState: r.thumb_state,
    thumbDirtyAt: r.thumb_dirty_at,
    createdBy: r.created_by,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    trashedAt: r.trashed_at
  }),
  db => db.pages
);

const revSpec = spec(
  'page_revs',
  ['page_id', 'n', 'hash', 'note', 'actor', 'bytes', 'restored_from', 'created_at'],
  ['page_id', 'n'],
  r => [r.pageId, num(r.n), r.hash ?? null, r.note ?? null, r.actor ?? null,
    num(r.bytes), r.restoredFrom ?? null, r.createdAt ?? null],
  r => ({
    pageId: r.page_id,
    n: r.n,
    hash: r.hash,
    note: r.note,
    actor: r.actor,
    bytes: r.bytes,
    restoredFrom: r.restored_from,
    createdAt: r.created_at
  }),
  db => db.pages.flatMap(p => (p.revs || []).map(rev => ({ ...rev, pageId: p.id })))
);

const tagSpec = spec(
  'tags',
  ['id', 'name', 'color', 'type'],
  ['id'],
  t => [t.id, t.name ?? null, t.color ?? null, t.type ?? null],
  r => ({ id: r.id, name: r.name, color: r.color, type: r.type }),
  db => db.tags
);

const pageTagSpec = spec(
  'page_tags',
  ['page_id', 'tag_id'],
  ['page_id', 'tag_id'],
  pt => [pt.pageId, pt.tagId],
  r => ({ pageId: r.page_id, tagId: r.tag_id }),
  db => db.pageTags
);

const shareSpec = spec(
  'shares',
  ['id', 'token', 'scope', 'target_id', 'mode', 'expires_at', 'enabled', 'hits',
    'revoked_at', 'created_by', 'created_at'],
  ['id'],
  s => [s.id, s.token ?? null, s.scope ?? null, s.targetId ?? null, s.mode ?? null,
    s.expiresAt ?? null, s.enabled ? 1 : 0, num(s.hits), s.revokedAt ?? null,
    s.createdBy ?? null, s.createdAt ?? null],
  r => ({
    id: r.id,
    token: r.token,
    scope: r.scope,
    targetId: r.target_id,
    mode: r.mode,
    expiresAt: r.expires_at,
    enabled: r.enabled,
    hits: r.hits,
    revokedAt: r.revoked_at,
    createdBy: r.created_by,
    createdAt: r.created_at
  }),
  db => db.shares
);

// 画布元素：页面卡片/文字/图片统一为一条元素记录。
// x/y/w/h 为画布世界坐标（未乘视图缩放）；refId 指向 pageId（type=page），
// content 承载文字正文或图片地址；style/meta 为 JSON 字符串，供画布扩展使用。
const canvasItemSpec = spec(
  'canvas_items',
  ['id', 'project_id', 'type', 'ref_id', 'title', 'content', 'x', 'y', 'w', 'h',
    'z', 'style', 'meta', 'created_by', 'created_at', 'updated_at'],
  ['id'],
  c => [c.id, c.projectId ?? null, c.type ?? null, c.refId ?? null, c.title ?? null,
    c.content ?? '', num(c.x), num(c.y), num(c.w), num(c.h), num(c.z),
    json(c.style), json(c.meta), c.createdBy ?? null, c.createdAt ?? null, c.updatedAt ?? null],
  r => ({
    id: r.id,
    projectId: r.project_id,
    type: r.type,
    refId: r.ref_id,
    title: r.title,
    content: r.content ?? '',
    x: r.x,
    y: r.y,
    w: r.w,
    h: r.h,
    z: r.z,
    style: parseJson(r.style, null),
    meta: parseJson(r.meta, null),
    createdBy: r.created_by,
    createdAt: r.created_at,
    updatedAt: r.updated_at
  }),
  db => db.canvasItems
);

// 画布连线：from/to 指向 canvas_items.id，style/meta 为 JSON。
const canvasEdgeSpec = spec(
  'canvas_edges',
  ['id', 'project_id', 'from_id', 'to_id', 'label', 'style', 'meta',
    'created_by', 'created_at', 'updated_at'],
  ['id'],
  e => [e.id, e.projectId ?? null, e.fromId ?? null, e.toId ?? null, e.label ?? null,
    json(e.style), json(e.meta), e.createdBy ?? null, e.createdAt ?? null, e.updatedAt ?? null],
  r => ({
    id: r.id,
    projectId: r.project_id,
    fromId: r.from_id,
    toId: r.to_id,
    label: r.label,
    style: parseJson(r.style, null),
    meta: parseJson(r.meta, null),
    createdBy: r.created_by,
    createdAt: r.created_at,
    updatedAt: r.updated_at
  }),
  db => db.canvasEdges
);

const SPECS = [workspaceSpec, memberSpec, categorySpec, projectSpec, groupSpec,
  pageSpec, revSpec, tagSpec, pageTagSpec, shareSpec, canvasItemSpec, canvasEdgeSpec]
  .map(s => s.buildSql());

const SCHEMA = `
CREATE TABLE IF NOT EXISTS meta (
  key   TEXT PRIMARY KEY,
  value TEXT
);
CREATE TABLE IF NOT EXISTS workspace (
  id                  INTEGER PRIMARY KEY,
  name                TEXT,
  default_invite_role TEXT,
  created_at          TEXT
);
CREATE TABLE IF NOT EXISTS members (
  id                   TEXT PRIMARY KEY,
  name                 TEXT,
  email                TEXT,
  role                 TEXT,
  status               TEXT,
  access_code_hash     TEXT,
  invite_code          TEXT,
  invite_expires_at    TEXT,
  credential_version   INTEGER,
  created_at           TEXT,
  last_seen_at         TEXT
);
CREATE TABLE IF NOT EXISTS categories (
  id         TEXT PRIMARY KEY,
  name       TEXT,
  sort       INTEGER,
  created_at TEXT
);
CREATE TABLE IF NOT EXISTS projects (
  id          TEXT PRIMARY KEY,
  name        TEXT,
  slug        TEXT,
  revision    INTEGER,
  status      TEXT,
  visibility  TEXT,
  color       TEXT,
  category_id TEXT,
  starred     INTEGER,
  sort        INTEGER,
  created_by  TEXT,
  created_at  TEXT,
  updated_at  TEXT,
  trashed_at  TEXT
);
CREATE TABLE IF NOT EXISTS groups (
  id         TEXT PRIMARY KEY,
  project_id TEXT,
  name       TEXT,
  parent_id  TEXT,
  is_default INTEGER,
  sort       INTEGER
);
CREATE TABLE IF NOT EXISTS pages (
  id             TEXT PRIMARY KEY,
  project_id     TEXT,
  group_id       TEXT,
  title          TEXT,
  kind           TEXT,
  state          TEXT,
  viewport_w     INTEGER,
  viewport_h     INTEGER,
  render_hints   TEXT,
  self_contained INTEGER,
  external_deps  TEXT,
  text_index     TEXT,
  bytes          INTEGER,
  current_rev    INTEGER,
  sort           INTEGER,
  thumb_state    TEXT,
  thumb_dirty_at TEXT,
  created_by     TEXT,
  created_at     TEXT,
  updated_at     TEXT,
  trashed_at     TEXT
);
CREATE TABLE IF NOT EXISTS page_revs (
  page_id       TEXT,
  n             INTEGER,
  hash          TEXT,
  note          TEXT,
  actor         TEXT,
  bytes         INTEGER,
  restored_from INTEGER,
  created_at    TEXT,
  PRIMARY KEY (page_id, n)
);
CREATE TABLE IF NOT EXISTS tags (
  id    TEXT PRIMARY KEY,
  name  TEXT,
  color TEXT,
  type  TEXT
);
CREATE TABLE IF NOT EXISTS page_tags (
  page_id TEXT,
  tag_id  TEXT,
  PRIMARY KEY (page_id, tag_id)
);
CREATE TABLE IF NOT EXISTS shares (
  id         TEXT PRIMARY KEY,
  token      TEXT UNIQUE,
  scope      TEXT,
  target_id  TEXT,
  mode       TEXT,
  expires_at TEXT,
  enabled    INTEGER,
  hits       INTEGER,
  revoked_at TEXT,
  created_by TEXT,
  created_at TEXT
);
CREATE TABLE IF NOT EXISTS canvas_items (
  id          TEXT PRIMARY KEY,
  project_id  TEXT,
  type        TEXT,
  ref_id      TEXT,
  title       TEXT,
  content     TEXT,
  x           REAL,
  y           REAL,
  w           REAL,
  h           REAL,
  z           INTEGER,
  style       TEXT,
  meta        TEXT,
  created_by  TEXT,
  created_at  TEXT,
  updated_at  TEXT
);
CREATE TABLE IF NOT EXISTS canvas_edges (
  id          TEXT PRIMARY KEY,
  project_id  TEXT,
  from_id     TEXT,
  to_id       TEXT,
  label       TEXT,
  style       TEXT,
  meta        TEXT,
  created_by  TEXT,
  created_at  TEXT,
  updated_at  TEXT
);

`;

// ---------------------------------------------------------------- 单团队库实例

function keyOf(s, values) {
  return s.pkIdx.map(i => String(values[i])).join('\u0000');
}

function pkParams(s, values) {
  return s.pkIdx.map(i => values[i]);
}

/**
 * 一个团队一个实例：连接、行签名缓存都随实例隔离。
 * 同一进程可同时挂载多个团队，互不影响。
 */
export class SqliteStore {
  constructor(file) {
    fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
    this.file = file;
    this.conn = new DatabaseSync(file);
    this.cache = new Map();
    // 单进程写入，用回滚日志保证事务原子性，数据目录保持单文件便于整体备份
    this.conn.exec('PRAGMA journal_mode = DELETE');
    this.conn.exec('PRAGMA synchronous = FULL');
    this.conn.exec(SCHEMA);
    // 旧库迁移：projects 缺 trashed_at 列时补上（项目回收站）
    const projCols = this.conn.prepare('PRAGMA table_info(projects)').all().map(c => c.name);
    if (!projCols.includes('trashed_at')) {
      this.conn.exec('ALTER TABLE projects ADD COLUMN trashed_at TEXT');
    }
    this.conn.prepare("INSERT INTO meta (key, value) VALUES ('schema_version', '1') ON CONFLICT (key) DO NOTHING").run();
  }

  hasData() {
    return this.conn.prepare('SELECT COUNT(*) AS c FROM members').get().c > 0;
  }

  selectAll(spec) {
    return this.conn.prepare(`SELECT * FROM ${spec.table} ORDER BY rowid`).all().map(spec.decode);
  }

  /** 读出完整快照；workspace 可能为 null，由调用方补默认值 */
  readAll() {
    const pages = this.selectAll(pageSpec);
    const revs = this.selectAll(revSpec);
    const revsByPage = new Map();
    for (const { pageId, ...rev } of revs) {
      if (!revsByPage.has(pageId)) revsByPage.set(pageId, []);
      revsByPage.get(pageId).push(rev);
    }
    for (const page of pages) page.revs = revsByPage.get(page.id) || [];

    const data = {
      workspace: this.conn.prepare('SELECT * FROM workspace WHERE id = 1').get() || null,
      members: this.selectAll(memberSpec),
      categories: this.selectAll(categorySpec),
      projects: this.selectAll(projectSpec),
      groups: this.selectAll(groupSpec),
      pages,
      tags: this.selectAll(tagSpec),
      pageTags: this.selectAll(pageTagSpec),
      shares: this.selectAll(shareSpec),
      canvasItems: this.selectAll(canvasItemSpec),
      canvasEdges: this.selectAll(canvasEdgeSpec)
    };
    if (data.workspace) data.workspace = workspaceSpec.decode(data.workspace);
    this.primeCache(data);
    return data;
  }

  primeCache(db) {
    this.cache.clear();
    for (const s of SPECS) {
      const sigs = new Map();
      for (const row of s.rows(db)) {
        const values = s.encode(row);
        sigs.set(keyOf(s, values), { sig: JSON.stringify(values), params: pkParams(s, values) });
      }
      this.cache.set(s.table, sigs);
    }
  }

  /**
   * 把内存快照增量写入库：单事务内只 upsert 变更行，并删除已消失的行。
   * verify 在提交前执行，抛错则整体回滚（供需要「写后校验」的调用方使用）。
   */
  writeAll(db, verify) {
    if (!this.conn) throw new Error('数据库未打开');
    this.conn.exec('BEGIN');
    try {
      for (const s of SPECS) {
        const sigs = this.cache.get(s.table) || new Map();
        this.cache.set(s.table, sigs);
        const seen = new Set();
        const upsert = this.conn.prepare(s.upsertSql);
        for (const row of s.rows(db)) {
          const values = s.encode(row);
          const key = keyOf(s, values);
          seen.add(key);
          const sig = JSON.stringify(values);
          const prev = sigs.get(key);
          if (prev && prev.sig === sig) continue;
          upsert.run(...values);
          sigs.set(key, { sig, params: pkParams(s, values) });
        }
        if (sigs.size !== seen.size) {
          const del = this.conn.prepare(s.deleteSql);
          for (const [key, entry] of sigs) {
            if (seen.has(key)) continue;
            del.run(...entry.params);
            sigs.delete(key);
          }
        }
      }
      if (verify) verify();
      this.conn.exec('COMMIT');
    } catch (err) {
      try { this.conn.exec('ROLLBACK'); } catch { /* 已回滚 */ }
      this.cache.clear();
      throw err;
    }
  }

  close() {
    try { this.conn?.close(); } catch { /* 已关闭 */ }
    this.conn = null;
    this.cache.clear();
  }
}

export function openDatabase(file) {
  return new SqliteStore(file);
}

