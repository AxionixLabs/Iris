# 暹罗猫主题（`siamese-cat`）架构与交接文档

本文档面向后续接手开发的工程师 / Codex，汇总 `frontend/src/themes/siamese-cat/` 的架构边界、文件职责、已实现特性、状态机约定、持久化键、已知踩坑与待办事项。修改前请先同步阅读仓库根目录 [AGENTS.md](../AGENTS.md)。

---

## 1. 硬性约束与开发边界

1. **主题包自包含原则**
   - 所有改动严格收敛在 `frontend/src/themes/siamese-cat/` 内；**不要**为本主题修改 `App.tsx`、公共 CSS、设置页、公共图标表或原生宿主里的主题分支。
   - 当前工作区中存在未提交的 `frontend/src/themes/ink/renderer.ts` 与 `frontend/src/themes/ink/scene.tsx`，属于用户其他任务改动，**禁止回滚或修改**。
2. **文件契约校验（`validate:themes`）**
   - 允许的文件列表受 `frontend/src/themes/theme-package.contract.json` 严格校验，**不要在主题包根目录随意新建未声明的 `.ts`/`.json` 文件或子目录**。
   - 代码模块固定收敛在：`index.ts`、`palette.ts`、`decoration-atlas.ts`、`decorations.ts`、`renderer.ts`、`scene.tsx`、`styles.css`。
   - `pages/**/*.json` 单文件不超过 400 行，且只能引用契约白名单内的 CSS 变量（例如写 `var(--df-color-muted)` 会被 `validate:themes` 拒绝，须落到具体色值）。
   - `pages/**/*.json` 中 **`base` / `native` 默认对应暗色模式**，亮色通过 `light` / `lightNative` / `themeLight*` 键覆盖。
3. **Canvas 2D 绘制铁律**
   - `ctx.save()` / `ctx.restore()` **不会**恢复当前路径（`beginPath()`）。凡在 `ctx.clip()` 内部画阴影椭圆后，**必须重新 trace 外轮廓路径再调用 `ctx.stroke()`**，否则会误把内部阴影椭圆描出来。
4. **UI 防遮挡与不误触**
   - 控件角挂件画在前景画布 `fgCanvas`（`z-index: 6`），在 `scene.tsx` 的捕获阶段（`onCaptureRescue`）拦截 `pointerdown` 并通过 `armDragClickSuppress()` 抑制随后的 `click`，避免误触底层按钮。
   - 猫咪落点须避让 `layout.occluders`（主区按钮/卡片/输入框）与 `layout.mediaRects`（`[data-scene-region="media"]`、`[data-scene-region="overlay"]`）。

---

## 2. 目录与核心文件索引

主题根路径：`frontend/src/themes/siamese-cat/`

| 文件 / 目录 | 规模 | 职责说明 |
| --- | --- | --- |
| `theme.json` / `index.ts` | 12 / 35 行 | 主题元数据与按需加载入口（导入 `./theme.json?theme-config` 与 `?theme-styles.css`，动态加载 `scene.tsx`） |
| `colors.json` / `interaction.json` / `regions.json` / `window.json` | 配置 JSON | 亮暗双模式语义色、强调色、区域材质与原生窗口底色。暗色主色系为深蓝夜色（`#111626` / `#192036` / `#8d9ab8`）；亮色强调色为 `#5f6dae`（hover/focus `#525e96`，均已过 WCAG AA） |
| `controls/*.json`（13 个）& `pages/**/*.json`（44 个） | 配置 JSON | 控件与各页面样式。已做暗色去暖灰审计（181 处冷调替换，剩余暖灰中性项为 0） |
| `assets/` | SVG 与字体资源 | 手绘气泡边框、老鼠光标、logo 与猫咪点缀图形，字体为覆盖常用中文的 Coast 子集 |
| `styles.css` | 395 行 | 主题作用域样式、双层画布定位（背景 `z-index: 0` + 前景 `z-index: 6`）、自定义手势（`pointer`/`grab`/`grabbing`/`mouse-toy`）与被叼控件的位移动画 |
| `palette.ts` | 280 行 | `siamesePalettes`（亮/暗 Canvas 绘制色板）与 `getCatCoatPalette(tone, breed)`（`siamese` 暹罗 & `ginger` 焦糖橘白） |
| `decoration-atlas.ts` | 2272 行 | 参数化双猫绘制图集：7 种姿态（坐/趴/翻肚/拎起/伸懒腰/散步/奔跑）+ 3 层微动视觉通道 + **3 个装扮部位与 6 款装扮** |
| `decorations.ts` | 1895 行 | 2D 平面窗光投影背景（白天日光/夜晚月光与树影）、随机道具（纸箱/蝴蝶/萤火虫/毛线球/落叶/激光/小鱼干）、太空箱猫笼前后层、侧边栏树枝挂铃铛 `drawSummonBell`、控件右上角 11 种挂件 `drawControlItem` |
| `renderer.ts` | 6603 行 | 场景引擎核心：双猫 `CatAgent` 状态机、三层独立时钟、护食升级、太空箱关押与越狱、单/双猫召唤退场、控件角挂件生成与拖拽投喂/换装、切页双重门控、时间切片步进 |
| `scene.tsx` | 1048 行 | React 场景宿主：DOM 布局/遮挡/控件角锚点测量、捕获阶段防误触、3s 悬停叼控件、按压/长按/拖拽事件、切页 160ms 延迟、输入/滚动/拖选静默、按 `appFocused` 进程级失焦降帧时间切片、`prefers-reduced-motion` 呼吸循环、`localStorage` 持久化 |

