# Vue 3 前后端分离迁移方案（阶段一：结构与划分）

> 目标：放弃手拼 HTML 字符串的前端，改为 Vue 3 + Vite + Vue Router（Pinia 管理状态）；后端保留 Node 服务与 JSON + 文件存储，重构为只提供 API 的分层结构，不再渲染页面。`data/` 目录格式保持不变。

## 1. 目标目录结构

```
outputs/
├─ package.json                 # dev / build / start 脚本
├─ server/                      # 后端：只提供 API 与静态产物
│  ├─ index.mjs                 # 启动：读配置 → 建 store → 装配路由 → listen
│  ├─ app.mjs                   # createApp：中间件链 + 路由表
│  ├─ config.mjs                # 端口、数据目录、上传上限、会话天数
│  ├─ lib/
│  │  ├─ http.mjs               # readJson / sendJson / sendFile / cookie / 静态文件
│  │  ├─ errors.mjs             # ApiError + 统一 fail 结构
│  │  ├─ validate.mjs           # 参数校验（必填、枚举、ID、分页、长度）
│  │  └─ auth.mjs               # 会话签发与校验、capsFor(role)
│  ├─ store/
│  │  ├─ db.mjs                 # db.json 加载/原子保存/启动迁移
│  │  └─ files.mjs              # pages/<pageId>/r<n>.html 读写、hash、字节数
│  ├─ services/                 # 领域服务：业务规则 + 权限，不直接读写文件
│  │  ├─ projects.mjs           # 项目、归档、可见性、收藏、文件夹归属
│  │  ├─ categories.mjs         # 文件夹（内部仍叫 categories）
│  │  ├─ groups.mjs
│  │  ├─ pages.mjs              # 导入、版本、回滚、diff、insights、删除
│  │  ├─ tags.mjs
│  │  ├─ shares.mjs
│  │  ├─ members.mjs
│  │  ├─ trash.mjs
│  │  ├─ search.mjs
│  │  └─ workspace.mjs          # 团队名称、默认角色等
│  └─ routes/                   # 只做：解析 → 校验 → 调 service → 响应
│     ├─ auth.routes.mjs        # /api/auth/login|logout、/api/join
│     ├─ state.routes.mjs       # /api/state
│     ├─ projects.routes.mjs    # /api/projects*、/api/categories*
│     ├─ groups.routes.mjs
│     ├─ pages.routes.mjs       # /api/pages*、/api/fetch-url
│     ├─ tags.routes.mjs
│     ├─ shares.routes.mjs
│     ├─ members.routes.mjs
│     ├─ trash.routes.mjs
│     ├─ search.routes.mjs
│     └─ public.routes.mjs      # /view /raw /s、web/dist 静态与 history 回退
├─ web/                         # 前端：Vue 3 SPA
│  ├─ index.html
│  ├─ vite.config.ts            # /api /view /raw /s 代理到 5288
│  ├─ src/
│  │  ├─ main.ts
│  │  ├─ App.vue
│  │  ├─ api/
│  │  │  ├─ client.ts           # 单一请求入口 + 统一错误 + 401 处理
│  │  │  └─ resources.ts        # projects/pages/shares/members/... 方法
│  │  ├─ stores/                # Pinia
│  │  │  ├─ auth.ts             # me / role / caps / 登录态
│  │  │  ├─ workspace.ts        # state 快照 + 派生数据 + refresh
│  │  │  ├─ ui.ts               # 弹窗、toast、栏宽、模式
│  │  │  └─ editor.ts           # 当前页/版本、缩放平移、检查器 tab、树筛选
│  │  ├─ router/index.ts
│  │  ├─ layouts/
│  │  │  ├─ AppShell.vue        # 侧栏 + 顶栏 + 内容 + Toast/Modal 宿主
│  │  │  ├─ ProjectLayout.vue   # 项目工作台（树 + 画布 + 抽屉）
│  │  │  └─ ShareLayout.vue     # 只读分享（复用工作台，无写入口）
│  │  ├─ components/
│  │  │  ├─ base/               # AppIcon AppButton AppModal ConfirmDialog Toasts Splitter StateBadge UserMenu EmptyState
│  │  │  ├─ projects/           # ProjectGrid ProjectCard NewProjectDialog FolderDialog ProjectSettingsDialog
│  │  │  ├─ workspace/          # PageTree PageCanvas PageCard CanvasGroup PageDrawer VersionsPanel InfoPanel DevPanel TagPicker
│  │  │  ├─ editor/             # EditorShell EditorRail EditorTree EditorVersions EditorCanvas EditorInspector EditorFloatbar
│  │  │  ├─ import/             # ImportDialog（粘贴 / 文件 / 拖拽 / URL）
│  │  │  ├─ shares/             # ShareDialog ShareList
│  │  │  └─ admin/              # SettingsForm MembersTable TagsTable
│  │  └─ views/
│  │     ├─ LoginView.vue  JoinView.vue
│  │     ├─ AllProjectsView.vue  ProjectView.vue  PageEditorView.vue
│  │     ├─ SearchView.vue  TrashView.vue
│  │     ├─ SettingsView.vue  MembersView.vue  TagsView.vue  SharesView.vue
│  │     └─ ShareView.vue
│  ├─ src/styles/               # tokens.css base.css editor.css
│  └─ dist/                     # 构建产物，生产由 server 托管
├─ public/                      # 旧前端：迁移期保留，切换完成后下线
├─ data/                        # 不变（db.json + pages/ + .secret）
└─ docs/vue-migration-plan.md
```

