# 全局基础 · window.json

## window.json

全局基础 → 原生窗口材质

| 参数路径 | 界面位置 | 默认值 | 值说明 / 样例类型 |
| --- | --- | --- | --- |
| material | 全局基础 → 原生窗口材质 → 材质 | "acrylic" | 原生材质：acrylic 为 Windows 毛玻璃，opaque 为不透明；浏览器只显示普通表面。 / color |
| background.dark | 全局基础 → 原生窗口材质 → 背景 → 暗色 | "#2c2e34" | CSS 暗色值；允许语义变量，不允许额外声明或脚本。 / color |
| background.light | 全局基础 → 原生窗口材质 → 背景 → 亮色 | "#2c2e34" | CSS 亮色值；允许语义变量，不允许额外声明或脚本。 / color |
| acrylicTint.dark | 全局基础 → 原生窗口材质 → 毛玻璃着色 → 暗色 | "#42464a66" | CSS 暗色值；允许语义变量，不允许额外声明或脚本。 / color |
| acrylicTint.light | 全局基础 → 原生窗口材质 → 毛玻璃着色 → 亮色 | "#eff3f8bb" | CSS 亮色值；允许语义变量，不允许额外声明或脚本。 / color |
| darkMode.dark | 全局基础 → 原生窗口材质 → 窗口深色标记 → 暗色 | true | 布尔值 true / false，决定 Windows DWM 亮暗标记；使用文件 JSON 编辑器修改并在宿主验证。 / color |
| darkMode.light | 全局基础 → 原生窗口材质 → 窗口深色标记 → 亮色 | false | 布尔值 true / false，决定 Windows DWM 亮暗标记；使用文件 JSON 编辑器修改并在宿主验证。 / color |

