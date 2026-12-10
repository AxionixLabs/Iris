# 单文件主题源码交付目录

可将外部作者交付的 `<id>.iristheme` 放在这里。开发服务、构建和原生宿主自动发现，无需为新增主题修改应用代码。一个主题只需提交这一个文件；建议包含源码，以便工作台继续编辑。不要与 `src/themes/<id>/` 的源码主题重名，classic 恢复主题继续由源码维护。

工作台导出 `.iristheme`，或运行：

```powershell
npm.cmd --prefix frontend run theme:bundle -- pack my-theme --source D:\MyThemes\my-theme --out theme-bundles\my-theme.iristheme
```

命令相对路径以 frontend 为基准。已有运行中的客户端无需构建，可在调试模式的“设置 → 系统设置 → 主题包”导入。此目录是可选的主题交付输入；`frontend/dist/themes/` 是生成输出，不提交。固定协议及验收见 [主题单文件包改造](../../docs/theme-bundle-migration.md)。
