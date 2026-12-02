# 主窗口 · pages/shell/transitions.json

## pages/shell/transitions.json

主窗口 → 窗口过渡

| 参数路径 | 界面位置 | 默认值 | 值说明 / 样例类型 |
| --- | --- | --- | --- |
| reveal.base.maskImage | 主窗口 → 窗口过渡 → reveal → 默认 → 遮罩图像 | "radial-gradient(circle at var(--df-theme-reveal-x) var(--df-theme-reveal-y),\n    transparent 0, transparent calc(var(--df-theme-reveal-radius) - 28px),\n    rgb(0 0 0 / .58) var(--df-theme-reveal-radius), #000 calc(var(--df-theme-reveal-radius) + 28px), #000 150vmax)" | CSS 遮罩图像值；允许语义变量，不允许额外声明或脚本。 / color |
| reveal.base.animation | 主窗口 → 窗口过渡 → reveal → 默认 → 动画 | "deskflow-theme-reveal .7s cubic-bezier(.2, .75, .25, 1) both" | 动画声明；减少动态效果设置仍由应用统一处理。 / motion |

