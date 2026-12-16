import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'

// base 用相对路径：部署在 /roster/ 等任意子路径下都能打开；
// 前端路由走 hash，API 走相对路径，不依赖域名根目录。
export default defineConfig({
  base: './',
  plugins: [vue()],
  server: {
    port: 5175,
    proxy: {
      // 本地开发：前端 5175，接口转发到后端 8103
      '/api': 'http://127.0.0.1:8103',
    },
  },
})
