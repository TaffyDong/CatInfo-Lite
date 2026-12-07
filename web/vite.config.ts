import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';

// catinfo lite 前端：SPA，静态资源相对路径，便于部署在任意子路径。
export default defineConfig({
  base: './',
  plugins: [vue()],
  build: {
    outDir: 'dist',
    assetsDir: 'assets'
  }
});
