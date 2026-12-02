# DeskFlow 文档索引

维护日期：2026-12-02。根目录文档优先说明当前实现；带日期的自测段落只代表当时验证范围，当前主题入口和加载方式以主题包规范为准。

## 工程与发布

| 文档 | 用途 |
| --- | --- |
| [工程架构](architecture.md) | 前端、原生、平台边界及构建/更新链路 |
| [当前硬编码与工程待办](hardcoded-parameters-audit.md) | 已完成、部分完成和未完成事项，不沿用旧审计统计 |
| [GitLab 发布](gitlab-release-upload.md) | 命名、协议、上传说明及当前脚本差异；发布前必须处理已标明的协议冲突 |
| [macOS 迁移](macos-migration-progress.md) | 平台契约、Windows 验证范围及尚未完成的跨平台能力 |
| [诊断日志](logging.md) | 日志路径、归档、脱敏与事件 |

## 主题与界面

| 文档 | 用途 |
| --- | --- |
| [主题包规范](theme-packages.md) | JSON v5 分文件、独立模板、自定义字体、页面参数和按需加载 |
| [主题单文件包](theme-bundle-migration.md) | .dftheme 协议、独立编译、调试导入导出、单文件版本管理与逐项验收 |
| [主题作者工具](theme-authoring.md) | 独立 Markdown/起步包、页面索引、真实预览及验收边界 |
| [控件主题迁移](theme-controls-migration.md) | 按钮、输入、下拉、列表和卡片逐项接入及自测 |
| [主题语义键](theme-semantic-tokens.md) | 去除编号键、局部样式绑定和迁移前后验证 |
| [主题包按需加载](theme-package-loading.md) | 当前加载链路、失败恢复、生产分块和验收 |
| [主题 v2 迁移记录](theme-system-migration.md) | Tokens、ThemeManager 和原生材质迁移的历史实施记录 |
| [场景区域标记](scene-region-markers.md) | 页面 DOM 区域、地形、点缀避让及当前内容高度规则 |
| [界面外观](display-modes.md) | 经典/海岛材质、亮暗动画与旧模式兼容 |
| [主窗口布局](main-window-layout.md) | 8∶5 比例、缩放拖动、普通/分离及滚动规则 |
| [最大化过渡](window-maximize-transition.md) | 原生遮盖、首帧握手与中心揭幕 |
| [字号布局](font-layout.md) | 四类文字、8–48px、溢出与回归入口 |
| [键盘焦点](keyboard-focus.md) | 普通模式的轻量反馈及系统高对比度例外 |
| [截图工具栏主题](screenshot-toolbar-theme.md) | 图标/文字语义、局部模糊与内容像素边界 |

## 设备与提单

| 文档 | 用途 |
| --- | --- |
| [Android 设备管理](android-device-manager.md) | 发现、重连、投屏重试、采集、事件及 Windows 通知 |
| [测试包](test-packages.md) | 制品接口、令牌、下载和 Android 安装 |
| [独立记录窗口](independent-record-windows.md) | 提单/日志窗口、通信、焦点及材质 |
| [提单实际结果图片](submission-actual-images.md) | 默认帧、删除/恢复、附件角色及校验 |
| [客户端等待超时](submission-client-timeout.md) | 计时、查询恢复和重试边界 |

## 专项记录与历史

- [快捷键压测](hotkey-stress-2026-11-26.md)：指定日期、模拟会话的耗时和故障记录，不能作为最新性能基准。
- [Windows 流畅度分析](deskland-windows-performance-analysis.md)：固定源码快照及日志微测试，保留测量边界。
- [无用代码清理记录](unused-code-cleanup.md)：已经实施的清理与当时自测。
- [2026-10-31 项目初审](archive/project-optimization-review-2026-10-31.md)：旧结论已部分失效，当前待办见硬编码审计。
- [2026-11-24 硬编码原始审计](archive/hardcoded-parameters-audit-2026-11-24.md)：保留一次性夜间计划与历史测试，不代表当前调度或新授权。
- [2026-11-26 背景采样](archive/opaque-background-audit-2026-11-26.md)：仅适用于当时采样配置。
- [海岛设计与实施过程](archive/scene-theme-feasibility-2026-11-28.md)：当前规范已迁入主题包和区域标记文档。

旧 button-inventory.md 已删除：组件位置、液态玻璃、主题色选择器和反馈入口描述已失效；按钮职责、Tokens 与组件边界由现行架构、主题包和布局规范维护。

[用户手册](user-guide/index.html) 本轮按要求保留全部内容，尚未同步上述界面变化。

## 维护规则

修改行为时同步对应现行文档；过程报告明确日期与限制。归档后修正相对链接并更新本索引，不让过时结论继续作为现行规则。历史截图/日志位于忽略目录时保留其证据定位，不承诺它们随仓库分发。文档变更检查本地链接、引用、diff --check；只有文档变化时不把旧功能测试记为本轮执行。
