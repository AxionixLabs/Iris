# 设置 · pages/settings/appearance.json

## pages/settings/appearance.json

设置 → 外观与布局

| 参数路径 | 界面位置 | 默认值 | 值说明 / 样例类型 |
| --- | --- | --- | --- |
| sceneThemeSettingSceneThemeOptions.base.gap | 设置 → 外观与布局 → 场景扩展·主题·设置·Scene·主题·Options → 默认 → 内容间距 | "8px" | CSS 长度或间距（主题卡片网格实际间距取 max(12px, 该变量)），支持 px、rem、calc() 与现有变量。 / spacing |
| sceneThemeOption.base.padding | 设置 → 外观与布局 → 场景扩展·主题·选项 → 默认 → 内间距 | "6px var(--df-button-padding-inline)" | v5 契约兼容保留字段（主题选项已改为 16:10 封面卡片，默认由 theme-packages.css 归零内边距并由 controls/card.json 控制状态）；仍需填写合法 CSS 间距值。 / spacing |
| sceneThemeSwatch.base.borderRadius | 设置 → 外观与布局 → 场景扩展·主题·色块 → 默认 → 圆角 | "4px" | v5 契约兼容保留字段（16:10 封面图实际由卡片外框裁切，封面来源为 assets/preview-dark.* / preview-light.*）；仍需填写合法 CSS 圆角值。 / radius |
| sceneThemeSwatch.base.border | 设置 → 外观与布局 → 场景扩展·主题·色块 → 默认 → 边框 | "1px solid var(--df-ui-border)" | v5 契约兼容保留字段（卡片边框改由 controls/card.json 与选中态 --df-accent 控制）；仍需填写合法 CSS 边框值。 / border |
| sceneThemeSetting.base.narrowWindow.gap | 设置 → 外观与布局 → 场景扩展·主题·设置 → 默认 → 窄窗口 → 内容间距 | "10px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| hotkeyCard.light.background | 设置 → 外观与布局 → hotkey·Card → 亮色 → 背景 | "#e9edf4" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| hotkeyCard.light.borderColor | 设置 → 外观与布局 → hotkey·Card → 亮色 → 边框颜色 | "#d3dbe8" | CSS 边框颜色值；允许语义变量，不允许额外声明或脚本。 / border |
| hotkeyCard.light.text | 设置 → 外观与布局 → hotkey·Card → 亮色 → 文字 | "#6e7c92" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| hotkeyCardKbd.light.text | 设置 → 外观与布局 → hotkey·Card·按键 → 亮色 → 文字 | "#4966a1" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| hotkeyCardKbd.light.background | 设置 → 外观与布局 → hotkey·Card·按键 → 亮色 → 背景 | "#dce5f5" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| hotkeyCardKbd.light.borderColor | 设置 → 外观与布局 → hotkey·Card·按键 → 亮色 → 边框颜色 | "#c7d4e9" | CSS 边框颜色值；允许语义变量，不允许额外声明或脚本。 / border |
| category.light.borderColor | 设置 → 外观与布局 → 类别 → 亮色 → 边框颜色 | "#e3e7ee" | CSS 边框颜色值；允许语义变量，不允许额外声明或脚本。 / border |
| categorySvg.light.background | 设置 → 外观与布局 → 类别·图标 → 亮色 → 背景 | "#e5ebf7" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| categorySvg.light.text | 设置 → 外观与布局 → 类别·图标 → 亮色 → 文字 | "#5b79c1" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| settingRow.light.borderColor | 设置 → 外观与布局 → 设置·行 → 亮色 → 边框颜色 | "#e3e7ee" | CSS 边框颜色值；允许语义变量，不允许额外声明或脚本。 / border |
| settingRowInputTypeCheckbox.light.accentColor | 设置 → 外观与布局 → 设置·行·输入框·Type·Checkbox → 亮色 → 原生控件颜色 | "#5f7fc6" | CSS 原生控件颜色值；允许语义变量，不允许额外声明或脚本。 / color |
| themeOption.base.gap | 设置 → 外观与布局 → 主题·选项 → 默认 → 内容间距 | "6px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| themeOption.base.paddingBlock | 设置 → 外观与布局 → 主题·选项 → 默认 → 纵向内间距 | "3px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| fontSettingControl.base.gap | 设置 → 外观与布局 → 字体·设置·控件 → 默认 → 内容间距 | "12px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| fontSettingControlInputTypeNumber.base.padding | 设置 → 外观与布局 → 字体·设置·控件·输入框·Type·Number → 默认 → 内间距 | "5px 8px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| fontSettingControlInputTypeNumber.base.border | 设置 → 外观与布局 → 字体·设置·控件·输入框·Type·Number → 默认 → 边框 | "1px solid var(--df-ui-border)" | CSS 边框值；允许语义变量，不允许额外声明或脚本。 / border |
| fontSettingControlInputTypeNumber.base.borderRadius | 设置 → 外观与布局 → 字体·设置·控件·输入框·Type·Number → 默认 → 圆角 | "7px" | CSS 圆角值；允许语义变量，不允许额外声明或脚本。 / radius |
| fontSettingControlLabel.base.gap | 设置 → 外观与布局 → 字体·设置·控件·标签 → 默认 → 内容间距 | "5px" | CSS 长度或间距，支持 px、rem、calc() 与现有变量。 / spacing |
| fontSettingControlLabel.base.text | 设置 → 外观与布局 → 字体·设置·控件·标签 → 默认 → 文字 | "#8793aa" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| fontSettingControlLabelInputTypeCheckbox.base.accentColor | 设置 → 外观与布局 → 字体·设置·控件·标签·输入框·Type·Checkbox → 默认 → 原生控件颜色 | "#7e8aff" | CSS 原生控件颜色值；允许语义变量，不允许额外声明或脚本。 / color |
| navLabel.light.text | 设置 → 外观与布局 → 导航·标签 → 亮色 → 文字 | "#2f4058" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| categoryTabs.light.background | 设置 → 外观与布局 → 类别·Tabs → 亮色 → 背景 | "#edf1f6" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| hotkeyCaptureInputPlaceholder.light.text | 设置 → 外观与布局 → hotkey·Capture·输入框·Placeholder → 亮色 → 文字 | "#8b98aa" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| hotkeyCaptureActionsButton.light.borderColor | 设置 → 外观与布局 → hotkey·Capture·Actions·按钮 → 亮色 → 边框颜色 | "#c7d3e4" | CSS 边框颜色值；允许语义变量，不允许额外声明或脚本。 / border |
| hotkeyCaptureActionsButton.light.text | 设置 → 外观与布局 → hotkey·Capture·Actions·按钮 → 亮色 → 文字 | "#6f809b" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| hotkeyCaptureActionsButtonHover.light.borderColor | 设置 → 外观与布局 → hotkey·Capture·Actions·按钮·悬停 → 亮色 → 边框颜色 | "#8da7d7" | CSS 边框颜色值；允许语义变量，不允许额外声明或脚本。 / border |
| hotkeyCaptureActionsButtonHover.light.background | 设置 → 外观与布局 → hotkey·Capture·Actions·按钮·悬停 → 亮色 → 背景 | "#e4ebf7" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |
| hotkeyCaptureActionsButtonHover.light.text | 设置 → 外观与布局 → hotkey·Capture·Actions·按钮·悬停 → 亮色 → 文字 | "#3e5e96" | CSS 文字值；允许语义变量，不允许额外声明或脚本。 / color |
| windowCategorySvg.light.background | 设置 → 外观与布局 → 窗口·类别·图标 → 亮色 → 背景 | "color-mix(in srgb,var(--df-accent) 12%,#edf1f7)" | CSS 背景值；允许语义变量，不允许额外声明或脚本。 / color |

