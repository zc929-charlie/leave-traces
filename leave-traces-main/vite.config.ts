import path from 'node:path'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// base 用相对路径，方便静态托管（GitHub Pages、deploy/web 子目录）直接打开。
export default defineConfig({
  plugins: [react()],
  base: '/leave-traces/',
  resolve: { alias: { '@': path.resolve(import.meta.dirname, 'src') } },
  server: { port: 7100, host: true },
  preview: { port: 7100, host: true },
  build: { outDir: 'dist', assetsDir: 'assets' },
})
