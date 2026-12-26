import { api } from './client'
import type {
  CanvasItem, CanvasItemType, Category, LoginMembersResponse,
  Member, PageItem, ProductWorkflowIndexResponse, ProductWorkflowSetupResponse, ProductWorkflowSkillInstallResult,
  Project, RegisterTeamRequest, RegisterTeamResponse, StatePayload, TeamInfo
} from './types'


export const teamApi = {
  list: () => api.get<{ teams: TeamInfo[] }>('/api/teams'),
  register: (body: RegisterTeamRequest) => api.post<RegisterTeamResponse>('/api/teams/register', body),
  pickFolder: () => api.post<{ ok: true; path: string; canceled?: boolean }>('/api/system/pick-folder')
}

export const authApi = {
  members: (teamId?: string) =>
    api.get<LoginMembersResponse>('/api/auth/members', teamId ? { team: teamId } : undefined),
  join: (body: { code: string; name: string; email: string; accessCode: string; team?: string }) =>
    api.post<{ ok: true }>('/api/join', body),
  login: (member: string, code: string, team: string) =>
    api.post<{ ok: true; me: Member; team?: TeamInfo }>('/api/auth/login', { member, code, team }),
  logout: () => api.post<{ ok: true }>('/api/auth/logout')
}

export const stateApi = {
  get: () => api.get<StatePayload>('/api/state')
}

export const projectApi = {
  create: (body: { name: string; color?: string }) =>
    api.post<{ ok: true; project: Project; state: StatePayload }>('/api/projects', body),
  patch: (id: string, body: Record<string, unknown>) =>
    api.patch<{ ok: true; project: Project; state: StatePayload }>(`/api/projects/${id}`, body),
  archive: (id: string) => api.post<{ ok: true; state: StatePayload }>(`/api/projects/${id}/archive`),
  unarchive: (id: string) => api.post<{ ok: true; state: StatePayload }>(`/api/projects/${id}/unarchive`),
  trash: (id: string) => api.post<{ ok: true; state: StatePayload }>(`/api/projects/${id}/trash`),
  restore: (id: string) => api.post<{ ok: true; state: StatePayload }>(`/api/projects/${id}/restore`),
  purge: (id: string) => api.del<{ ok: true; state: StatePayload }>(`/api/projects/${id}/purge`)
}

export const productWorkflowApi = {
  setup: () => api.get<ProductWorkflowSetupResponse>('/api/product-workflow/setup'),
  installSkill: (agent: 'alma' | 'codex' | 'both') =>
    api.post<{ ok: true; results: ProductWorkflowSkillInstallResult[] }>('/api/product-workflow/install-skill', { agent }),
  index: (projectId: string) =>
    api.get<ProductWorkflowIndexResponse>(`/api/projects/${encodeURIComponent(projectId)}/product-workflow`),
  file: (projectId: string, relativePath: string) =>
    api.get<{ path: string; content: string }>(
      `/api/projects/${encodeURIComponent(projectId)}/product-workflow/file`, { path: relativePath }
    ),
  previewUrl: (projectId: string, relativePath: string) =>
    `/api/projects/${encodeURIComponent(projectId)}/product-workflow/file?path=${encodeURIComponent(relativePath)}`
}

export const categoryApi = {
  create: (name: string) =>
    api.post<{ ok: true; category: Category; state: StatePayload }>('/api/categories', { name }),
  patch: (id: string, body: { name?: string }) =>
    api.patch<{ ok: true; category: Category; state: StatePayload }>(`/api/categories/${id}`, body),
  remove: (id: string) => api.del<{ ok: true; state: StatePayload }>(`/api/categories/${id}`)
}

export const pageSrc = (pageId: string, rev?: number) =>
  rev ? `/view/${pageId}?rev=${rev}` : `/view/${pageId}`

export const groupApi = {
  create: (projectId: string, name: string) =>
    api.post<{ ok: true; state: StatePayload }>('/api/groups', { projectId, name }),
  reorder: (projectId: string, items: Array<{ id: string; sort: number }>) =>
    api.post<{ ok: true; state: StatePayload }>('/api/groups/reorder', { projectId, items })
}

export interface CanvasPayload {
  ok: true
  items: CanvasItem[]
}

