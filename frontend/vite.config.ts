import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import {themePackageAssets} from './themePackageAssets.ts'

// Relative asset URLs keep the bundle portable inside the native WebView2 host.
export default defineConfig({
  base: './',
  plugins: [react(),themePackageAssets()],
  server: { host: '127.0.0.1', port: 5173, strictPort: true },
})
