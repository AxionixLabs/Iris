/**
 * 前端应用主入口：按层级顺序加载基础样式、窗口与主题包样式，
 * 并通过 ThemeBootstrap 完成主题初始化后再挂载 App 根组件。
 */
import React from 'react'
import {createRoot} from 'react-dom/client'
import './styles.css'
import './styles/appearance.css'
import './styles/theme-transition.css'
import './styles/records-window.css'
import './styles/main-window.css'
import './styles/keyboard-focus.css'
import './styles/pc-desktop.css'
import './styles/theme-packages.css'
import './styles/controls.css'
import App from './App'
import {AppErrorBoundary} from './components/AppErrorBoundary'
import {ThemeBootstrap} from './themes/ThemeBootstrap'
// 无障碍对比度与减少动画覆写需置于基础样式之后生效
import './styles/theme-accessibility.css'

createRoot(document.getElementById('root')!).render(<React.StrictMode><AppErrorBoundary><ThemeBootstrap><App /></ThemeBootstrap></AppErrorBoundary></React.StrictMode>)
