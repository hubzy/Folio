# Folio集成

Folio负责多项目管理、工作流产物总览和文件预览。「Folio」是随应用分发的 Agent Skill，正式名称为 `folio`：在 Alma 中输入 `/folio`，在 Codex 中输入 `$folio` 或从 Skill 列表选择。

## 首次使用

1. 安装并启动Folio，注册或选择团队，指定团队数据目录。
2. 在所有项目首页点击「一键安装到 Alma + Codex」。安装器会把 `skills/folio/` 复制到对应 Agent 的 Skill 目录；覆盖同名文件前会生成备份。
3. 打开或新建项目，在 Alma 中调用 `/folio`，或在 Codex 中选择 `folio`，并提供项目名称和需求背景。
4. 按 Skill 流程先拆解需求，再围绕同一原型持续评审和迭代。
5. 回到项目的「需求与原型」页面，刷新并集中查看文档、决策和原型。

## 绑定与产物位置

成功登录后，Folio会写入 `~/.product-workbench/product-workflow.json`。Skill 读取活动团队的数据目录，再使用项目 slug 定位项目产物。项目文件写在：

```text
<team-data-dir>/product-workflow/<project-slug>/
```

Skill 名称改为 `folio`，但已存在的工作流产物目录继续叫 `product-workflow`，避免移动或丢失旧项目文件。`manifest.json` 记录项目名、当前阶段、摘要和文件清单；Markdown 用于需求与决策，HTML 用于可预览原型。

Skill 不会编辑 Alma 本体。Folio只读取并预览这些产物。团队数据目录应与应用安装目录分开，升级应用不会覆盖项目数据。