---

## 3. 已实现的核心系统

### 3.1 配色与视觉对比度（已审计通过 WCAG AA）
- **暗色模式**：深蓝夜色（`#111626` / `#192036` / `#202842` / `#2f3957` / `#556388`），次级文字统一锁 `#8d9ab8`（在 `#192036` 上 **5.72:1**、在 `#111626` 上 **6.38:1**）。
- **亮色模式**：米白纸底 `#fdfbf9`，强调色 `#5f6dae`、hover/focus `#525e96`（白字在 `#5f6dae` 上 **4.90:1**、`#5f6dae` 在 `#fdfbf9` 上 **4.75:1**、白字在 `#525e96` 上 **6.18:1**）。

### 3.2 单 / 双猫自由切换（默认 1 只）
- 两只猫：`cats[0]`（大暹罗 `siamese`，`scaleMul: 1.0`）与 `cats[1]`（焦糖橘白小团子 `ginger`，`scaleMul: 0.84`）。
- **入口**：侧边栏导航区与底部太空箱之间的留白处，从左侧边缘伸出一根手绘木枝挂着经典喇叭口铃铛（`drawSummonBell` / `bellPosition()`）。
- **行为**：
  - 首次无本地记录默认 **1 只猫**；点击摇铃召唤小橘猫从右侧探头跑入（`entry-peek` → `entry-run` → `sit-meow`）；
  - 再次摇铃触发 `exit-run`（先安全释放太空箱/纸箱/拖拽/叼控件/双猫互动，咪一声告别后跑出右侧进入 `companion-off` 休眠隐藏）。
- **持久化键**：`localStorage['iris.siameseCat.companionEnabled']`（`'1' | '0'`）。

### 3.3 三层灵动模型与克制节律
- **注意力层（80–120ms）**：`earFocusX`（耳尖独立偏转）、`eyeGazeX/Y`（眼珠独立追踪）、`pupilScale`（停留 300ms 瞳孔放大 8%）。光标快速划过（`pointerSpeed > 260`）时**只动眼珠与耳尖，头不转**。
- **身体层（200–400ms）**：停留 300ms 转头 → 停留 1.5s 起身坐好 → 光标离开 4s 触发 **400ms 胸腔下沉 6% 的叹气（`chestSighDrop`）** 再趴回；尾巴 180ms 相位滞后衰减；呼吸为 `3200ms ± 400ms` 正弦节律，睡着偶发轻翻身。
- **情绪 / 日程层**：连续互动 5–6 次进入 `tired-walk` 回安全落点睡觉（期间忽略普通划过/轻点，仅微动耳尖）；睡着闲置 3 分钟自动醒来自娱（追尾巴/舔爪/伸懒腰）。常规动作时长自带 `±15%` 随机抖动，动作间留 `200–800ms` 随机间隔。
- **触感与物理**：
  - `pointerdown` 按中猫瞬间下压 `3px` + 耳朵后让（`pressCat`）；
  - 长按抚摸（`hold-pet`）闭眼 + 喉咙处浮现极淡纯视觉呼噜同心圆（`purrRipplePhase`）；
  - 松手后 **400ms** 触发 **260ms `ease-in-out` 主动回蹭（`return-rub`）**；
  - 拖拽落地按 **120ms 压扁至 0.92 → 180ms 过冲回弹至 1.04 → 稳定**，落于窗口左右边缘时前爪会扒一下边缘（`edgeClingTimer`）。
