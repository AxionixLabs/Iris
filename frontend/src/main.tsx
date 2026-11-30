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
// Package styles load after shared materials so their scoped rules take effect.
import App from './App'
import './styles/theme-accessibility.css'

createRoot(document.getElementById('root')!).render(<React.StrictMode><App /></React.StrictMode>)
