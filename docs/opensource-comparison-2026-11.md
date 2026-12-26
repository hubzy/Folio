# GitHub 同类开源项目检索与对比

> 检索/查证时间：2026-11-28（Asia/Shanghai）
> 数据来源：GitHub REST API `GET /repos/{owner}/{repo}`、各项目官方 README/文档。Star 数为当日快照，会持续变化；`pushed_at` 是最后一次 push 时间，不等于最后一次正式 Release。
> 标注约定：**事实** = API/官方文档明确；**推测** = 根据文档缺失或社区信息推断，已在文中单独标出。

## 0. 结论先行

**没有可以直接替代当前项目的成熟开源项目。**

最接近的是 [Dropway](https://github.com/danielpang/dropway)：它把「静态 HTML 产物 → 带版本的 URL → 一键回滚 → 密码/白名单/组织访问 → 团队」做成了完整产品，还带 MCP 部署。但它 **2026-06 才创建、3 个 star、单作者、没有资产库/标签搜索/回收站/画布/AI 生成与审阅**，只能算「方向验证」，不能算成熟替代。

成熟项目各自只覆盖一段：

| 能力 | 能覆盖的成熟项目 | 缺什么 |
| --- | --- | --- |
| 版本 + 权限 + 静态托管 | Gitea + pages-server | 不是 HTML 资产库：没有缩略图画布、标签/全文检索、页面级元信息；版本是 git commit，不是页面语义版本 |
| 团队 + 标签 + 搜索 + 分享 | Linkwarden | 偏「收藏/归档网页」，不是「团队产出的 HTML 资产」；没有 r1..rn 版本回滚 |
| AI 生成 + 改版 + 版本回退 | Dyad / bolt.diy | 单机/单用户，没有团队角色、资产库、只读分享；Dyad 是桌面应用，不能做团队服务 |
| 画布 + 多人协作 | Penpot / AFFiNE | 设计文件/文档模型，不是 HTML 页面资产版本库；没有 AI 参考页面改另一页 |
| AI + 设计画布 | Onlook | 编辑 React 代码库，不是 HTML 资产库；没有版本回滚/团队权限 |

所以当前项目真正的差异点是下面这个组合，开源里凑不齐：

> **AI 以已有页面为参考改另一页（带片段级 patch / rewrite / 草稿审阅） + 不可变版本与回滚 + 团队角色权限 + HTML 资产库（项目/分组/标签/搜索/分享/画布）**

## 1. 方向一：自托管 HTML / 静态产物管理与预览

| 项目 | 地址 | Star | 最后 push | 许可证 | 单机自托管成本 | 能覆盖 | 覆盖不了 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Dropway | [danielpang/dropway](https://github.com/danielpang/dropway) | 3 | 2026-11-20 | FSL-1.1-Apache-2.0（2 年后转 Apache-2.0；`cloud/`、`ee/` 另有许可） | 低-中：Go 服务，官方称可整套自托管；具体依赖未逐项核实 | 静态 HTML 部署、版本化 URL、一键回滚、公开/密码/白名单/组织访问、团队/组织、CLI + MCP | 资产库结构、标签/全文搜索、回收站、版本 diff 审阅、画布、AI 生成/改版；**太新，不能算成熟** |
| Gitea（+ pages-server） | [go-gitea/gitea](https://github.com/go-gitea/gitea) | 59.3k | 2026-11-27 | MIT | 低：单二进制 + SQLite；静态 Pages 需另跑第三方 pages-server（如 Codeberg Pages Server / gitea-pages） | Git 的完整版本历史/diff/回滚、组织/团队/仓库权限、Web 编辑、Pages 静态托管 | HTML 资产库体验（缩略图、项目/分组、页面状态）、跨页标签与全文搜索、过期只读分享链接、画布、AI、草稿审阅 |
| Linkwarden | [linkwarden/linkwarden](https://github.com/linkwarden/linkwarden) | 20.5k | 2026-11-26 | AGPL-3.0 | 中低：Docker Compose，app + PostgreSQL + Meilisearch，约 4GB RAM | 团队协作/合集、标签、全文搜索、整页 HTML 保存、公开合集分享、删除/归档 | 不是「作者产出的 HTML 资产」模型；没有不可变版本与回滚；没有页面编辑/导入粘贴；没有画布；细粒度角色有限；AI 仅自动标签/摘要 |

**为什么没有把 ArchiveBox / FileBrowser 放进主表**

- [ArchiveBox](https://github.com/ArchiveBox/ArchiveBox)（29.1k，MIT，2026-11-27 活跃）：强项是「网页归档」，同一 URL 可多次快照、标签、搜索、公开索引；但没有团队角色、没有回滚语义、没有画布/AI，定位是「保存网页」而不是「管理团队产出的 HTML」。作为「不可变快照 + SQLite 索引」的参考可以看。
- [filebrowser/filebrowser](https://github.com/filebrowser/filebrowser)（35.8k，Apache-2.0）：**仓库已于 2026 年归档**（`archived=true`，最后 push 2026-07-31），虽然有用户/目录权限/分享链接/HTML 预览，但不建议新项目采用。

## 2. 方向二：AI 生成页面 / 改版工作台

| 项目 | 地址 | Star | 最后 push | 许可证 | 部署成本 | 能覆盖 | 覆盖不了 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Dyad | [dyad-sh/dyad](https://github.com/dyad-sh/dyad) | 22.5k | 2026-11-24 | Apache-2.0（`src/pro` 为 FSL-1.1-Apache-2.0） | 不适用：桌面 Electron 应用；不能作为团队 Web 服务部署 | AI 生成/修改真实代码、内置版本控制、一键恢复历史版本、任意模型、GitHub 集成 | 团队角色/多租户、HTML 资产库、标签/搜索、只读分享、画布、草稿审阅 |
| bolt.diy | [stackblitz-labs/bolt.diy](https://github.com/stackblitz-labs/bolt.diy) | 20.1k | 2026-11-21 | MIT | 低：Node/浏览器运行，自带 WebContainer；需要 LLM API Key；无鉴权，不适合直接暴露公网 | 提示词生成全栈页面、代码 diff 可视化、版本历史、回退到旧版本、多模型 | 团队/权限、资产库/标签/搜索、只读分享、画布、审阅流 |
| Onlook | [onlook-dev/onlook](https://github.com/onlook-dev/onlook) | 28.0k | 2026-11-27 | Apache-2.0 | 中：Docker + Supabase/Postgres；社区资料约 2-4 vCPU / 4-8GB RAM；AI 需 Claude 或 ChatGPT 订阅 | 在真实 React 代码上可视化编辑、点选元素改样式/布局、AI 改代码、设计画布 | 不是 HTML 资产库；没有 r1..rn 版本回滚/团队角色；画布是设计画布，不是「页面卡片 + 曲线连线」的节点图；无标签/搜索/分享体系 |

**Fragments / OpenUI / screenshot-to-code 为什么没进主表**

[Fragments](https://github.com/e2b-dev/fragments)（6.4k，Apache-2.0）是「AI 生成应用」的 Next.js 模板，依赖 E2B 沙箱服务；OpenUI、screenshot-to-code 是生成演示，均没有版本/团队/资产库，属于「参考实现」而不是「可替代平台」。

## 3. 方向三：无限画布 / 原型 / 设计协作

| 项目 | 地址 | Star | 最后 push | 许可证 | 部署成本 | 能覆盖 | 覆盖不了 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Penpot | [penpot/penpot](https://github.com/penpot/penpot) | 62.4k | 2026-11-15 | MPL-2.0 | 中：docker compose 多容器（frontend/backend/PostgreSQL/Redis/exporter） | 设计/原型协作、团队与 Viewer/Editor/Admin/Owner 角色、文件 History 保存/恢复、评论、公开原型链接 | 不是 HTML 页面资产库；不能导入/版本化任意 HTML 并回滚；没有 AI 片段改版；画布是设计画布而非任意节点图 |
| AFFiNE | [toeverything/AFFiNE](https://github.com/toeverything/AFFiNE) | 79.3k | 2026-11-27 | 大部分 MIT，`packages/backend`、`packages/common/native` 为 AFFiNE EE | 中：docker compose + PostgreSQL/Redis；**生产团队使用 backend 需 EE 授权** | 文档 + edgeless 白板 + 数据库、工作区协作、公开分享、自托管 | 不是 HTML 资产版本库；没有「AI 参考已有页面改另一页」；页面级权限/审阅流与当前项目不同；EE 授权是成本项 |
| Excalidraw | [excalidraw/excalidraw](https://github.com/excalidraw/excalidraw) | 136.4k | 2026-11-27 | MIT | 低：静态站点 + excalidraw-room（协作） | 无限画布、元素模型、多人实时协作、导出/分享 | 没有项目/资产/版本/角色体系；协作房间无鉴权；不能承载 HTML 资产库 |
| tldraw | [tldraw/tldraw](https://github.com/tldraw/tldraw) | 51.6k | 2026-11-27 | tldraw SDK license（非 OSI；保留 "Made with tldraw" 水印可免费商用，去水印需商业授权） | 不是成品：SDK，需要自建应用/后端/同步，开发成本高 | 无限画布引擎、shape/binding 数据模型、相机/缩放、多人同步 | 不是可部署的产品；没有资产库/权限/AI；商用许可需评估 |

## 4. 关键能力对照矩阵

| 项目 | 不可变版本 + 回滚 | 团队/角色 | 只读分享 | 画布 | AI 片段改版 |
| --- | --- | --- | --- | --- | --- |
| 当前项目 team-html-hub | ✓ | ✓ | ✓ | ✓ | ✓ |
| Dropway | ✓ | △（组织/访问控制） | ✓ | ✗ | ✗（仅 MCP 部署） |
| Gitea + pages-server | ✓（git） | ✓ | △（公开仓库/Pages） | ✗ | ✗ |
| Linkwarden | ✗（单次保存） | △（成员/合集） | ✓（公开合集） | ✗ | △（AI 标签，不是改版） |
| Dyad | ✓ | ✗ | ✗ | ✗ | ✓ |
| bolt.diy | ✓ | ✗ | ✗ | ✗ | ✓ |
| Onlook | △（代码 git） | ✗ | △（部署） | △（设计画布） | ✓ |
| Penpot | ✓（History 恢复） | ✓（4 档角色） | ✓（公开原型） | △（设计画布） | ✗ |
| AFFiNE | △（历史记录，未逐项核实） | ✓（工作区） | ✓ | ✓（edgeless） | △（AI 写作，不是 HTML patch） |
| Excalidraw | ✗ | ✗ | △（导出/分享） | ✓ | ✗ |

> ✓ = 官方文档明确；△ = 部分能力/需插件/未完全核实；✗ = 未见实现。表格只对比与当前项目直接相关的 5 项，不追求覆盖所有功能。

## 5. 两个问题的直接回答

### 5.1 有没有可以直接替代的成熟项目？

**没有。** 凑不齐的是这个组合：

1. **资产语义**：项目/分组/页面/状态/标签/全文搜索/回收站——成熟项目里只有 Linkwarden 接近，但它是「收藏网页」而不是「团队产出的 HTML」。
2. **版本语义**：不可变 r1..rn、回滚生成新版本、乐观锁——Gitea 有 git 但没有页面语义，Dyad/bolt 有版本但没有团队资产库。
3. **协作语义**：管理员 + 设计/开发/预览三档角色、只读分享链接（可过期/吊销）——Gitea/Penpot 有角色，但没有「HTML 页面分享」这套；Linkwarden 的分享是合集而非单页/项目工作台。
4. **AI 语义**：以已有页面为参考、按片段 patch/rewrite、草稿审阅——Dyad/bolt/Onlook 都是「对着当前项目改代码」，没有「多页面资产库 + 参考页 + 审阅」这层。
5. **画布语义**：页面卡片 + 文本/图片节点 + 曲线连线 + 缩放平移——只有 tldraw/Excalidraw 提供引擎，Penpot/AFFiNE 提供设计画布，都不是「项目页面资产画布」。

**折中方案**（如果一定要换）：Gitea + pages-server 解决「版本 + 权限 + 静态托管」，Linkwarden 解决「团队 + 标签 + 搜索 + 分享」，Dyad 解决「单机 AI 改版」。但这是 3 套系统 + 账号/数据同步胶水，整体复杂度高于继续维护当前项目。

### 5.2 最值得借鉴的 2~3 个项目与设计

**1）Dyad：把「一次 AI 改动」做成可恢复的版本节点**
- 官方文档明确：每次 prompt 自动生成一个版本，聊天面板顶部有版本历史，可一键恢复；官方称不会丢失进度（恢复的具体实现细节未逐行核实）。
- 可借鉴到当前项目：`page_revs` 增加 `source=ai|manual`、`prompt`、`parentRev`、`patchSummary`；AI 草稿审阅通过后落成新 rev，回滚仍走「旧内容存成新版本」的既有语义。UI 上把版本时间线与 AI 对话轮次对齐，恢复前先预览。
- 这比「只存 HTML 快照」多了一层「为什么变成这样」的可追溯性。

**2）tldraw：shape + binding 的画布数据模型**
- tldraw 的连线不是独立存 `x1/y1/x2/y2`，而是 **binding**：绑定到两个 shape，锚点用归一化坐标表示；shape 移动/缩放时连线自动跟随。相机（camera）也是独立状态。
- 可借鉴到当前项目：`canvas_edges` 改成 `fromItemId/toItemId + fromAnchor/toAnchor`，避免卡片拖动/缩放后连线错位；画布状态拆成 `items`、`bindings`、`camera` 三层，缩放/平移只更新 camera，不触发卡片重渲染。若未来要做多人协作，tldraw 的 store/sync 分层也可参考。
- 注意许可证：tldraw 不是 MIT，商用去水印要授权；只借鉴数据模型/交互，不直接复制代码。

**3）Onlook：以「选中元素」为边界的 AI 上下文组织**
- Onlook 的做法是：在真实页面上点选元素 → 映射到源码节点 → 只把该节点、祖先链、相邻片段、计算样式送给 AI，而不是整页 HTML。
- 这正好对应当前项目的两个痛点：参考页 base64/整页上下文容易超预算；「按片段改版」需要稳定的锚点。可借鉴：参考页只提取「目标片段 + 结构路径 + 样式 token + 兄弟节点摘要」，并给每个片段生成稳定 id；AI 返回 patch 而不是整页重写，审阅时按片段 diff。
- 如果只想先做「diff 审阅」这一层，bolt.diy 的代码 diff 视图 + 版本回退是更轻的参考。

**附加一条（版本保留策略）**：Penpot 的 History 把「手动 pin 的版本永久保留」和「自动保存历史可配置保留期」分开，能控制数据库膨胀。当前项目如果要补「30 天回收站清理 / 版本保留策略」，可以直接抄这个分层。

## 6. 非开源但同定位的参考

- [Hyperclay](https://hyperclay.com/)：定位就是「Where your team's HTML files belong」，团队编辑器、分享链接、HTML 文件托管。官方明确说围栏部分 **source-available，不是 open source**（未来按版本转 MIT）。它证明了这个产品方向有真实需求，但不能作为开源替代。
- [pergam.dev](https://pergam.dev/)：把 AI 生成的 HTML 报告发布成永久、带版本的 URL（同 id 重新发布生成 v2/v3，历史保留）。未见公开 GitHub 仓库，**疑似闭源/SaaS（未核实）**，但「不可变发布 + 版本 URL」的设计值得看。

## 7. 主要来源

- GitHub REST API：各仓库 `GET https://api.github.com/repos/{owner}/{repo}`（2026-11-28 查询）
- [Dyad README](https://github.com/dyad-sh/dyad) / [Dyad 版本恢复文档](https://www.dyad.sh/blog/vibe-coding-beginner-tutorial)
- [bolt.diy 文档（diff / version history / revert）](https://stackblitz-labs.github.io/bolt.diy/)
- [Onlook 官方说明](https://www.onlook.com/llms.txt) / [Onlook 自托管资源需求](https://runthisai.com/en/tool/onlook)
- [Penpot Teams 角色](https://help.penpot.app/user-guide/account-teams/teams/) / [Penpot History 恢复](https://help.penpot.app/user-guide/designing/workspace-basics/) / [Penpot Docker 部署](https://help.penpot.app/technical-guide/getting-started/docker/)
- [AFFiNE 许可证说明](https://affine.pro/blog/open-source-notion-alternative) / [AFFiNE LICENSE](https://github.com/toeverything/AFFiNE/blob/canary/LICENSE)
- [tldraw 许可证说明](https://www.npmjs.com/package/@tldraw/tldraw)
- [Gitea](https://github.com/go-gitea/gitea) / [Codeberg Pages Server（Gitea/Forgejo Pages）](https://codeberg.org/Codeberg/pages-server)
- [Linkwarden 自托管文档](https://docs.linkwarden.app/self-hosting/setup)
- [Dropway](https://dropway.dev/) / [Dropway LICENSE](https://github.com/danielpang/dropway/blob/main/LICENSE)
- [ArchiveBox](https://archivebox.io/) / [FileBrowser 仓库（已归档）](https://github.com/filebrowser/filebrowser)
