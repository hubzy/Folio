# Folio 桌面客户端（Electron）

浏览器式多标签桌面客户端：Electron 主进程管理多个 `WebContentsView` 标签页，
自动拉起本机 folio server（`server.mjs`，127.0.0.1:5288），页面内自绘原生风格标签栏。

## 目录

- `main.js`：主进程（窗口/标签管理、server 生命周期、菜单与快捷键）
- `preload.js`：每个标签页的宿主控制桥（`window.folioHost`）
- `tabbar.js`：注入页面的自绘标签栏（主进程读取后以字符串注入，不依赖外部资源）
- `scripts/build-mac.mjs`：macOS 打包脚本
- `runtime/`：打包态的 server 运行时（由 build-mac.mjs 生成，不手改）
- `release/`：electron-builder 输出目录

## 开发启动

需要 Node 22.13+（server 用 `node:sqlite`）。首次需在本目录 `npm install`。

```bash
cd packaging/electron
npm start            # 自动检测/拉起 server（5288），打开多标签窗口
```

也可手动分两步：仓库根 `node server.mjs --port 5288`，再 `npm start`（已有 server 时直接复用）。

改了前端（`web/`）后需重新构建：仓库根 `rm -rf web/dist && npm run build`，
Electron 里 ⌘R 刷新即可看到新界面。

### 调试环境变量

| 变量 | 说明 |
|---|---|
| `FOLIO_DEVTOOLS=1` | 每个标签加载完自动开 DevTools（默认关闭） |
| `FOLIO_DEBUG_PORT=9223` | 开远程调试口，供 CDP 自动化验证 |
| `FOLIO_PORT` | server 端口（默认 5288） |
| `FOLIO_NODE_BIN` | 指定带 node:sqlite 的 Node 可执行文件 |

## 快捷键

⌘T 新建标签 · ⌘W 关闭 · ⌘⇧T 重开已关标签 · ⌘1~⌘9 跳到第 N 个标签 · ⌘` 最后一个标签 ·
Ctrl+Tab / Ctrl+⇧+Tab 循环切换 · ⌘[ ⌘] 后退/前进 · ⌘R 重载 · 鼠标中键点标签关闭该标签

## macOS 打包

```bash
cd packaging/electron
npm run pack:mac     # 清理→构建前端→组装 runtime/→electron-builder 出 dmg
```

产物在 `release/`（`identity: null`，ad-hoc 签名，适合内部分发；正式发布需 Developer ID 签名 + 公证）。
脚本会清理 ExFAT 卷上的 `._` 伴生文件，避免构建 ENOTEMPTY。

## Windows 打包

`package.json` 的 `build.win` 已配置 NSIS（x64）。在 Windows 构建机上：

```powershell
cd packaging\electron
npm install
npm run build        # 或手动：仓库根 rm -rf web/dist; npm run build
node scripts/build-mac.mjs   # 复用其中的 runtime/ 组装步骤（或手动复制 server.mjs、server/、web/dist 到 runtime/）
npx electron-builder --win
```

注意：打包态 server 依赖 Node ≥22.5 的 `node:sqlite`。Electron 自带 Node 无法解锁该模块，
主进程会自动探测 PATH 里的合格 node；正式分发 Windows 包时应把合格的 node 运行时打进安装包并设 `FOLIO_NODE_BIN`。

## 历史说明

旧 Swift/AppKit（macOS WKWebView）与 WinForms/WebView2（FolioHost.cs）方案已移除，
统一收敛到本 Electron 客户端。`packaging/windows/` 下仅剩旧 Inno Setup 脚本链，仅作参考，不再维护。