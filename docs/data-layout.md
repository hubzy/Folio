# 数据目录

应用安装目录与团队数据分开。升级或卸载应用不会覆盖用户项目数据。

## 本机配置

`~/.product-workbench/` 保存团队注册表、会话密钥，以及 Agent Skill 使用的活动团队绑定文件。该目录不包含页面正文。

## 团队目录

用户注册团队时选择一个父目录，应用在其中创建 `<团队名>.AssetHub/`：

```text
<团队名>.AssetHub/
├── workspace.json
├── db.sqlite
├── .secret
├── pages/<pageId>/r<n>.html
├── canvas-assets/
└── product-workflow/
```

SQLite 保存成员、项目、分组、页面版本元信息、标签、分享和画布节点。页面正文按不可变版本写入 HTML 文件；画布上传图片存入 `canvas-assets/`。工作流产物由 Skill 写入 `product-workflow/`，客户端扫描并预览。

备份时先关闭应用，再复制完整团队目录。切换团队不会移动或合并目录。
