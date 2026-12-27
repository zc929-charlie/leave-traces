// 在同一个终端内启动学生项目原有演示服务与热更新前端。
import { createServer } from 'vite'

process.env.DEMO_PORT = '8787'
process.env.DEMO_HOST = '127.0.0.1'
const web = await createServer({
  base: '/leave-traces/',
  server: { host: '127.0.0.1', port: 7100, strictPort: true },
})
try {
  await web.listen()
  await import('../server/demo-server.mjs')
  web.printUrls()
  if (process.argv.includes('--open')) web.openBrowser()
} catch (error) {
  console.error(error.message)
  await web.close()
  process.exit(1)
}
