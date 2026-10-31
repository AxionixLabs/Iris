import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// The production bundle is opened directly through a file:// URL by pywebview.
// Relative asset URLs keep the generated HTML working outside a web server.
export default defineConfig({
  base: './',
  plugins: [react()],
  server: { host: '127.0.0.1', port: 5173, strictPort: true },
})
