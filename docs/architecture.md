# DeskFlow 工程架构

DeskFlow 保留 React + TypeScript 与 WinForms + WebView2 的现有技术栈。当前优化重点是明确依赖方向、隔离平台代码，并让新增功能落在可定位的模块中，而不是更换框架。

## 总体边界

```text
React UI
  -> app / domain / shared
  -> platform/nativeApi
  -> WebView2 RPC
  -> Host/ApiRouter
  -> Devices / Services
  -> Infrastructure / Interop
```

前端不能直接访问 Windows、文件系统或 Android 工具；所有平台能力统一经过 `platform/nativeApi.ts` 和原生 RPC。原生服务不依赖 React 页面结构，只返回可序列化的数据。

## 前端

`frontend/src` 按以下职责组织：

- `app`：应用启动配置、主题定义和跨页面状态的读写。
- `domain`：业务类型、提交任务状态、草稿持久化和领域规则。
- `platform`：WebView2 原生 API 的发现、类型声明和调用入口。
- `shared`：格式化、字节处理等不依赖业务的纯函数。
- `App.tsx`：页面编排、交互状态和组件渲染。

新增原生调用应先扩展 `NativeApi`，再由页面调用。可复用业务规则应放入 `domain`，与具体页面无关的函数放入 `shared`。

## 原生宿主

`native-host/src` 按以下职责组织：

- `Host`：进程入口、WinForms 主窗口、WebView2 生命周期和 RPC 路由。
- `Devices`：ADB 设备、scrcpy 视频流、logcat 与监听会话。
- `Services`：剪贴板、截图、快捷启动和禅道配置。
- `Infrastructure`：本地 JSON、日志、子进程生命周期等技术设施。
- `Interop`：Windows P/Invoke 声明。

`Host` 负责组合服务；业务服务可以依赖 `Infrastructure` 和 `Interop`，但基础设施不反向依赖窗口或页面。

## 构建约束

```powershell
cd frontend
npm ci
npm run typecheck
cd ..
.\\native-host\\build.ps1
```

`build.ps1` 会递归编译 `native-host/src`，不会将 `tests` 编入正式宿主。只有发布时才运行 `native-host/package.ps1`。

依赖使用精确版本并由 `package-lock.json` 锁定。升级 React、Vite、TypeScript 或 WebView2 时，应单独提交并完成前端构建、原生构建和冒烟测试。
