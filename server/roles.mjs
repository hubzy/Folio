/**
 * 角色与权限
 *
 * 角色：owner / admin（管理员） + design 设计 / dev 开发 / preview 预览（普通成员三档）
 * 管理员可切换预览 / 设计 / 开发三种模式，服务端权限始终以 owner/admin 计算。
 *
 * 页面可见性需要按页面所属项目判断，db 读取器由 store.mjs 注入，
 * 以保证依赖方向单一（store -> roles）。
 */
import { fail } from './http.mjs';

let resolveDb = () => null;

export function bindDb(getter) {
  resolveDb = getter;
}

const ADMIN_ROLES = new Set(['owner', 'admin']);
const MEMBER_ROLES = new Set(['design', 'dev', 'preview']);
export const isAdmin = m => !!m && ADMIN_ROLES.has(m.role);
export const canWrite = m => !!m && (ADMIN_ROLES.has(m.role) || m.role === 'design');
export const canInspect = m => !!m && (ADMIN_ROLES.has(m.role) || m.role === 'dev');
export const canCreateShare = m => canWrite(m);

export function capsFor(m) {
  const manage = isAdmin(m);
  return {
    role: m.role,
    canWrite: canWrite(m),
    canInspect: canInspect(m),
    canManage: manage,
    canManageProjects: manage,
    canManageMembers: manage,
    canManageShares: manage,
    canCreateShare: canCreateShare(m),
    canPurge: m.role === 'owner',
    canEmptyTrash: m.role === 'owner',
    modes: manage ? ['preview', 'design', 'dev'] : [m.role === 'design' ? 'design' : m.role === 'dev' ? 'dev' : 'preview'],
    defaultMode: m.role === 'design' ? 'design' : m.role === 'dev' ? 'dev' : manage ? 'design' : 'preview'
  };
}

export function canSeeProject(m, project) {
  if (!m || !project) return false;
  if (project.trashedAt) return false; // 回收站里的项目不对任何入口展示
  if (isAdmin(m)) return true;
  return project.visibility !== 'private' || project.createdBy === m.id;
}

export function canSeePage(m, page) {
  const db = resolveDb();
  const project = db?.projects?.find(p => p.id === page?.projectId);
  return canSeeProject(m, project);
}

/**
 * 项目资源的唯一服务端授权策略：可见性、角色、归档状态与实体项目归属。
 * 路由只声明读写意图，不再分别拼接权限条件。
 */
function deny(status, code, message) {
  return { status, code, message };
}

function authorizeProject(me, project, { write = false, adminOnly = false, allowArchived = true } = {}) {
  if (!project) return deny(404, 'PROJECT_NOT_FOUND', '项目不存在');
  if (!canSeeProject(me, project)) return deny(403, 'PROJECT_FORBIDDEN', '无权访问该项目');
  if (adminOnly && !isAdmin(me)) return deny(403, 'PROJECT_FORBIDDEN', '仅管理员可执行该操作');
  if (write && !canWrite(me)) return deny(403, 'PROJECT_FORBIDDEN', '当前角色不能修改该项目');
  if (write && !allowArchived && project.status === 'archived') {
    return deny(409, 'PROJECT_ARCHIVED', '项目已归档，禁止导入、编辑或追加版本');
  }
  return null;
}

function authorizeEntity(me, entity, options = {}) {
  const { notFoundMessage = '对象不存在', expectedProjectId = '', ...projectOptions } = options;
  if (!entity) return deny(404, 'RESOURCE_NOT_FOUND', notFoundMessage);
  if (expectedProjectId && entity.projectId !== expectedProjectId) {
    return deny(403, 'PROJECT_SCOPE_MISMATCH', '资源不属于指定项目');
  }
  const db = resolveDb();
  const project = db?.projects?.find(p => p.id === entity.projectId);
  return authorizeProject(me, project, projectOptions);
}

function sendDenial(res, denial) {
  if (!denial) return true;
  fail(res, denial.status, denial.message, { code: denial.code });
  return false;
}

export function guardProject(res, me, project, options = {}) {
  return sendDenial(res, authorizeProject(me, project, options));
}

export function guardEntity(res, me, entity, options = {}) {
  return sendDenial(res, authorizeEntity(me, entity, options));
}

/** 无项目上下文的批量请求必须失败关闭，不能退化为全工作区数据。 */
export function guardProjectScope(res, projectId) {
  if (String(projectId || '').trim()) return true;
  return sendDenial(res, deny(403, 'PROJECT_SCOPE_REQUIRED', '缺少项目作用域，已拒绝批量访问'));
}

export function inviteExpiry(m) {
  if (m.inviteExpiresAt) return m.inviteExpiresAt;
  return new Date(new Date(m.createdAt).getTime() + 7 * 86400_000).toISOString();
}

export function publicMember(m) {
  const invited = m.status === 'invited';
  return {
    id: m.id,
    name: m.name,
    email: m.email,
    role: m.role,
    status: m.status,
    createdAt: m.createdAt,
    lastSeenAt: m.lastSeenAt,
    inviteCode: invited ? m.inviteCode : '',
    inviteExpiresAt: invited ? inviteExpiry(m) : null,
    inviteExpired: invited ? Date.now() > new Date(inviteExpiry(m)).getTime() : false
  };
}
