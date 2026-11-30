# 主窗口最大化过渡

最大化会先扩展 WinForms/Acrylic 窗口，再由 WebView2 提交新尺寸画面。网页内的遮罩也属于旧 WebView 表面，不能遮住这段时间露出的原生背景；最终 DOM 尺寸正确不能证明过渡过程没有闪烁。

当前过渡采用独立的 `WindowTransitionForm`：

1. 前端将当前主题的 `--df-color-page` 和减少动画偏好传给 `toggle_fullscreen`。
2. 原生覆盖窗口与目标窗口的位置、大小一致：最大化时覆盖目标屏幕，退出最大化时仅覆盖还原后的主窗口。完成 `Update` 和 `DwmFlush` 后才改变主窗口尺寸。覆盖窗口不激活、不出现在任务栏、不全局置顶，也不改变原生 Acrylic。
3. RPC 返回目标尺寸、缩放和过渡 ID；React 同步提交布局，等待 WebView 视口匹配目标尺寸。
4. 前端调用 `complete_window_transition`。宿主获取实际 WebView2 预览帧并验证尺寸，再从目标窗口中心向四周播放约 380ms 的圆形揭幕动画。减少动画时直接移除覆盖层。
5. 主窗口隐藏、最小化或退出时立即清理覆盖窗口；缺少完成通知时最多保留 4 秒。过期过渡 ID 不会关闭当前覆盖窗口。

验证入口为 `native-host/tests/Run-MainWindowVisibilitySmoke.ps1`。除最终尺寸外，测试还检查覆盖窗口与目标区域完全一致、中心先于边缘揭开，并在原生尺寸变化时采样目标边缘的桌面像素，确认覆盖层已经显示；检查暗色/亮色的最大化及还原、无焦点抢占、覆盖窗口清理、过期通知和无通知超时。

前端验证：`npm.cmd run typecheck`、`npm.cmd run build`、`node --test frontend/tests/*.test.mjs`。构建成功后仍需在实际运行的宿主上确认覆盖层、首帧和完成日志的顺序。
