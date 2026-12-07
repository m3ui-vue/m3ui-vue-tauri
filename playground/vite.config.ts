import { resolve } from 'node:path'
import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import tailwindcss from '@tailwindcss/vite'

// The package straight from ../src, so edits hot-reload. Tauri loads the page from this server (devUrl in
// tauri.conf.json): fixed port, and leave Rust's output to the Tauri CLI
export default defineConfig({
  plugins: [vue(), tailwindcss()],
  // One copy of the library and Vue: ../src would otherwise import them from the repo root (the package's own dev
  // dependency, often an older release) and the page would run two (missing exports, two theme states)
  resolve: {
    alias: [{ find: /^@m3ui-vue\/tauri$/, replacement: resolve(import.meta.dirname, '../src/index.ts') }],
    dedupe: ['@m3ui-vue/m3ui-vue', 'vue'],
  },
  clearScreen: false,
  server: { port: 1420, strictPort: true, watch: { ignored: ['**/src-tauri/**'] } },
})
