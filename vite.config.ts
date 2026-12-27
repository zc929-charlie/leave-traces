import path from 'node:path'
import { defineConfig, loadEnv } from 'vite'
import type { Plugin } from 'vite'
import react from '@vitejs/plugin-react'

/**
 * 独立构建专用：Vite 固定给入口脚本加 type="module" 与 crossorigin，
 * 这两者会让 file:// 双击打开时被浏览器拦掉。IIFE 产物本身不需要 module 语义，
 * 因此构建后把这两个属性去掉。
 */
function fileProtocolHtml(): Plugin {
  return {
    name: 'liuji-file-protocol-html',
    apply: 'build',
    transformIndexHtml: {
      order: 'post',
      handler(html) {
        return html
          .replace(/(<script\b[^>]*?)\stype="module"/g, '$1')
          .replace(/(<script\b[^>]*?)\scrossorigin(=("|')[^"']*("|'))?/g, '$1')
          .replace(/(<link\b[^>]*?)\scrossorigin(=("|')[^"']*("|'))?/g, '$1')
      },
    },
  }
}

// 两种构建：
// 1) 默认 / `vite build`        → base 默认 /leave-traces/，供 GitHub Pages 等子目录托管；
//    可用 VITE_BASE_PATH 覆盖（/ 或 ./）。
// 2) `vite build --mode standalone` → 产出 dist-standalone/，单个经典脚本 + 相对路径，
//    直接双击 index.html 也能打开（file:// 下浏览器不允许 ES module，故输出 IIFE）。
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  const standalone = mode === 'standalone'
  return {
    plugins: standalone ? [react(), fileProtocolHtml()] : [react()],
    base: standalone ? './' : env.VITE_BASE_PATH || '/leave-traces/',
    resolve: { alias: { '@': path.resolve(import.meta.dirname, 'src') } },
    server: {
      port: 7100, host: '127.0.0.1', strictPort: true,
      fs: { deny: ['.env', '.env.*', '**/*.{crt,pem}', '**/.git/**','**/.local-data/**','**/work/**'] },
      watch: { ignored: ['**/work/**','**/dist*/**','**/.local-data/**','**/leave-traces-main/**'] },
      proxy: {
        '/leave-traces/api/': { target:'http://127.0.0.1:8787', rewrite: p=>p.replace(/^\/leave-traces/, '') },
        '/api/': 'http://127.0.0.1:8787',
      },
    },
    preview: { port: 7100, host: true },
    build: standalone
      ? {
          outDir: 'dist-standalone',
          assetsDir: 'assets',
          modulePreload: false,
          cssCodeSplit: false,
          rollupOptions: { output: { format: 'iife', inlineDynamicImports: true } },
        }
      : { outDir: 'dist', assetsDir: 'assets' },
  }
})