- **克制与性能**：
  - 用户打字（`keydown`/`input`）、滚动（`scroll`）、拖选文本（`selectionchange`）期间通过 `setUserBusy()` 静默不乱动；
  - 优先按 `ThemeSceneProps.appFocused`（进程级激活状态，未传入时回退 `windowFocused`）控制帧率：Iris 应用聚焦（含切换到其他 Iris 独立弹窗）保持 28ms/帧（~36 FPS），仅切换到非 Iris 应用导致整个进程失焦时降帧至 120ms/帧（~8 FPS），并通过 `MAX_SLICE = 0.05s`、`MAX_CATCH_UP = 0.25s` 切片调 `renderer.step(sliceDt, isLast, effectiveFocused)`，**省电且绝不变慢动作**；`window.blur` 仅保留用于清理悬停指针；
  - 拖动窗口检测 `screenX/screenY >= 1px` 跳过重绘，停拖 160ms 后恢复；
  - `prefers-reduced-motion` 下通过 `stepBreathOnly(dt)` 仅保留 3.2s 轻呼吸；
  - 切页延迟 160ms 后调用 `onPageSwitch()`：**仅当前位置被 `occluders`/`mediaRects` 压住**且**中下部存在干净候选点**时才通过弹簧 `damp(..., 12, dt)` 或小跑换位，绝不无故弹开或挤进右上角窗光斑。

### 3.4 互动玩法清单
- **侧边栏猫粮碗 & 护食升级**：点击倒粮，双猫前来干饭；喂食期间把猫拖离超过 3 次改为冲刺跑回，超过 6 次主动蛇皮绕鼠标闪避并加快护食干饭。
- **太空箱猫笼**：位于侧边栏左下，最多关 1 只猫（委屈脸 `sad`），自由猫会去旁守笼（`carrier-guard`）；点击太空箱放出；长时间关押会在第 2–4 次尝试时自动越狱（`caged-escape`）；拖入零食/猫薄荷/装扮可“探监投喂/换装”安抚。
- **3s 悬停叼控件**：鼠标停在主区可叼控件 3s 被猫叼走，点击被叼按钮或**点击叼走控件的那只猫（`isThiefCatAt(x, y)`）**才会弹性归位，点击另一只猫不会误还。
- **回固定点位可打断**：`canRespondToUserItem()` 包含 `isCatAwakeIdle`、`carrier-guard`、`walk-home`、`page-relocate`，确保回位或守笼期间随时响应玩家主动拖出的道具与点击的地面小鱼干。
- **控件右上角挂件（最多 4 个，保证零食 + 装扮同场）**：
  - 5 种互动小物：`fish`（双猫抢食）、`treat`（悬空双猫并排舔食、袋子挤扁）、`wand`（手持摆锤逗猫棒扑抓）、`catnip`（4.8s 高亮翻肚打滚）、`bellball`（按脱手速度甩成真毛线球接入双猫传球）。
  - 6 种可穿戴装扮（见 3.5）。