## 2. 前端路由表

| 路径 | 视图 | 访问控制 |
| --- | --- | --- |
| `/login` | LoginView | 公开 |
| `/join/:token` | JoinView | 公开 |
| `/` | 重定向 `/all` | 登录 |
| `/all` | AllProjectsView（`?starred=1`、`?archived=1`、`?category=<id\|none>`） | 登录 |
| `/project/:id` | ProjectView（工作台画布 + 右侧详情抽屉） | 登录 |
| `/page/:id` | PageEditorView（`?tab=versions\|info\|dev`） | 登录 |
| `/search` | SearchView（`?q=`） | 登录 |
| `/trash` | TrashView | 登录 |
| `/settings` | SettingsView | owner / admin |
| `/members` | MembersView | canManageMembers |
| `/tags` | TagsView | canWrite |
| `/shares` | SharesView | canManageShares |
| `/s/:token` | ShareView（只读工作台，`scope=page\|project`） | 公开 token |
| `/:pathMatch(.*)` | NotFound | — |

> 采用 HTML5 history 路由；生产环境 `public.routes` 对非 API/非文件路径回退 `dist/index.html`。分享链接保持 `/s/:token`，页面内容仍走 `/view/:id`、`/raw/:id`。

## 3. 后端 API 分层映射

| 模块 | 端点 | 权限要点 |
| --- | --- | --- |
| auth | `POST /api/auth/login`、`POST /api/auth/logout`、`POST /api/join` | 公开 / 会话 |
| state | `GET /api/state` | 登录，返回 me、caps、projects、pages、groups、tags、categories |
| workspace | `PATCH /api/workspace` | canManage |
| projects | `POST /api/projects`；`PATCH /api/projects/:id`；`POST /api/projects/:id/archive\|unarchive` | canWrite / 归档与可见性仅管理员 |
| categories | `POST /api/categories`；`PATCH/DELETE /api/categories/:id` | 管理员 |
| groups | `POST /api/groups`；`PATCH/DELETE /api/groups/:id` | canWrite / canManage |
| pages | `POST /api/pages`（4 种导入 + 同名 conflict→version）；`GET/PATCH/DELETE /api/pages/:id`；`POST /api/pages/:id/restore\|purge`；`GET /api/pages/:id/revisions`；`GET /api/pages/:id/revisions/:n[/raw]`；`POST .../restore`；`GET .../diff`；`GET .../insights` | canWrite / canInspect / canPurge |
| import | `POST /api/fetch-url` | canWrite |
| tags | `GET/POST /api/tags`；`PATCH/DELETE /api/tags/:id` | canWrite / canManage |
| shares | `GET/POST /api/shares`；`PATCH/DELETE /api/shares/:id`；`POST .../rotate\|enable`；公开 `GET /api/share/:token`、`GET /api/share/:token/pages/:pageId` | canCreateShare / canManageShares |
| members | `GET/POST /api/members`；`PATCH/DELETE /api/members/:id`；`POST .../invite` | canManageMembers |
| trash | `GET /api/trash`；`POST /api/trash/empty` | canWrite / canEmptyTrash |
| search | `GET /api/search?q=` | 登录 |
| public | `GET /view/:id`、`GET /raw/:id`、`GET /s/:token`（SPA 回退）、静态 `dist` | 页面内容只读 |