export interface CanvasItemCreate {
  projectId: string
  type: CanvasItemType
  refId?: string | null
  title?: string
  content?: string
  x: number
  y: number
  w?: number
  h?: number
  z?: number
  style?: CanvasItem['style']
  meta?: CanvasItem['meta']
}

export type CanvasItemPatch = Partial<Pick<CanvasItem,
  'x' | 'y' | 'w' | 'h' | 'z' | 'title' | 'content' | 'style' | 'meta'>> & {
  expectedUpdatedAt?: string
}

/** 复制/粘贴：源节点 id + 目标世界坐标；服务端按源记录重新生成副本 */
export interface CanvasCloneEntry {
  id: string
  x: number
  y: number
}

export interface CanvasCloneResult {
  ok: true
  items: CanvasItem[]
  pages: string[]
}

export const canvasApi = {
  get: (projectId: string) => api.get<CanvasPayload>(`/api/canvas/${projectId}`),
  createItem: (body: CanvasItemCreate) =>
    api.post<{ ok: true; item: CanvasItem }>('/api/canvas/items', body),
  patchItem: (id: string, body: CanvasItemPatch) =>
    api.patch<{ ok: true; item: CanvasItem }>(`/api/canvas/items/${id}`, body),
  materialize: (projectId: string, items: Array<{ refId: string; title: string; x: number; y: number; w: number; h: number; z: number }>) =>
    api.post<{ ok: true; items: CanvasItem[] }>('/api/canvas/items/materialize', { projectId, items }),
  createPage: (body: { projectId: string; title?: string; html?: string; x: number; y: number; w?: number; h?: number; z?: number; meta?: unknown }) =>
    api.post<{ ok: true; page: import('./types').PageItem; item: CanvasItem; state: StatePayload }>('/api/canvas/page', body),
  batch: (projectId: string, items: Array<CanvasItemPatch & { id: string }>) =>
    api.post<{ ok: true; conflicts: Array<{ id: string; conflict: boolean; current: CanvasItem }>; items: CanvasItem[] }>(
      '/api/canvas/items/batch', { projectId, items }
    ),
  clone: (body: { sourceProjectId: string; targetProjectId: string; items: CanvasCloneEntry[] }) =>
    api.post<CanvasCloneResult>('/api/canvas/clone', body),
  removeItem: (id: string) => api.del<{ ok: true; pageTrashed?: string | null }>(`/api/canvas/items/${id}`),
  uploadImage: (file: Blob) =>
    api.postBinary<{ ok: true; url: string }>('/api/canvas/asset', file, file.type || 'image/png')
}

export interface RevisionItem {
  n: number
  hash?: string
  note?: string
  actor?: string
  bytes?: number
  restoredFrom?: number | null
  createdAt?: string
  /** 内容与当前版本一致时服务端未新增版本 */
  deduped?: boolean
}

export const pageApi = {
  revisions: (id: string) =>
    api.get<{ ok: true; revs: RevisionItem[] }>(`/api/pages/${id}/revisions`),
  raw: (id: string, rev: number) =>
    api.get<string>(`/api/pages/${id}/revisions/${rev}/raw`),
  /** 版本逐行 diff：from/to 省略时对比上一版本与当前版本 */
  diff: (id: string, from?: number, to?: number) =>
    api.get<{
      ok: true; from: number; to: number
      rows: Array<{ type: 'context' | 'add' | 'remove'; text: string; oldNo?: number; newNo?: number }>
      stats: { added: number; removed: number; total: number }
    }>(`/api/pages/${id}/diff`, { ...(from ? { from } : {}), ...(to ? { to } : {}) }),
  createRevision: (id: string, body: { html: string; note?: string; baseRev?: number }) =>
    api.post<{ ok: true; revision: RevisionItem; currentRev: number; state: StatePayload }>(
      `/api/pages/${id}/revisions`, body
    ),
  patch: (id: string, body: { title?: string; state?: string; groupId?: string; sort?: number }) =>
    api.patch<{ ok: true; page: PageItem; state: StatePayload }>(`/api/pages/${id}`, body),
  /** 左侧树拖拽：一次性提交新的分组归属与排序，只返回一次 state */
  reorder: (projectId: string, items: Array<{ id: string; groupId: string; sort: number }>) =>
    api.post<{ ok: true; state: StatePayload }>('/api/pages/reorder', { projectId, items }),
  remove: (id: string) => api.del<{ ok: true; state: StatePayload }>(`/api/pages/${id}`)
}
