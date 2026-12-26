/* 与旧版 core.js 对齐的通用格式化与小工具，供管理类页面与弹窗共用 */

export const ROLE_LABEL: Record<string, string> = {
  owner: '所有者',
  admin: '管理员',
  design: '设计',
  dev: '开发',
  preview: '预览'
}

export const ROLE_DESC: Record<string, string> = {
  owner: '全部权限 · 可清空回收站',
  admin: '成员/分享/归档管理 · 可切换三种模式',
  design: '可新建/编辑页面、追加版本、创建分享',
  dev: '只读预览 · 查看页面结构与样式检查',
  preview: '只读查看'
}

export const STATE_LABEL: Record<string, string> = {
  draft: '草稿',
  ready: '就绪',
  delivered: '已交付',
  deprecated: '废弃'
}

export const EXPIRY_LABEL: Record<string, string> = {
  active: '生效中',
  expired: '已过期',
  revoked: '已吊销'
}

export const KIND_LABEL: Record<string, string> = {
  project: '项目',
  board: '看板',
  form: '表单',
  list: '列表',
  detail: '详情',
  doc: '文档',
  other: '其他'
}

export function kindLabel(value?: string | null): string {
  if (!value) return ''
  return KIND_LABEL[value] || value
}

export function roleLabel(role: string): string {
  return ROLE_LABEL[role] || role
}

export function roleDesc(role: string): string {
  return ROLE_DESC[role] || ''
}

export function stateLabel(value: string): string {
  return STATE_LABEL[value] || value
}

export function expiryLabel(value: string): string {
  return EXPIRY_LABEL[value] || value
}

export function fmtBytes(value?: number | null): string {
  if (value == null) return '—'
  if (value < 1024) return value + ' B'
  if (value < 1024 * 1024) return (value / 1024).toFixed(1) + ' KB'
  return (value / 1024 / 1024).toFixed(2) + ' MB'
}

export function fmtDate(iso?: string | null, full = false): string {
  if (!iso) return '—'
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return '—'
  const p = (n: number) => String(n).padStart(2, '0')
  const time = `${p(date.getMonth() + 1)}-${p(date.getDate())} ${p(date.getHours())}:${p(date.getMinutes())}`
  return full ? `${date.getFullYear()}-${time}` : time
}

export function fmtRelative(iso?: string | null): string {
  if (!iso) return ''
  const diff = Date.now() - new Date(iso).getTime()
  if (diff < 60_000) return '刚刚'
  if (diff < 3600_000) return Math.floor(diff / 60_000) + ' 分钟前'
  if (diff < 86400_000) return Math.floor(diff / 3600_000) + ' 小时前'
  if (diff < 30 * 86400_000) return Math.floor(diff / 86400_000) + ' 天前'
  return fmtDate(iso)
}

export function esc(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}
