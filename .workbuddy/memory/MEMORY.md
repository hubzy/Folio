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

## 端口与进程约定

- **桌面客户端默认端口 5289**，开发态浏览器用 5288 —— 两边可同时跑，互不抢端口。
  旧版客户端也用 5288，开发服务一开客户端就会去复用它，客户端于是读到开发版前端与版本号。
- 客户端端口选择顺序：端口上已是 Folio 服务 → 复用（多开客户端共用一份数据，避免双进程抢同一个
  SQLite）；端口空闲 → 用它；被其他程序占用 → 从 5289 往后顺延找 8 个端口内的空闲位。
  `FOLIO_PORT` 可强制指定（此时不回退）。
- **关闭最后一个窗口即整体退出**（含自动拉起的本地服务），不留后台空壳进程占端口。
  这是单窗口工作台工具的有意行为，不走 macOS「关窗但留在 Dock」的通用应用惯例。

## 版本与更新

- 版本号唯一来源是**仓库根 package.json**；打包时同步到 `packaging/electron/package.json`
  与 `runtime/package.json`（不能写 0.0.0 占位，否则客户端永远认为有新版）。
- `server/update.mjs` 的 `currentVersion()` 复用 `config.mjs` 的 `APP_VERSION`。
- Gitee Release 的附件名必须含平台标识（更新检查按名字匹配）：
  `Folio-macOS-arm64.dmg` / `Folio-macOS-x64.dmg` / `FolioSetup.exe`。
  electron-builder 的原始名不含 `macos`，发版脚本负责改名。
- **更新检查是双通道**：Gitee + GitHub 并行查，取版本更高的那个；各自都能降级到发布页 HTML。
  环境变量：`FOLIO_GITEE_REPO` / `FOLIO_GITEE_TOKEN` / `FOLIO_GITHUB_REPO` / `FOLIO_GITHUB_TOKEN`。
- 发版用 `npm run release -- <版本> [--target gitee|github|all]`（脚本 `scripts/release.sh`）。
  GitHub 仓库需先有提交（空仓库无法建 tag）。
- 检查失败要返回结构化 error（仓库未公开 / 限流 / 网络不可达），前端如实展示，不静默。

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
