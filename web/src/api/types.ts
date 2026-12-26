export type Role = 'owner' | 'admin' | 'design' | 'dev' | 'preview'
export type Mode = 'preview' | 'design' | 'dev'
export type PageState = 'draft' | 'ready' | 'delivered' | 'deprecated'
export type ProjectStatus = 'active' | 'archived'
export type Visibility = 'team' | 'private'

export interface Caps {
  canWrite: boolean
  canInspect: boolean
  canManage: boolean
  canManageMembers: boolean
  canManageShares: boolean
  canCreateShare: boolean
  canPurge: boolean
  canEmptyTrash: boolean
  modes: Mode[]
  defaultMode: Mode
}

export interface Member {
  id: string
  name: string
  email: string
  role: Role
  status: 'active' | 'invited' | 'disabled'
  createdAt?: string
  lastSeenAt?: string | null
}

export interface Project {
  id: string
  name: string
  slug: string
  revision: number
  status: ProjectStatus
  visibility: Visibility
  color: string
  categoryId: string | null
  starred: 0 | 1 | boolean
  pageCount: number
  groupCount: number
  createdAt: string
  updatedAt: string
}

export interface ProductWorkflowArtifact {
  id: string
  title: string
  type: 'document' | 'prototype' | 'decision' | string
  status: string
  requirementId?: string
  path: string
}

export interface ProductWorkflowManifest {
  projectName: string
  currentPhase: string
  updatedAt: string
  summary: string
  artifacts: ProductWorkflowArtifact[]
}

export interface ProductWorkflowIndexResponse {
  ok: true
  project: Pick<Project, 'id' | 'slug' | 'name'>
  workspacePath: string
  manifest: ProductWorkflowManifest | null
}

export interface ProductWorkflowSetupResponse {
  ok: true
  bindingFile: string
  bindingReady: boolean
  activeTeam: { teamId: string; teamName: string; dataDir: string; artifactRoot: string } | null
  skillBundlePath: string
  installedAgents: { alma: boolean; codex: boolean }
}

export interface ProductWorkflowSkillInstallResult {
  agent: 'alma' | 'codex'
  path: string
  installed: boolean
  updatedFiles: number
  backupFiles: string[]
}

export interface PageTagRef {
  id: string
  name: string
  type: 'status' | 'custom' | string
  color: string
}

export interface PageItem {
  id: string
  projectId: string
  groupId: string
  title: string
  kind?: string
  state: PageState
  viewportW: number
  viewportH: number
  selfContained?: boolean
  externalDeps?: string[]
  bytes: number
  currentRev: number
  tags?: string[]
  tagRefs?: PageTagRef[]
  createdAt: string
  updatedAt: string
  trashedAt?: string | null
}

export interface Group {
  id: string
  projectId: string
  name: string
  sort: number
  isDefault?: boolean | number
  pageCount?: number
}

export interface Tag {
  id: string
  name: string
  type: 'status' | 'custom' | string
  color: string
  sort?: number
}

export interface Category {
  id: string
  name: string
  sort: number
  count: number
}

export interface WorkspaceInfo {
  name?: string
  defaultInviteRole?: Role
  createdAt?: string
  dataDir?: string
  version?: string
}

/** 画布元素类型：page=页面卡片 / text=文字 / image=图片，后续可扩展 */
export type CanvasItemType = 'page' | 'text' | 'image' | string

export interface CanvasStyle {
  color?: string
  fontSize?: number
  fontWeight?: number | string
  textAlign?: 'left' | 'center' | 'right'
  background?: string
  radius?: number
  objectFit?: 'contain' | 'cover' | 'fill'
  [key: string]: unknown
}

/** 画布元素：统一表示页面卡片、文字、图片，位置为画布世界坐标（未乘视图缩放） */
export interface CanvasItem {
  id: string
  projectId: string
  type: CanvasItemType
  /** type=page 时指向 PageItem.id */
  refId: string | null
  title?: string | null
  /** type=text 为正文；type=image 为图片地址（data: 或 http(s): 或本地 /api 路径） */
  content: string
  x: number
  y: number
  w: number
  h: number
  z: number
  style?: CanvasStyle | null
/** 画布元素扩展元数据。 */
  meta?: Record<string, unknown> | null
  createdBy?: string
  createdAt: string
  updatedAt: string
}

export interface StatePayload {
  me: Member
  caps: Caps
  workspace?: WorkspaceInfo
  members?: Member[]
  projects: Project[]
  pages: PageItem[]
  groups: Group[]
  tags: Tag[]
  categories: Category[]
  canvasItems?: CanvasItem[]
  trashCount?: number
  info?: Record<string, string | number>
}

export interface LoginMemberOption {
  id: string
  name: string
  role?: Role
  status?: 'active' | 'invited' | 'disabled'
}

/** 团队注册表项：file 形如「外运华南.AssetHub」，dir 为完整存储路径 */
export interface TeamInfo {
  id: string
  name: string
  file: string
  dir: string
  exists: boolean
  createdAt?: string | null
  lastOpenedAt?: string | null
  legacy?: boolean
}

export interface LoginMembersResponse {
  teams?: TeamInfo[]
  team?: TeamInfo | null
  members: LoginMemberOption[]
  workspace?: { name?: string } | null
  info?: { dataDir?: string }
}

export interface RegisterTeamRequest {
  account: string
  accessCode: string
  teamName: string
  storageDir: string
}

export interface RegisterTeamResponse {
  ok: true
  team: TeamInfo
}
