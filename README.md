# Folio

**需求、项目与原型，一处管理。** Folio 用于管理多个产品项目，并集中查看需求分析、决策记录和原型页面。Alma 或 Codex 通过 Folio Skill 处理需求拆解与原型产出；Folio 提供项目总览、文件预览和版本管理。

## 安装与启动

macOS/Windows 桌面客户端基于 Electron（`packaging/electron/`），浏览器式多标签窗口。首次启动会自动运行本地服务并打开工作台；需要本机装有 Node.js 22.13+（服务端使用内置 `node:sqlite`）。安装目录只放应用文件，项目数据保存在用户选定的数据目录。

安装与打包细节见 [packaging/README.md](packaging/README.md)。产品品牌见 [docs/BRAND.md](docs/BRAND.md)，Skill 与项目目录约定见 [docs/PRODUCT-WORKFLOW-INTEGRATION.md](docs/PRODUCT-WORKFLOW-INTEGRATION.md)。

## 从源码运行

需要 Node.js 22.13 或更高版本（服务端使用内置 `node:sqlite`）。

```bash
npm install
npm run build
npm start                # 仅本地服务，浏览器打开 http://127.0.0.1:5288
npm run start:desktop    # 桌面客户端（Electron 多标签窗口，服务跑在 5289）
```

前端开发时分别运行 `npm run dev:api` 与 `npm run dev`。

### 常用脚本

| 命令 | 说明 |
|---|---|
| `npm run dev` / `npm run dev:api` | 前端 / 服务端开发模式（带热重载） |
| `npm run build` | 构建前端到 `web/dist` |
| `npm run typecheck` | 前端类型检查（vue-tsc） |
| `npm test` | 单元测试 + 权限安全测试 |
| `npm run test:desktop` | 桌面客户端多标签验收（真实启动 Electron + CDP 驱动） |
| `npm run test:all` | 类型检查 + 全部测试 |
| `npm run pack:mac` / `npm run pack:win` | 打 macOS dmg / Windows 安装包 |
| `npm run clean` | 清理旧构建产物（加 `--all` 连安装包一起清） |

## 项目数据

首次打开可注册团队并选择数据目录。每个团队数据目录包含 SQLite 索引、页面 HTML 版本、画布图片和工作流产物，不随应用升级覆盖。团队注册信息与会话密钥放在 `~/.product-workbench/registry`。

需求与原型板块读取项目目录下的工作流产物，并支持预览 HTML、Markdown 和图片。Alma 中调用 `/folio`；Codex 中调用 `$folio` 或从 Skill 列表选择。Skill 通过 `~/.product-workbench/product-workflow.json` 获取活动团队和数据目录。

## 当前目录

- `server.mjs`、`server/`：本地服务、项目 API、画布、页面预览、团队数据与 Skill 安装绑定。
- `web/`：Vue 3 + TypeScript 客户端。
- `skills/folio/`：随应用分发的 Agent Skill。
- `packaging/electron/`：Electron 桌面客户端（多标签宿主 + 打包脚本，详见其 README）。
- `scripts/`：清理与发布辅助脚本。
- `docs/`：产品、品牌、存储和画布说明。
- `data/`：本机开发数据；已忽略，不纳入应用发布。