### 3.5 装扮系统（骨骼挂点 + 分层插槽）
- **数据模型**（[decoration-atlas.ts](file:///D:/DeskFlowMVP/frontend/src/themes/siamese-cat/decoration-atlas.ts)）：
  - 3 个互斥部位：`head`（`hat-beret` 贝雷帽 / `hat-crown` 小皇冠）、`face`（`face-glasses` 圆框眼镜）、`neck`（`neck-bow` 铃铛领结 / `neck-scarf` 小围巾 / `neck-moon-bell` 月光铃铛）。
  - `drawNeckSlot` 绘制身体上的颈部装扮，`drawFaceSlot` / `drawHeadSlot` 绘制头部装扮。月光铃铛的佩戴、挂件和拖拽形态共用 `drawMoonBell`。
- **装备规则（`equipCatAccessory`）**：
  - 每只猫初始不穿装扮，**最多同时装备 2 件**（穿第 3 个不同部位时自动卸下最早装备的部位）；
  - **同部位不可叠加**（拖入同部位新款直接替换）；
  - 拖入与身上**完全相同**的装扮即摘下；
  - 持久化键：`localStorage['iris.siameseCat.outfits']`（按猫 ID `0`/`1` 独立存储，读取时经 `sanitizeOutfit` 校验）。旧记录中的魔法披风和背部顺序项会在读取时过滤。

---

## 4. 新增装扮的标准步骤（供 Codex 快速扩展）

新增一件装扮（例如 `head` 槽的 `hat-straw`）只需改 4 处：
1. `decoration-atlas.ts`：
   - 扩充 `CatAccessoryId`、`ALL_ACCESSORY_IDS`、`CatOutfit` 对应槽位联合类型及 `getAccessorySlot()`；
   - 在对应的 `drawHeadSlot` / `drawFaceSlot` / `drawNeckSlot` 中补绘制分支（局部坐标系原点 `(0,0)`，单位 `u`，clip 后记得重 trace 路径再 stroke）。
2. `decorations.ts`：
   - 扩充 `PerchedItemKind` 并在 `drawControlItem()` 中补停靠/拖拽态手绘外观。
3. `renderer.ts`：
   - 如需专属换装反应，在反应分支处理新 ID。挂件池与 `isAccessoryKind()` 复用 `ALL_ACCESSORY_IDS`。
4. `scene.tsx`：
   - 在 `sanitizeOutfit()` 的白名单判断中加入新 ID。

---

## 5. 已知遗留与待办事项

1. **桌面原生宿主实机冒烟验证**
   - 最新 `frontend/dist` 已同步到 `native-host/bin/frontend/dist`，暹罗猫主题包两边 SHA-256 一致。
   - 正式 `native-host/build.ps1 -SkipFrontend -Version 0.2.2` 当前因运行中的 `native-host/bin/Iris.Native.exe` 锁定输出文件而未覆盖宿主 EXE；不关闭用户实例的前提下，已完成隔离目录的宿主源码编译验证。
   - 待关闭现有宿主实例后，再执行正式宿主构建，并在 WebView2 真实窗口中重点复核：
     - 切换到 Iris 独立弹窗保持 ~36 FPS 不掉帧、不误触发迎候；切换到非 Iris 应用失焦 30s 后切回，确认时间切片无慢动作、无瞬跳；
     - 设置页 / 桌面工具页 / 手机工具页来回切页（含窄窗口与全屏媒体页），确认猫不乱弹、不压按钮；
     - 暗色/亮色对比度、树枝挂铃铛、控件角挂件抓取（含 6 款装扮拖拽穿戴/替换/卸下）与独立弹窗主题继承。
2. **可选 Phase 2：系统状态翻译成情绪（尚未实施）**
   - 用户此前只确认了 Phase 1，未实施「手机监听/录屏看一眼、提单成功伸懒腰、提单失败压耳 1 次」。
   - 若后续要实施，需在 `frontend/src/themes/types.ts` 给 `ThemeSceneProps` 增加**主题无关的通用可选信号字段**（如 `appSignal`），由 `App.tsx` 统一透传，严禁在 `App.tsx` 写 `siamese-cat` 专属分支。
3. **装扮体验打磨（可按用户反馈迭代）**
   - 实机核对 6 款装扮在 7 种姿态（尤其是 `belly-roll`、`stretch`、`stroll`/`run` 及 `caged` 太空箱内）的坐标与角度微调；
   - 若用户觉得“拖同款卸下”不够直观，可考虑补充轻量化卸装交互（如双击已穿戴装扮的猫或侧边栏小衣架气泡）。
4. **工程维护提示**
   - `renderer.ts` 体量较大（~6600 行），改动状态机时优先复用 `isCatAwakeIdle` / `canRespondToUserItem` / `isSpotBlocked` / `enterState`，并同步检查 `renderStatic()` 与 `destroy()` 的状态重置。

---

## 6. 每次改动后的必跑验证命令

```powershell
# 1. 主题契约校验 + 类型检查 + 生产构建 + 主题包验证
npm.cmd --prefix frontend run validate:themes
npm.cmd --prefix frontend run typecheck
npm.cmd --prefix frontend run build
npm.cmd --prefix frontend run theme:bundle -- verify dist/themes/siamese-cat.iristheme

# 2. 空白与改动范围检查
git -c safe.directory=D:/DeskFlowMVP diff --check
git -c safe.directory=D:/DeskFlowMVP status -s

# 3. 如需桌面 WebView2 宿主加载最新前端
cd native-host
.\build.ps1 -SkipFrontend -Version 0.2.2
```
