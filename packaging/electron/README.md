# Folio 桌面客户端（Electron）

浏览器式多标签桌面客户端：Electron 主进程管理多个 `WebContentsView` 标签页，
自动拉起本机 folio server（`server.mjs`，127.0.0.1:5289）。

## 顶部标签栏架构

标签栏是**独立的 WebContentsView（chrome 视图）**，不是注入到业务页面里的 DOM：

```
┌──────────────────────────────┐  ← chrome 视图   y ∈ [0, 40)
│ ●●●  ← → ⟳  [标签1][标签2][+] │
├──────────────────────────────┤
│                              │  ← 页面视图      y ∈ [40, 窗口高)
│         业务页面内容          │
└──────────────────────────────┘
```

这样设计的原因：

- **标签栏不会遮挡内容**。页面视口从 `TABBAR_HEIGHT` 开始，页面里
  `position: fixed` 的元素（模态框遮罩、右侧抽屉、右键菜单）的视口起点
  天然就在标签栏下方。旧方案把标签栏 `position: fixed` 叠在页面上、再用
  `body { padding-top }` 顶开正文，结果所有 fixed 覆盖层都被标签栏盖住。
- **只有一份标签栏 DOM**。旧方案每个标签页面各注入一份，N 个标签就有 N 份，
  每次状态变化还要向所有标签 `executeJavaScript` 推一遍。
- **不侵入业务页面**。前端 `web/` 无需任何改动，标签栏与页面彻底解耦。

## 端口与进程

- **客户端默认用 5289**，开发态浏览器用 5288 —— 两边可以同时跑，互不抢端口。
  （旧版本客户端也用 5288，开发服务一开客户端就会去复用它，客户端于是读到开发版前端与版本号。）
- 端口选择顺序：端口上已是 Folio 服务 → 直接复用（多开客户端共用一份数据，避免双进程抢同一个库）；
  端口空闲 → 用它；被其他程序占用 → 从 5289 往后顺延找 8 个端口内的空闲位。
  用 `FOLIO_PORT` 可强制指定。
- **关闭最后一个窗口即整体退出**（含自动拉起的本地服务），不留后台空壳进程占端口。
  这是单窗口工作台工具的有意行为，不走 macOS「关窗但留在 Dock」的通用应用惯例。

## 目录

- `main.js`：主进程（窗口/标签管理、server 生命周期、菜单与快捷键）
- `chrome.html`：顶部标签栏 UI（自包含的 HTML + CSS + JS，无外部资源依赖）
- `chrome-preload.js`：标签栏视图的宿主桥（转发命令 / 接收状态）
- `preload.js`：业务页面视图的宿主桥（仅暴露本地服务「重试」与只读的标签信息）
- `scripts/build-desktop.mjs`：macOS / Windows 打包脚本（`--mac` / `--win`）
- `scripts/tab-test.mjs`：多标签验收测试（CDP 驱动真实客户端）
- `runtime/`：打包态的 server 运行时（由 build-desktop.mjs 生成，不手改）
- `release/`：electron-builder 输出目录

## 开发启动

需要 Node 22.13+（server 用 `node:sqlite`）。首次需在本目录 `npm install`。

```bash
cd packaging/electron
npm start            # 自动检测/起 server（5289），打开多标签窗口
```

也可以从仓库根用 `npm run start:desktop`（等价于上面的 `npm start`）。

也可手动分两步：仓库根 `node server.mjs --port 5289`，再 `npm start`（已有 server 时直接复用）。

改了前端（`web/`）后需重新构建：仓库根 `rm -rf web/dist && npm run build`，
Electron 里 ⌘R 刷新即可看到新界面。

### 调试环境变量

| 变量 | 说明 |
|---|---|
| `FOLIO_DEVTOOLS=1` | 每个标签加载完自动开 DevTools（默认关闭） |
| `FOLIO_DEBUG_PORT=9223` | 开远程调试口，供 CDP 自动化验证 |
| `FOLIO_PORT` | server 端口（默认 **5289**；与开发态浏览器的 5288 隔离，避免互相抢端口） |
| `FOLIO_NODE_BIN` | 指定带 node:sqlite 的 Node 可执行文件 |

