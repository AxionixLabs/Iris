# DeskFlow 按钮清单

按钮主要由 `frontend/src/App.tsx` 渲染，由 `frontend/src/styles.css` 统一控制尺寸、主题和材质。

| 区域 | 主要功能 | 代码位置 | 主要类名/选择器 |
| --- | --- | --- | --- |
| 顶部窗口栏 | 提单记录、最小化、全屏、关闭 | `App.tsx:4065` | `.topbar-submission-records`、`.icon-btn` |
| 左侧导航 | 手机工具、DeviceMesh、设置及设置子页 | `App.tsx:4094`、`App.tsx:4227` | `.nav`、`.settings-nav-item` |
| 剪贴板 | 清空历史、清空搜索、复制条目 | `App.tsx:4101`、`App.tsx:4112` | `.bare-btn`、`.clipboard-search-clear`、`.clip-copy-float` |
| 截图工作区 | 立即截图及截图编辑操作 | `App.tsx:4125`、`App.tsx:4037` | `.primary`、`.tool`、`.screenshot-toolbar-float button` |
| 截图历史 | 展开/收起、删除、重新选择截图 | `App.tsx:4023` | `.screenshot-history-expand`、`.screenshot-history-delete` |
| 截图提单 | 一键提单、颜色选择、截图操作 | `App.tsx:4050`、`App.tsx:4053` | `.screenshot-quick-submit`、`.screenshot-color-palette button` |
| 设备页面 | 电源、设备选择、刷新、AI 提单、日志记录 | `App.tsx:4131`、`App.tsx:4163`、`App.tsx:4175` | `.device-screen-power`、`.device-select-trigger`、`.device-refresh` |
| 设备下拉菜单 | 设备和指派人选项 | `App.tsx:4164` 及提单表单 | `.device-select-menu>button`、`.monitor-assignee-menu>button` |
| 操作记录 | 打开日志、清空记录、查看关联链接 | `App.tsx:4182`、`App.tsx:4185`、`App.tsx:4208` | `.device-operation-log-button`、`.device-operation-clear-button`、`.device-operation-link` |
| 提单配置 | 主题、主题色、截图目录、禅道配置操作 | `App.tsx:4259`、`App.tsx:4262`、`App.tsx:4263` | `.theme-option`、`.theme-accent-picker button`、`.tool`、`.primary` |
| 禅道回显 | 关闭、重新分析、缺陷详情、确认提单 | `App.tsx:4330`、`App.tsx:4340` | `.submission-decision-dialog` 内 `.tool`、`.primary` |
| 提单/日志弹窗 | 关闭、分析、删除、继续操作 | `App.tsx:4066`、`App.tsx:4291` | `.device-log-close`、`.device-log-analyze`、`.device-log-delete` |
| AI 提单弹窗 | 模板选择、保存提示词、取消/提交 | `App.tsx:4344` | `.monitor-template-trigger`、`.monitor-prompt-save`、`.monitor-dialog-actions` |
| 环境检测 | 安装依赖、重新检测、完成、关闭 | `App.tsx:4442` | `.environment-install-button`、`.environment-dialog>footer button` |
| 更新和缓存 | 确认、取消、立即更新、稍后更新、清空缓存 | `App.tsx` 末段弹窗 | `.update-dialog`、`.cache-clear-dialog` |
| 页脚反馈 | 打开反馈菜单、联系人 | `App.tsx` 末段页脚 | `.app-footer-feedback-trigger`、`.app-footer-feedback-popover>button` |

## 液态玻璃入口

`styles.css` 末尾的 Liquid glass button system 覆盖三个界面根节点：

- `.app-shell`：主页面、设置页、缓存和更新弹窗。
- `.themed-dialog-root`：提单记录、日志、禅道回显和环境检测弹窗。
- `.screenshot-overlay`：全屏截图和标注工具栏。

统一材质包含半透明渐变、强调色边框、背景模糊、内高光和悬停阴影。`.primary`、`.danger-action`、菜单按钮、截图色板和透明图片预览按钮分别有语义覆盖，避免主操作、危险操作和特殊控件失去辨识度。
