import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'

export default defineConfig({
  plugins: [vue()],
  server: {
    host: '127.0.0.1',
    port: 19992,
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:19993',
        changeOrigin: true
      }
    }
  }
})