## 快捷键

⌘T 新建标签 · ⌘W 关闭 · ⌘⇧T 重开已关标签 · ⌘1~⌘9 跳到第 N 个标签 · ⌘` 最后一个标签 ·
Ctrl+Tab / Ctrl+⇧+Tab 循环切换 · ⌘[ ⌘] 后退/前进 · ⌘R 重载 · 鼠标中键点标签关闭该标签

## 前进 / 后退 / 刷新

标签栏左侧有后退、前进、刷新三个按钮，作用于**当前激活标签**。

需要注意一个 Chromium 的坑：`webContents.navigationHistory.canGoBack()` 对 SPA
（`history.pushState` 路由跳转）**恒为 false**，因此不能用它判断按钮可用性，
`navigationHistory.goBack()` 也会直接空操作。实现上：

- **可用状态**：用 `navigationHistory.getActiveIndex()` 与 `getAllEntries().length`
  判断（`下标 > 0` 可后退、`下标 < 总数 - 1` 可前进），这两者对 SPA 导航是准确的。
- **动作**：走页面自身的 session history，即在页面里执行 `history.back()` /
  `history.forward()`；刷新用 `webContents.reload()`。
- **刷新时机**：Chromium 的 `did-navigate-in-page` 对 `pushState` 与 `history.back()`
  都会触发，据此重新读取导航状态并刷新按钮。

## 验收测试

```bash
cd packaging/electron
npm run test:tabs          # 真实启动客户端，用 CDP 驱动并截图到 .screenshots/

# 直接验收打包产物（跑的是 release/…/Folio.app，不是开发态）
FOLIO_ELECTRON_BIN='release/mac-arm64/Folio.app/Contents/MacOS/Folio' npm run test:tabs
```

覆盖：标签栏独立视图、视口几何（标签栏不遮挡内容）、fixed 覆盖层不被遮挡、
多标签新建/切换/关闭、标题同步、前进/后退/刷新、window.open 开新标签。

无头/沙箱环境可加：`FOLIO_ELECTRON_FLAGS='--no-sandbox --disable-gpu'`。

## macOS 打包

```bash
cd packaging/electron
npm run pack:mac     # 清理→构建前端→组装 runtime/→electron-builder 出 dmg
```

也可以在仓库根直接 `npm run pack:mac`（等价，无需切目录）。

产物在 `release/`（`identity: null`，ad-hoc 签名，适合内部分发；正式发布需 Developer ID 签名 + 公证）。
脚本会清理 ExFAT 卷上的 `._` 伴生文件，避免构建 ENOTEMPTY。

## Windows 打包

`package.json` 的 `build.win` 已配置 NSIS（x64）。在 Windows 构建机上：

```powershell
cd packaging\electron
npm install
npm run pack:win
```

`pack:win` 与 `pack:mac` 共用同一套流程（重建前端 → 组装 runtime/ → 复制图标 → 调 electron-builder），
只在最后一步切换 `--win` / `--mac`，不需要再单独跑一次 mac 版脚本只为组装 runtime。

注意：打包态 server 依赖 Node ≥22.5 的 `node:sqlite`。Electron 自带 Node 无法解锁该模块，
主进程会自动探测 PATH 里的合格 node；正式分发 Windows 包时应把合格的 node 运行时打进安装包并设 `FOLIO_NODE_BIN`。

## 历史说明

旧 Swift/AppKit（macOS WKWebView）与 WinForms/WebView2（FolioHost.cs）方案已移除，
统一收敛到本 Electron 客户端；对应的旧 Inno Setup 脚本链（`packaging/windows/`）与
旧 Windows 打包脚本（`scripts/package-windows.ps1`）也一并删除，Windows 包统一走本目录的
electron-builder NSIS 配置。