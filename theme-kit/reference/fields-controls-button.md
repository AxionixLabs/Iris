# 通用控件 · controls/button.json

## controls/button.json

通用控件 → 按钮

| 参数路径 | 界面位置 | 默认值 | 值说明 / 样例类型 |
| --- | --- | --- | --- |
| dark.radius | 通用控件 → 按钮 → 暗色 → 圆角 | "6px" | CSS 圆角值；允许语义变量，不允许额外声明或脚本。 / radius |
| dark.borderWidth | 通用控件 → 按钮 → 暗色 → 边框宽度 | "1px" | CSS 边框宽度值；允许语义变量，不允许额外声明或脚本。 / border |
| dark.gap | 通用控件 → 按钮 → 暗色 → 图文间距 | "6px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| dark.paddingInline | 通用控件 → 按钮 → 暗色 → 横向内间距 | "12px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| dark.transitionDuration | 通用控件 → 按钮 → 暗色 → 过渡时长 | "120ms" | CSS 过渡时长值；允许语义变量，不允许额外声明或脚本。 / spacing |
| dark.transitionTiming | 通用控件 → 按钮 → 暗色 → 缓动曲线 | "ease" | CSS 过渡曲线值；允许语义变量，不允许额外声明或脚本。 / spacing |
| dark.base.background | 通用控件 → 按钮 → 暗色 → 基础外观 → 背景 | "var(--df-color-control)" | CSS 背景值，允许公共语义变量。 / color |
| dark.base.text | 通用控件 → 按钮 → 暗色 → 基础外观 → 文字 | "var(--df-text-feature-body)" | CSS 文字值，允许公共语义变量。 / color |
| dark.base.icon | 通用控件 → 按钮 → 暗色 → 基础外观 → 图标 | "var(--df-ui-accent-icon)" | CSS 图标值，允许公共语义变量。 / color |
| dark.base.border | 通用控件 → 按钮 → 暗色 → 基础外观 → 边框颜色 | "var(--df-color-border)" | CSS 边框颜色值，允许公共语义变量。 / border |
| dark.base.shadow | 通用控件 → 按钮 → 暗色 → 基础外观 → 阴影 | "none" | CSS 阴影值，允许公共语义变量。 / shadow |
| dark.base.opacity | 通用控件 → 按钮 → 暗色 → 基础外观 → 透明度 | "1" | 0–1 的透明度字符串。 / color |
| dark.states.default.background | 通用控件 → 按钮 → 暗色 → 状态 → 默认 → 背景 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 背景值，允许公共语义变量。 / color |
| dark.states.default.text | 通用控件 → 按钮 → 暗色 → 状态 → 默认 → 文字 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 文字值，允许公共语义变量。 / color |
| dark.states.default.icon | 通用控件 → 按钮 → 暗色 → 状态 → 默认 → 图标 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 图标值，允许公共语义变量。 / color |
| dark.states.default.border | 通用控件 → 按钮 → 暗色 → 状态 → 默认 → 边框颜色 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 边框颜色值，允许公共语义变量。 / border |
| dark.states.default.shadow | 通用控件 → 按钮 → 暗色 → 状态 → 默认 → 阴影 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 阴影值，允许公共语义变量。 / shadow |
| dark.states.default.opacity | 通用控件 → 按钮 → 暗色 → 状态 → 默认 → 透明度 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。0–1 的透明度字符串。 / color |
| dark.states.hover.background | 通用控件 → 按钮 → 暗色 → 状态 → 悬停 → 背景 | "var(--df-ui-accent-hover-bg)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 背景值，允许公共语义变量。 / color |
| dark.states.hover.text | 通用控件 → 按钮 → 暗色 → 状态 → 悬停 → 文字 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 文字值，允许公共语义变量。 / color |
| dark.states.hover.icon | 通用控件 → 按钮 → 暗色 → 状态 → 悬停 → 图标 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 图标值，允许公共语义变量。 / color |
| dark.states.hover.border | 通用控件 → 按钮 → 暗色 → 状态 → 悬停 → 边框颜色 | "var(--df-accent-border)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 边框颜色值，允许公共语义变量。 / border |
| dark.states.hover.shadow | 通用控件 → 按钮 → 暗色 → 状态 → 悬停 → 阴影 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 阴影值，允许公共语义变量。 / shadow |
| dark.states.hover.opacity | 通用控件 → 按钮 → 暗色 → 状态 → 悬停 → 透明度 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。0–1 的透明度字符串。 / color |
| dark.states.pressed.background | 通用控件 → 按钮 → 暗色 → 状态 → 按下 → 背景 | "var(--df-accent-bg)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 背景值，允许公共语义变量。 / color |
| dark.states.pressed.text | 通用控件 → 按钮 → 暗色 → 状态 → 按下 → 文字 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 文字值，允许公共语义变量。 / color |
| dark.states.pressed.icon | 通用控件 → 按钮 → 暗色 → 状态 → 按下 → 图标 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 图标值，允许公共语义变量。 / color |
| dark.states.pressed.border | 通用控件 → 按钮 → 暗色 → 状态 → 按下 → 边框颜色 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 边框颜色值，允许公共语义变量。 / border |
| dark.states.pressed.shadow | 通用控件 → 按钮 → 暗色 → 状态 → 按下 → 阴影 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 阴影值，允许公共语义变量。 / shadow |
| dark.states.pressed.opacity | 通用控件 → 按钮 → 暗色 → 状态 → 按下 → 透明度 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。0–1 的透明度字符串。 / color |
| dark.states.focus.background | 通用控件 → 按钮 → 暗色 → 状态 → 焦点 → 背景 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 背景值，允许公共语义变量。 / color |
| dark.states.focus.text | 通用控件 → 按钮 → 暗色 → 状态 → 焦点 → 文字 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 文字值，允许公共语义变量。 / color |
| dark.states.focus.icon | 通用控件 → 按钮 → 暗色 → 状态 → 焦点 → 图标 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 图标值，允许公共语义变量。 / color |
| dark.states.focus.border | 通用控件 → 按钮 → 暗色 → 状态 → 焦点 → 边框颜色 | "var(--df-focus)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 边框颜色值，允许公共语义变量。 / border |
| dark.states.focus.shadow | 通用控件 → 按钮 → 暗色 → 状态 → 焦点 → 阴影 | "inset 0 0 0 1px var(--df-focus)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 阴影值，允许公共语义变量。 / shadow |
| dark.states.focus.opacity | 通用控件 → 按钮 → 暗色 → 状态 → 焦点 → 透明度 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。0–1 的透明度字符串。 / color |
| dark.states.selected.background | 通用控件 → 按钮 → 暗色 → 状态 → 选中 → 背景 | "var(--df-accent-soft)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 背景值，允许公共语义变量。 / color |
| dark.states.selected.text | 通用控件 → 按钮 → 暗色 → 状态 → 选中 → 文字 | "var(--df-text-feature-body)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 文字值，允许公共语义变量。 / color |
| dark.states.selected.icon | 通用控件 → 按钮 → 暗色 → 状态 → 选中 → 图标 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 图标值，允许公共语义变量。 / color |
| dark.states.selected.border | 通用控件 → 按钮 → 暗色 → 状态 → 选中 → 边框颜色 | "var(--df-accent-border)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 边框颜色值，允许公共语义变量。 / border |
| dark.states.selected.shadow | 通用控件 → 按钮 → 暗色 → 状态 → 选中 → 阴影 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 阴影值，允许公共语义变量。 / shadow |
| dark.states.selected.opacity | 通用控件 → 按钮 → 暗色 → 状态 → 选中 → 透明度 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。0–1 的透明度字符串。 / color |
| dark.states.disabled.background | 通用控件 → 按钮 → 暗色 → 状态 → 禁用 → 背景 | "var(--df-disabled-background)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 背景值，允许公共语义变量。 / color |
| dark.states.disabled.text | 通用控件 → 按钮 → 暗色 → 状态 → 禁用 → 文字 | "var(--df-disabled-text)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 文字值，允许公共语义变量。 / color |
| dark.states.disabled.icon | 通用控件 → 按钮 → 暗色 → 状态 → 禁用 → 图标 | "var(--df-disabled-text)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 图标值，允许公共语义变量。 / color |
| dark.states.disabled.border | 通用控件 → 按钮 → 暗色 → 状态 → 禁用 → 边框颜色 | "var(--df-color-border-subtle)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 边框颜色值，允许公共语义变量。 / border |
| dark.states.disabled.shadow | 通用控件 → 按钮 → 暗色 → 状态 → 禁用 → 阴影 | "none" | 可选覆盖；省略时继承基础控件和通用状态。CSS 阴影值，允许公共语义变量。 / shadow |
| dark.states.disabled.opacity | 通用控件 → 按钮 → 暗色 → 状态 → 禁用 → 透明度 | "0.65" | 可选覆盖；省略时继承基础控件和通用状态。0–1 的透明度字符串。 / color |
| dark.states.loading.background | 通用控件 → 按钮 → 暗色 → 状态 → 加载 → 背景 | "var(--df-disabled-background)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 背景值，允许公共语义变量。 / color |
| dark.states.loading.text | 通用控件 → 按钮 → 暗色 → 状态 → 加载 → 文字 | "var(--df-disabled-text)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 文字值，允许公共语义变量。 / color |
| dark.states.loading.icon | 通用控件 → 按钮 → 暗色 → 状态 → 加载 → 图标 | "var(--df-disabled-text)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 图标值，允许公共语义变量。 / color |
| dark.states.loading.border | 通用控件 → 按钮 → 暗色 → 状态 → 加载 → 边框颜色 | "var(--df-color-border-subtle)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 边框颜色值，允许公共语义变量。 / border |
| dark.states.loading.shadow | 通用控件 → 按钮 → 暗色 → 状态 → 加载 → 阴影 | "none" | 可选覆盖；省略时继承基础控件和通用状态。CSS 阴影值，允许公共语义变量。 / shadow |
| dark.states.loading.opacity | 通用控件 → 按钮 → 暗色 → 状态 → 加载 → 透明度 | "0.65" | 可选覆盖；省略时继承基础控件和通用状态。0–1 的透明度字符串。 / color |
| light.radius | 通用控件 → 按钮 → 亮色 → 圆角 | "6px" | CSS 圆角值；允许语义变量，不允许额外声明或脚本。 / radius |
| light.borderWidth | 通用控件 → 按钮 → 亮色 → 边框宽度 | "1px" | CSS 边框宽度值；允许语义变量，不允许额外声明或脚本。 / border |
| light.gap | 通用控件 → 按钮 → 亮色 → 图文间距 | "6px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| light.paddingInline | 通用控件 → 按钮 → 亮色 → 横向内间距 | "12px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| light.transitionDuration | 通用控件 → 按钮 → 亮色 → 过渡时长 | "120ms" | CSS 过渡时长值；允许语义变量，不允许额外声明或脚本。 / spacing |
| light.transitionTiming | 通用控件 → 按钮 → 亮色 → 缓动曲线 | "ease" | CSS 过渡曲线值；允许语义变量，不允许额外声明或脚本。 / spacing |
| light.base.background | 通用控件 → 按钮 → 亮色 → 基础外观 → 背景 | "var(--df-color-control)" | CSS 背景值，允许公共语义变量。 / color |
| light.base.text | 通用控件 → 按钮 → 亮色 → 基础外观 → 文字 | "var(--df-text-feature-body)" | CSS 文字值，允许公共语义变量。 / color |
| light.base.icon | 通用控件 → 按钮 → 亮色 → 基础外观 → 图标 | "var(--df-ui-accent-icon)" | CSS 图标值，允许公共语义变量。 / color |
| light.base.border | 通用控件 → 按钮 → 亮色 → 基础外观 → 边框颜色 | "var(--df-color-border)" | CSS 边框颜色值，允许公共语义变量。 / border |
| light.base.shadow | 通用控件 → 按钮 → 亮色 → 基础外观 → 阴影 | "none" | CSS 阴影值，允许公共语义变量。 / shadow |
| light.base.opacity | 通用控件 → 按钮 → 亮色 → 基础外观 → 透明度 | "1" | 0–1 的透明度字符串。 / color |
| light.states.default.background | 通用控件 → 按钮 → 亮色 → 状态 → 默认 → 背景 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 背景值，允许公共语义变量。 / color |
| light.states.default.text | 通用控件 → 按钮 → 亮色 → 状态 → 默认 → 文字 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 文字值，允许公共语义变量。 / color |
| light.states.default.icon | 通用控件 → 按钮 → 亮色 → 状态 → 默认 → 图标 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 图标值，允许公共语义变量。 / color |
| light.states.default.border | 通用控件 → 按钮 → 亮色 → 状态 → 默认 → 边框颜色 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 边框颜色值，允许公共语义变量。 / border |
| light.states.default.shadow | 通用控件 → 按钮 → 亮色 → 状态 → 默认 → 阴影 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 阴影值，允许公共语义变量。 / shadow |
| light.states.default.opacity | 通用控件 → 按钮 → 亮色 → 状态 → 默认 → 透明度 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。0–1 的透明度字符串。 / color |
| light.states.hover.background | 通用控件 → 按钮 → 亮色 → 状态 → 悬停 → 背景 | "var(--df-ui-accent-hover-bg)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 背景值，允许公共语义变量。 / color |
| light.states.hover.text | 通用控件 → 按钮 → 亮色 → 状态 → 悬停 → 文字 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 文字值，允许公共语义变量。 / color |
| light.states.hover.icon | 通用控件 → 按钮 → 亮色 → 状态 → 悬停 → 图标 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 图标值，允许公共语义变量。 / color |
| light.states.hover.border | 通用控件 → 按钮 → 亮色 → 状态 → 悬停 → 边框颜色 | "var(--df-accent-border)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 边框颜色值，允许公共语义变量。 / border |
| light.states.hover.shadow | 通用控件 → 按钮 → 亮色 → 状态 → 悬停 → 阴影 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 阴影值，允许公共语义变量。 / shadow |
| light.states.hover.opacity | 通用控件 → 按钮 → 亮色 → 状态 → 悬停 → 透明度 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。0–1 的透明度字符串。 / color |
| light.states.pressed.background | 通用控件 → 按钮 → 亮色 → 状态 → 按下 → 背景 | "var(--df-accent-bg)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 背景值，允许公共语义变量。 / color |
| light.states.pressed.text | 通用控件 → 按钮 → 亮色 → 状态 → 按下 → 文字 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 文字值，允许公共语义变量。 / color |
| light.states.pressed.icon | 通用控件 → 按钮 → 亮色 → 状态 → 按下 → 图标 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 图标值，允许公共语义变量。 / color |
| light.states.pressed.border | 通用控件 → 按钮 → 亮色 → 状态 → 按下 → 边框颜色 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 边框颜色值，允许公共语义变量。 / border |
| light.states.pressed.shadow | 通用控件 → 按钮 → 亮色 → 状态 → 按下 → 阴影 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 阴影值，允许公共语义变量。 / shadow |
| light.states.pressed.opacity | 通用控件 → 按钮 → 亮色 → 状态 → 按下 → 透明度 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。0–1 的透明度字符串。 / color |
| light.states.focus.background | 通用控件 → 按钮 → 亮色 → 状态 → 焦点 → 背景 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 背景值，允许公共语义变量。 / color |
| light.states.focus.text | 通用控件 → 按钮 → 亮色 → 状态 → 焦点 → 文字 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 文字值，允许公共语义变量。 / color |
| light.states.focus.icon | 通用控件 → 按钮 → 亮色 → 状态 → 焦点 → 图标 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 图标值，允许公共语义变量。 / color |
| light.states.focus.border | 通用控件 → 按钮 → 亮色 → 状态 → 焦点 → 边框颜色 | "var(--df-focus)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 边框颜色值，允许公共语义变量。 / border |
| light.states.focus.shadow | 通用控件 → 按钮 → 亮色 → 状态 → 焦点 → 阴影 | "inset 0 0 0 1px var(--df-focus)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 阴影值，允许公共语义变量。 / shadow |
| light.states.focus.opacity | 通用控件 → 按钮 → 亮色 → 状态 → 焦点 → 透明度 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。0–1 的透明度字符串。 / color |
| light.states.selected.background | 通用控件 → 按钮 → 亮色 → 状态 → 选中 → 背景 | "var(--df-accent-soft)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 背景值，允许公共语义变量。 / color |
| light.states.selected.text | 通用控件 → 按钮 → 亮色 → 状态 → 选中 → 文字 | "var(--df-text-feature-body)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 文字值，允许公共语义变量。 / color |
| light.states.selected.icon | 通用控件 → 按钮 → 亮色 → 状态 → 选中 → 图标 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 图标值，允许公共语义变量。 / color |
| light.states.selected.border | 通用控件 → 按钮 → 亮色 → 状态 → 选中 → 边框颜色 | "var(--df-accent-border)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 边框颜色值，允许公共语义变量。 / border |
| light.states.selected.shadow | 通用控件 → 按钮 → 亮色 → 状态 → 选中 → 阴影 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。CSS 阴影值，允许公共语义变量。 / shadow |
| light.states.selected.opacity | 通用控件 → 按钮 → 亮色 → 状态 → 选中 → 透明度 | 省略（继承） | 可选覆盖；省略时继承基础控件和通用状态。0–1 的透明度字符串。 / color |
| light.states.disabled.background | 通用控件 → 按钮 → 亮色 → 状态 → 禁用 → 背景 | "var(--df-disabled-background)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 背景值，允许公共语义变量。 / color |
| light.states.disabled.text | 通用控件 → 按钮 → 亮色 → 状态 → 禁用 → 文字 | "var(--df-disabled-text)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 文字值，允许公共语义变量。 / color |
| light.states.disabled.icon | 通用控件 → 按钮 → 亮色 → 状态 → 禁用 → 图标 | "var(--df-disabled-text)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 图标值，允许公共语义变量。 / color |
| light.states.disabled.border | 通用控件 → 按钮 → 亮色 → 状态 → 禁用 → 边框颜色 | "var(--df-color-border-subtle)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 边框颜色值，允许公共语义变量。 / border |
| light.states.disabled.shadow | 通用控件 → 按钮 → 亮色 → 状态 → 禁用 → 阴影 | "none" | 可选覆盖；省略时继承基础控件和通用状态。CSS 阴影值，允许公共语义变量。 / shadow |
| light.states.disabled.opacity | 通用控件 → 按钮 → 亮色 → 状态 → 禁用 → 透明度 | "0.65" | 可选覆盖；省略时继承基础控件和通用状态。0–1 的透明度字符串。 / color |
| light.states.loading.background | 通用控件 → 按钮 → 亮色 → 状态 → 加载 → 背景 | "var(--df-disabled-background)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 背景值，允许公共语义变量。 / color |
| light.states.loading.text | 通用控件 → 按钮 → 亮色 → 状态 → 加载 → 文字 | "var(--df-disabled-text)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 文字值，允许公共语义变量。 / color |
| light.states.loading.icon | 通用控件 → 按钮 → 亮色 → 状态 → 加载 → 图标 | "var(--df-disabled-text)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 图标值，允许公共语义变量。 / color |
| light.states.loading.border | 通用控件 → 按钮 → 亮色 → 状态 → 加载 → 边框颜色 | "var(--df-color-border-subtle)" | 可选覆盖；省略时继承基础控件和通用状态。CSS 边框颜色值，允许公共语义变量。 / border |
| light.states.loading.shadow | 通用控件 → 按钮 → 亮色 → 状态 → 加载 → 阴影 | "none" | 可选覆盖；省略时继承基础控件和通用状态。CSS 阴影值，允许公共语义变量。 / shadow |
| light.states.loading.opacity | 通用控件 → 按钮 → 亮色 → 状态 → 加载 → 透明度 | "0.65" | 可选覆盖；省略时继承基础控件和通用状态。0–1 的透明度字符串。 / color |

