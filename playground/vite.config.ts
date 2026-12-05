import { resolve } from 'node:path'
import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import tailwindcss from '@tailwindcss/vite'

// The package straight from ../src, so edits hot-reload. Tauri loads the page from this server (devUrl in
// tauri.conf.json): fixed port, and leave Rust's output to the Tauri CLI
export default defineConfig({
  plugins: [vue(), tailwindcss()],
  resolve: { alias: [{ find: /^@m3ui-vue\/tauri$/, replacement: resolve(import.meta.dirname, '../src/index.ts') }] },
  clearScreen: false,
  server: { port: 1420, strictPort: true, watch: { ignored: ['**/src-tauri/**'] } },
})
