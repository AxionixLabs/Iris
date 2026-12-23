# Iris 主题开发指南

这是给模型和主题作者读取的精简入口。当前主题协议为 **v5**。主题只负责视觉表现：颜色、材质、间距、圆角、阴影、文字颜色、控件状态、图标和主题包自己的绘制效果。主题不能新增业务功能、改变页面结构、改变滚动归属、修改设备/提单逻辑或绕过应用的无障碍约束。

## 开发流程

在仓库根目录执行：

```powershell
npm.cmd --prefix frontend run theme:new -- my-theme --name "我的主题"
npm.cmd --prefix frontend run validate:themes
npm.cmd --prefix frontend run typecheck
npm.cmd --prefix frontend run build
npm.cmd --prefix frontend run theme:preview
```

工作台地址为 `http://127.0.0.1:5188/theme-kit.html`。选择主题、亮暗模式和页面后，修改字段并点击“应用并验证”；文件编辑完成后点击“保存文件并验证”。工作台使用真实 React 页面和模拟 API，不连接设备、不提交 BUG。亮色、暗色、窄窗口、悬停、焦点、禁用和相关独立窗口都要检查。

常用交付命令：

```powershell
npm.cmd --prefix frontend run theme:bundle -- pack my-theme --source D:\MyThemes\my-theme --out theme-bundles\my-theme.iristheme
npm.cmd --prefix frontend run theme:bundle -- verify theme-bundles\my-theme.iristheme
npm.cmd --prefix frontend run theme:bundle -- extract theme-bundles\my-theme.iristheme ..\.tmp\my-theme-unpacked
```

完整的单 Markdown 模板交付文件是 `theme-kit/standalone-guide.md`。它包含所有模板和参数索引，适合离线交付和 `--from-guide` 提取；`guide.md` 只用于开发说明，不包含模板块。

## 文件职责

| 文件 | 修改内容 |
| --- | --- |
| `theme.json` | 名称、标识、描述、版本、logo 路径；`schemaVersion` 固定为 5 |
| `colors.json` | 亮暗基础表面、中性文字、成功/警告/错误和滚动条颜色 |
| `regions.json` | 主窗口、标题栏、侧栏、卡片、弹窗、截图和原生区域背景材质 |
| `interaction.json` | 强调色、前景色、默认/悬停/按下/焦点/禁用状态 |
| `typography.json` | 应用标题、功能标题、功能正文、描述文本的颜色 |
| `fonts.json` | 整个 Web 界面使用的系统字体或一个包内字体 |
| `icons.json` | 功能角色对应的图标名称 |
| `window.json` | Windows Acrylic/opaque 材质、着色和 DWM 亮暗标记 |
| `controls/` | 按钮、确认、取消、删除、输入框、下拉框、列表和卡片状态 |
| `pages/` | shell、phone、desktop、editor、records、capture、clipboard、packages、settings 的功能区样式 |
| `scene.json` | 是否启用主题私有场景色板 |
| `index.ts` | 包入口；导入本包配置、样式、资源和可选场景 |
| `assets/` | logo、字体、场景图片及可选封面预览图 `preview-dark.*` / `preview-light.*` |

建议先改 `colors.json`、`regions.json`、`interaction.json` 和 `controls/`，再处理 `pages/` 的局部细节。`base` 是普通条件，`light` 是亮色条件，`native` 是 Windows 原生窗口条件；这些条件可以组合。

需要查找具体中文位置或精确参数时，只读取对应参考文件，例如：

```text
theme-kit/reference/index.md
theme-kit/reference/fields-pages-shell-surfaces.md
theme-kit/reference/fields-pages-editor-form.md
theme-kit/reference/fields-pages-records-history.md
```

参数路径使用“文件 + JSON 路径”，例如 `pages/records/history.json` 的 `waitingMessage.base.margin`。不要根据内部 React 组件名或旧 CSS 选择器自行猜测参数。

## 必须遵守的规则

