# Folio 安装包

Folio 基于现有 Node 服务。安装包会把 Node 运行时放进应用内部，用户不需要单独安装 Node。工作区、Agent Skill 和项目数据写入用户目录，不放进可替换的应用安装目录。

## macOS

在 macOS 上运行：

```sh
npm run build
scripts/package-macos.sh
```

产物为 `build/release/Folio-macOS-<架构>.dmg`。把 Folio 拖到 Applications，再打开应用。它会启动本机服务，并在 App 内嵌窗口（WKWebView）里直接打开工作台，不跳转外部浏览器。退出 Folio 会停止该服务。用户数据位于 `~/.product-workbench/registry` 与注册时选择的工作区目录。

`NODE_BINARY` 可指定同架构的 Node 22.13+ 运行时；未指定时使用当前 PATH 中的 Node。安装包已包含该运行时。

本地生成的 DMG 使用 ad-hoc 签名，适合内部试用。向团队或公众分发时，应使用 Apple Developer ID 签名并完成公证。

## Windows

在 Windows 10/11 x64 的构建机上运行：

```powershell
npm run build
powershell -ExecutionPolicy Bypass -File scripts/package-windows.ps1
```

脚本从 nodejs.org 下载 Node Windows 运行时，并用官方 `SHASUMS256.txt` 校验压缩包。它将运行时放入安装包，生成 staging 目录。安装 Inno Setup 6 后再运行该脚本会输出 `build/release/FolioSetup.exe`。注册工作区与项目资料不会放进程序目录；卸载时会停止服务但保留用户数据与 Agent Skill。

**内嵌窗口（可选）**：构建机上装有 .NET 8 SDK 时，脚本会额外编译 `packaging/windows/FolioHost.cs`（WinForms + WebView2），把桌面宿主放进安装包。安装后快捷方式直接打开 App 内嵌窗口，不再跳浏览器；构建机没有 dotnet 时自动回退旧行为（启动服务 + 默认浏览器）。WebView2 Runtime 为 Win10/11 系统组件，宿主打不开时也会自动回退浏览器。

该安装包面向 Windows x64。macOS 安装包按构建机与 `NODE_BINARY` 架构生成；要支持 Intel 与 Apple Silicon，需要分别构建对应架构。

## 版本更新与发布（Gitee）

应用启动 8 秒后会向 `GET /api/update/check` 查询 Gitee 最新 Release，发现更高版本时在界面顶部显示「下载更新」横幅。

**配置**（服务端环境变量，可不配——不配则静默跳过检查）：

| 变量 | 说明 |
|---|---|
| `FOLIO_GITEE_REPO` | 仓库路径，如 `yourname/folio`（公开仓库无需 token） |
| `FOLIO_GITEE_TOKEN` | 私有仓库时填 Gitee 私人令牌（repo 权限） |

**发布流程**：

```sh
# 1. 构建 + 打包（macOS 本机；Windows 包在 Windows 构建机上 npm run package:windows 后拷回 build/release）
npm run build && npm run package:mac

# 2. 一条命令发布：改版本号 → 构建 → 打 tag → 调 Gitee API 建 Release 并上传附件
GITEE_TOKEN=*** scripts/gitee-release.sh 2.1.0 yourname/folio
```

**附件命名约定**（应用按此匹配当前平台的下载直链）：
- macOS Apple Silicon：`Folio-macOS-arm64.dmg`
- macOS Intel：`Folio-macOS-x64.dmg`
- Windows：`FolioSetup.exe`

Release 的 tag 必须是 `vX.Y.Z` 语义化版本（如 `v2.1.0`），应用会比较版本号决定是否提示。
