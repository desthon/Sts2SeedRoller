import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// 纯静态产物：base 用相对路径，dist 可直接放到任意子目录托管
export default defineConfig({
  base: './',
  plugins: [react()],
  build: {
    outDir: 'dist',
    sourcemap: false,
  },
});
