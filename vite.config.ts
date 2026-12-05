import { resolve } from 'node:path'
import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'

// One entry, the page's side: Tauri has no JS main process, everything goes through @tauri-apps/api from the page
export default defineConfig({
  plugins: [vue()],
  build: {
    lib: {
      entry: { index: resolve(import.meta.dirname, 'src/index.ts') },
      formats: ['es'],
      fileName: (_format, name) => `${name}.js`,
    },
    rollupOptions: {
      external: ['vue', /^@tauri-apps\//, /^@m3ui-vue\/m3ui-vue/],
      output: { assetFileNames: 'styles.css' },
    },
    cssCodeSplit: false,
    sourcemap: true,
  },
})
