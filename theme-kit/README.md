# DeskFlow 主题工具包

主题协议当前为 v5。模型和作者从 [guide.md](guide.md) 开始；它只包含开发规则和工作流，适合放入模型上下文。

文件用途：

- [guide.md](guide.md)：精简开发指南。
- [reference/index.md](reference/index.md)：按页面和配置文件拆分的参数参考。
- [starter/](starter/)：完整起步源码，作为模板唯一来源。
- [standalone-guide.md](standalone-guide.md)：包含全部参数索引和模板块的单文件交付物。

创建和预览主题：

```powershell
npm.cmd --prefix frontend run theme:new -- my-theme --name "我的主题"
npm.cmd --prefix frontend run validate:themes
npm.cmd --prefix frontend run typecheck
npm.cmd --prefix frontend run build
npm.cmd --prefix frontend run theme:preview
```

工作台地址为 `http://127.0.0.1:5188/theme-kit.html`。工作台使用真实 React 页面和模拟 API，不连接设备、不提交 BUG。修改后要检查亮色、暗色、窄窗口、控件状态和相关独立窗口。

需要单文件创建主题时使用完整交付文件：

```powershell
npm.cmd --prefix frontend run theme:new -- my-theme --name "我的主题" --from-guide ..\theme-kit\standalone-guide.md
```

完整说明和模板由 `npm.cmd --prefix frontend run theme:guide` 生成；生成过程不会覆盖精简 `guide.md`，只更新 `reference/` 和 `standalone-guide.md`。