- JSON 不允许注释、尾逗号、重复键、未知字段或缺失必填字段。
- 颜色、渐变、长度、边框和阴影必须使用契约允许的 CSS 值；不能注入额外 CSS、`@import` 或 `!important`。
- 控件状态使用继承机制。省略属性表示继承，不要填写“省略（继承）”这个文字。
- 按钮及确认/取消/删除用途允许 `default`、`hover`、`pressed`、`focus`、`selected`、`disabled`、`loading`。
- 输入框允许 `default`、`hover`、`focus`、`disabled`、`readOnly`、`error`。
- 下拉框允许 `default`、`hover`、`focus`、`expanded`、`disabled`、`error`。
- 列表项、卡片和下拉选项允许 `default`、`hover`、`selected`、`focus`、`disabled`。
- 界面文字只有四类：应用标题、功能标题、功能正文、描述文本。组件不能新增第五类文字，也不能局部创建独立字号、字重、字体、行高或字间距。
- 字号和字重由应用的四类文字设置控制；`typography.json` 只负责四类文字颜色。
- 主题色用于图标、背景、边框和交互反馈。标题、正文和描述文字使用主题语义文字变量或状态色，不直接把主题色当文字颜色。
- 自定义字体统一作用于整个 Web 界面；Windows 原生标题栏和代码等宽内容继续使用系统字体。
- 主题不能修改业务文案、页面结构、设备功能、提单流程和滚动容器。

## 常见修改方式

修改全局外观时，优先编辑 `colors.json` 和 `regions.json`：

```json
{
  "dark": {
    "page": "#10131e",
    "surface": "#171c2a",
    "text": "#c7cee4"
  },
  "light": {
    "page": "#f3f5f8",
    "surface": "#ffffff",
    "text": "#344760"
  }
}
```

修改控件状态时，在对应 `controls/*.json` 的 `dark` 或 `light` 下覆盖允许属性：

```json
{
  "dark": {
    "states": {
      "hover": {
        "background": "var(--df-accent-soft)",
        "border": "1px solid var(--df-accent-border)"
      }
    }
  }
}
```

修改页面细节时，只改对应 `pages/<页面>/<功能区>.json` 的路径。需要同时处理暗色、亮色或原生窗口时，分别补充对应条件，不要只修改 `base` 后推断其他条件已经生效。

自定义字体放入 `assets/`，在 `fonts.json` 中填写 `family`、`source`、`weight` 和 `style`。主题场景可以使用 `scene.json` 的私有色板，并在允许的包内代码文件中实现；纯 JSON 不会自动创建新的布局或绘制算法。

带动画的自定义场景若需在失焦时降帧、休眠或切回时播放迎候动作，应优先消费 `ThemeSceneProps` 的可选属性 `appFocused?: boolean`（未传入时再回退至 `window.focus`/`blur` 与 `document.hasFocus()`），避免焦点切换到其他 Iris 独立弹窗时误触发降帧。`window.blur` 仅应用于清理当前窗口的指针悬停等局部交互状态。

### 主题封面预览与设置页「外观与布局」

- 设置页首分类已改为 **外观与布局**（原「外观与字体」），四类字号设置的「字体」分组与「界面缩放」选项仅在系统设置开启调试模式后才显示。
- 「界面风格」列表已改为 `data-control="card"` 卡片网格：上方为 `16:10` 满幅圆角封面图（`.scene-theme-swatch`），底部标题条仅显示主题名称（底色使用 `var(--df-color-surface)`，文字保持 `var(--df-text-feature-body)`，选中项边框与勾选图标分别消费 `var(--df-accent)` 与 `var(--df-ui-accent-icon)`）。
- 在包内 `assets/` 放入 `preview-dark.(webp|png|jpg|jpeg|avif|svg)` 与 `preview-light.*`（或共用 `preview.*`）即可自动按亮暗模式作为封面预览，无需改动 `theme.json`；未提供时自动回退为居中图标（`mark.svg` 或 `logo`）叠加强调色径向光晕。
- 卡片圆角、边框、悬停与焦点态由 `controls/card.json` 控制；`pages/settings/appearance.json` 中的 `sceneThemeOption.base.padding` 与 `sceneThemeSwatch.*` 为 v5 契约兼容保留字段，仍须提供合法值。

## 校验和边界

每次修改后至少运行：

```powershell
npm.cmd --prefix frontend run validate:themes
npm.cmd --prefix frontend run typecheck
npm.cmd --prefix frontend run build
git diff --check
```

校验失败时根据报错的作者文件和参数路径修复，不要用通用色块或额外 CSS 掩盖问题。属性样例只能帮助定位参数，最终效果必须在工作台真实页面和 Windows 宿主中确认。主题包内代码可能包含 JavaScript，完整性校验不代表作者身份，也不提供沙箱隔离；只导入可信主题包。

## 参考与完整模板

- [按页面参数参考](reference/index.md)：只读取当前页面需要的字段。
- [完整单文件指南](standalone-guide.md)：包含所有参数索引和 `starter/` 模板块，供离线交付与 `theme:new --from-guide` 使用。
- [starter 起步目录](starter/)：仓库内主题源码的唯一模板来源。
