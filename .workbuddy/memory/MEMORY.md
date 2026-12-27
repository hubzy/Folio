# Folio 项目长期记忆

## 桌面客户端（Electron）架构约定

- 顶部标签栏是**独立的 chrome WebContentsView**（`packaging/electron/chrome.html` +
  `chrome-preload.js`），**不再注入业务页面**。
  - chrome 视图占 `y ∈ [0, TABBAR_HEIGHT=40)`，页面视图占 `y ∈ [40, 窗口高)`，两者不重叠。
  - 页面视图用 `contentView.addChildView(view, 0)` 插入，保证 chrome 视图在最上层。
  - 理由：页面里 `position:fixed` 的浮层（模态框遮罩、右侧抽屉、右键菜单）相对**视口**定位，
    只要视口从标签栏下方开始就不会被盖住；注入式方案无法保证这一点。
- 标题同步走 Electron 原生 `page-title-updated` 事件；前端 `web/src/router/index.ts`
  的 `syncDocumentTitle()` 负责把路由名写进 `document.title`。
- `packaging/electron/preload.js` 只暴露 `folioHost.retryServer()` 与只读的
  `folioHost.tabInfo()`（供自动化验收定位激活标签）。
- 验收：`cd packaging/electron && npm run test:tabs`；
  验收打包产物用 `FOLIO_ELECTRON_BIN='release/mac-arm64/Folio.app/Contents/MacOS/Folio' npm run test:tabs`。

## Chromium Navigation API 的坑（SPA 前进后退）

实测于 Electron 33 / Chromium 130：

- `webContents.navigationHistory.canGoBack()` 对 SPA（`history.pushState` 路由跳转）**恒为 false**；
  `navigationHistory.goBack()` 与已废弃的 `webContents.goBack()` 都会**空操作**。
  （`canGoForward()` 反而是准的，`wc.goForward()` 也能用。）
- 但 `navigationHistory.getActiveIndex()` 与 `getAllEntries().length` 对 SPA 导航**准确**。
- 正确做法：
  - 可用状态：`canGoBack = getActiveIndex() > 0`、`canGoForward = getActiveIndex() < entries.length - 1`。
  - 动作：在页面内执行 `history.back()` / `history.forward()`；刷新用 `webContents.reload()`。
  - 刷新时机：`did-navigate-in-page` 对 `pushState` 与 `history.back()` 都会触发，
    在该事件后延后一拍再读 Navigation API 即可拿到准确状态。

## 其他约定

- 桌面客户端里 `window.open()` **必然返回 null**（宿主用 `setWindowOpenHandler` 接管并 `{action:'deny'}`）。
  因此 `openLink()` 在桌面端不能兜底 `location.href = url`，否则会同时「新标签打开 + 当前标签被导航走」。
  判断桌面端优先看 preload 注入的 `window.folioHost.isDesktop`，UA 里的 `FolioHost/` 作为兜底。
- 打包图标源是 `assets/branding/folio-icon-1024.png`（由 `folio.icns` 转出）；
  **不要用 `assets/branding/icon-1024.png`**，那是旧 AssetHub 品牌图标。
- 打包态 server 依赖 Node ≥22.5 的 `node:sqlite`；`nodeForServer()` 会显式扫描
  nvm / fnm / volta / asdf / mise 目录，避免 Finder 启动时 PATH 过短导致白屏。
- `build-mac.mjs` 原地覆盖同步 `runtime/`，会残留旧 hash 的 assets chunk（不影响运行，仅累积冗余）。
- 验收脚本 `scripts/tab-test.mjs`：
  - 必须直接 spawn `require('electron')` 得到的真实二进制（`node_modules/.bin/electron` 是包装脚本，
    kill 只会杀掉包装进程，真实客户端变孤儿占用调试端口，导致测到旧客户端）。
  - 调试端口每次动态取空闲端口；启动前清理占用 5288 的残留 server，并断言 server 下发的
    `index.html` 与磁盘产物一致。
  - 断言某个标签的路径时，要先固定住该标签的 CDP client（双击/开新标签后激活标签会变）。
