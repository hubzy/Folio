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

## 版本更新与发布（Gitee + GitHub 双通道）

客户端会同时向 Gitee 与 GitHub 查询最新 Release，取版本号更高的那个通道；
某个通道被限流或不可用不影响另一个。发现更高版本时界面顶部显示「下载更新」横幅；
桌面客户端还可在菜单「检查更新… ⌘U」或侧栏「账号信息 → 应用版本」里手动触发。

**配置**（服务端环境变量，可不配——不配则静默跳过检查）：

| 变量 | 说明 |
|---|---|
| `FOLIO_GITEE_REPO` | Gitee 仓库路径，默认 `hubzyy/folio` |
| `FOLIO_GITEE_TOKEN` | Gitee 私人令牌（repo 权限） |
| `FOLIO_GITHUB_REPO` | GitHub 仓库路径，默认 `hubzy/Folio` |
| `FOLIO_GITHUB_TOKEN` | GitHub 私人令牌（repo 权限） |

> 公开仓库读 Release 不强制要 token，但**匿名 API 额度很低**（Gitee 有 IP 级 WAF 限流、
> GitHub 是 60 次/小时），配 token 后基本不会再遇到限流。

**检查逻辑**：优先走 API（能拿到当前平台的附件直链）；API 不可用时自动降级去抓发布页 HTML
（普通网页不受 API 限流影响），此时「下载更新」按钮会打开对应的 Release 页面。

**首次发布必须先建一个 Release**，否则客户端查不到任何版本。仓库要设为公开（或配 token）。

**发布流程**：

```sh
# 1. GitHub 仓库若还是空的，先把代码推上去（tag 需要指向已有提交）
git remote add github https://github.com/hubzy/Folio.git
git push github master:main

# 2. 构建 + 打包（macOS 本机出 dmg；Windows 包在 Windows 构建机上用 npm run pack:win 打后拷回 release/）
npm run pack:mac

# 3. 一条命令双通道发布：改版本号 → 构建 → 打 tag → 建 Release → 上传附件
#    （附件会改名成 Folio-macOS-arm64.dmg / Folio-macOS-x64.dmg，客户端按名字匹配平台）
GITEE_TOKEN=*** GITHUB_TOKEN=*** npm run release -- 2.1.0

# 只发其中一个平台：npm run release -- 2.1.0 --target gitee
```

没配对应 token 时该通道会被跳过，但附件仍会整理好放在 `build/release/`，可手动上传。

**附件命名约定**（应用按此匹配当前平台的下载直链）：
- macOS Apple Silicon：`Folio-<版本>-arm64.dmg`
- macOS Intel：`Folio-<版本>.dmg`（x64）
- Windows：`Folio Setup <版本>.exe`

Release 的 tag 必须是 `vX.Y.Z` 语义化版本（如 `v2.1.0`），应用会比较版本号决定是否提示。
