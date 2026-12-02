import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import {themePackageAssets} from './themePackageAssets.ts'
import {themeWorkbenchPlugin} from './themeWorkbenchPlugin.ts'
import {themeBundleAssets} from './themeBundleAssets.ts'

// Relative asset URLs keep the bundle portable inside the native WebView2 host.
export default defineConfig({
  base: './',
  plugins: [react(),themePackageAssets(),themeWorkbenchPlugin(),themeBundleAssets()],
  build: {rolldownOptions:{output:{codeSplitting:{groups:[
    {name:'react-vendor',test:/node_modules[\\/](react|react-dom|scheduler)[\\/]/,priority:30},
  ]}}}},
  server: { host: '127.0.0.1', port: 5173, strictPort: true },
})