统一约定：
- 响应：成功 `{ ok: true, ... }`；失败 `{ ok: false, message, code? }`，HTTP 状态即错误码（400/401/403/404/409/413/429）。
- 参数校验集中在 `lib/validate.mjs`，中文错误消息；状态流转校验仍在服务端（`draft → ready`；`ready → draft/delivered/deprecated`；`delivered → deprecated`；`deprecated → draft`）。
- 会话：HttpOnly `sid`、HMAC 签名、`credentialVersion` 失效旧会话，保持不变。
- 存储：`db.json` 原子写（临时文件 + rename），先写版本文件再写索引；分页与字段完全兼容现有数据。

## 4. 前端组件与状态划分

- 复用边界：
  - `PageDrawer` 同时服务工作台 dock 与编辑器右检查器（`inline` 模式），拆出 `VersionsPanel / InfoPanel / DevPanel`。
  - `EditorShell` 保留槽位机制（rail/leftTop/leftBottom/canvasTop/canvasBottom/toolbar/inspectorTop/inspectorBottom），新功能以组件插槽接入。
  - `Splitter.vue` 统一栏宽拖拽，宽度写 Pinia + localStorage（键沿用 `ah.size.*`）。
- Pinia：
  - `auth`：登录、退出、caps、路由守卫。
  - `workspace`：`state` 快照、项目/页面/分组/标签派生、`refresh()`；所有写操作成功后拉取新快照。
  - `ui`：modal 栈、confirm、toast、模式切换、栏宽。
  - `editor`：当前页与版本、zoom/pan、检查器 tab、树搜索与状态筛选（筛选只影响左树）。
- API 客户端：`client.ts` 统一 `fetch`、JSON 解析、`ApiError`、401 跳登录、错误 toast 由调用方决定；`resources.ts` 按资源暴露方法，禁止组件内散落 `fetch`。

## 5. 开发与生产运行

- 开发：`npm run dev`
  - 后端 `node server/index.mjs --port 5288`
  - 前端 `vite`（默认 5173），`/api`、`/view`、`/raw`、`/s` 代理到 5288。
- 构建：`npm run build` → `web/dist`。
- 生产：`npm start` → `node server/index.mjs`，托管 `web/dist` + API；`--data` / `ASSET_HUB_DATA` 行为不变。
- 迁移完成后旧界面入口已移除：服务端固定托管 `web/dist`，`public/` 仅保留源码与样式基准。

## 6. 分阶段计划与验收

| 阶段 | 内容 | 验收 |
| --- | --- | --- |
| P1 | 本方案（目录、路由、组件、API、运行方式） | 本文档评审通过 |
| P2 | 骨架：Vite + Vue3 + Router + Pinia；AppShell、登录、项目列表；后端分层骨架（lib/store/services/routes）+ auth/state/projects 读接口 | 登录、项目网格、收藏/文件夹/归档入口可用；`GET /api/state` 与旧版字段一致；生产构建可被后端托管 |
| P3 | 项目工作台：树/画布/卡片/抽屉、版本与信息、开发面板、四种导入、标签、搜索、回收站、归档、文件夹 | 复用 `e2e-workspace`、`verify-folders`、`verify-project-settings`、`verify-global-entries` 的断言（选择器改 `data-testid`） |
| P4 | 编辑器：三栏 + 右检查器默认展开、状态流转、开发模式、栏宽、缩放平移、槽位 | `verify-editor-splitters` 全绿（59 项），含状态流转、搜索、无类型字段、无分组按钮、画布撑满 |
| P5 | 分享只读布局、成员与三角色、团队设置、标签管理、分享管理 | `e2e-roles-share`、`e2e-admin`、`verify-modals`、`verify-settings-ui` 全绿 |
| P6 | 全量回归、文档与启动说明更新、旧 `public/` 下线 | 8 套回归全绿；`README.md` / `启动说明.md` 改写为 Vue 版本 |

## 7. 风险与处理

- 分享页原为服务端渲染：改为 SPA 路由 + `/api/share/:token`，链接与权限语义不变；需补 history 回退与失效提示。
- 缩略图 iframe 缩放、画布平移、栏宽拖拽是最易回归的交互：优先组件化并保留原 CSS 变量与本地键。
- 权限对齐：caps 仍由服务端下发，前端只做展示收敛；所有写接口继续在服务端校验。
- 数据兼容：不改 `db.json` 结构；如加 `schemaVersion` 仅追加字段，旧数据直接加载。
