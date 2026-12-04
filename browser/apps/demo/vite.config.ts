import { fileURLToPath } from 'node:url'
import vue from '@vitejs/plugin-vue'
import { defineConfig } from 'vite'

export default defineConfig({
  root: fileURLToPath(new URL('.', import.meta.url)),
  base: './',
  plugins: [vue()],
  resolve: { dedupe: ['vue'], conditions: ['ipfx-source', 'module', 'browser', 'development|production'] },
  worker: { format: 'es' },
})
