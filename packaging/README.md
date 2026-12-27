# Folio 安装包

Folio 基于现有 Node 服务。安装包会把 Node 运行时放进应用内部，用户不需要单独安装 Node。工作区、Agent Skill 和项目数据写入用户目录，不放进可替换的应用安装目录。

## 桌面客户端（Electron）

桌面客户端统一使用 Electron 实现，位于 `packaging/electron/`（浏览器式多标签窗口，自动拉起本机服务）。
开发与打包说明见 [packaging/electron/README.md](electron/README.md)。旧的 Swift/AppKit（WKWebView）方案已移除。

### macOS

```sh
cd packaging/electron
npm install
npm run pack:mac
```

也可以直接在仓库根执行 `npm run pack:mac`（等价，无需切目录）。

产物在 `packaging/electron/release/`（arm64 + x64 dmg，ad-hoc 签名，适合内部试用）。
向团队或公众分发时，应使用 Apple Developer ID 签名并完成公证。
运行需要本机装有 Node 22.13+（客户端会自动探测并使用）。用户数据位于 `~/.product-workbench/registry` 与注册时选择的工作区目录。

### Windows

Windows 打包走 `packaging/electron/package.json` 里的 electron-builder NSIS 配置（x64），
在 Windows 构建机上执行 `npm run pack:win`（仓库根或 `packaging/electron` 均可），
详见 `packaging/electron/README.md` 的「Windows 打包」一节。

## 版本更新与发布（Gitee）

应用启动 8 秒后会向 `GET /api/update/check` 查询 Gitee 最新 Release，发现更高版本时在界面顶部显示「下载更新」横幅；
桌面客户端还可在菜单「检查更新… ⌘U」或侧栏「账号信息 → 应用版本」里手动触发。

**配置**（服务端环境变量，可不配——不配则静默跳过检查）：

| 变量 | 说明 |
|---|---|
| `FOLIO_GITEE_REPO` | 仓库路径，如 `yourname/folio`（公开仓库无需 token） |
| `FOLIO_GITEE_TOKEN` | 私有仓库时填 Gitee 私人令牌（repo 权限）；**公开仓库也建议配**：Gitee 对匿名 API 有 IP 级限流，配了 token 额度高得多 |

**检查逻辑**：优先走 Gitee API（能拿到当前平台的附件直链）；API 被限流或无权限时自动降级去抓
发布页 HTML 取最新版号（普通网页不受 API 限流影响），此时「下载更新」按钮会打开对应的 Release 页面。

**首次发布必须先在 Gitee 上建一个 Release**，否则客户端查不到任何版本。仓库要设为公开
（或给客户端配 `FOLIO_GITEE_TOKEN`）。

**发布流程**：

```sh
# 1. 构建 + 打包（macOS 本机出 dmg；Windows 包在 Windows 构建机上用 npm run pack:win 打后拷回 release/）
cd packaging/electron && npm install && npm run pack:mac && cd -

# 2. 一条命令发布：改版本号 → 构建 → 打 tag → 调 Gitee API 建 Release 并上传附件
#    （附件会改名成 Folio-macOS-arm64.dmg / Folio-macOS-x64.dmg，客户端按名字匹配平台）
GITEE_TOKEN=*** scripts/gitee-release.sh 2.1.0 yourname/folio
```

没配 `GITEE_TOKEN` 时脚本只构建并整理好附件（放在 `build/release/`），需手动到
`https://gitee.com/<仓库>/releases/new` 上传。

**附件命名约定**（应用按此匹配当前平台的下载直链）：
- macOS Apple Silicon：`Folio-<版本>-arm64.dmg`
- macOS Intel：`Folio-<版本>.dmg`（x64）
- Windows：`Folio Setup <版本>.exe`

Release 的 tag 必须是 `vX.Y.Z` 语义化版本（如 `v2.1.0`），应用会比较版本号决定是否提示。
