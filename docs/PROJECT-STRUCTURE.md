# 项目结构

## 应用

- `server.mjs`：本地 HTTP 服务与 SPA 托管入口。
- `server/api.mjs`：登录、项目、页面、画布、分享和工作流接口。
- `server/sqlite.mjs`、`server/store.mjs`：团队 SQLite 与页面版本数据。
- `server/product-workflow-binding.mjs`：生成本机 Agent Skill 的团队/项目绑定并安装 Skill。
- `server/update.mjs`：Gitee 仓库版本更新检查。
- `web/src/`：Vue 页面、组件、API 客户端与样式。
- `web/dist/`：由 `npm run build` 生成，打包时纳入应用。

## 安装包

- `packaging/macos/`：原生 macOS 启动器。
- `packaging/windows/`：Windows 后台启动脚本与 Inno Setup 配置。
- `scripts/package-macos.sh`、`scripts/package-windows.ps1`：构建平台安装包。
- `assets/branding/`：Folio图标源文件和 macOS/Windows 图标。

## 用户数据

开发环境的 `data/`、构建生成的 `build/`、前端构建产物 `web/dist/` 均不应提交。团队数据由用户在应用中选择，详见 [data-layout.md](data-layout.md)。
