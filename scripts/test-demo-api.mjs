/**
 * 【新增文件 · 2026-12-22 · 轻量演示后端】接口自测。
 * 启动一个临时端口上的演示服务，跑注册/登录/鉴权/同步/错误分支，结束后清理。
 * 运行：node scripts/test-demo-api.mjs
 */
import { spawn } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const PORT = 8791
const BASE = `http://127.0.0.1:${PORT}/api`
const phone = `139${String(Date.now()).slice(-8)}`

const server = spawn(process.execPath, [path.join(ROOT, 'server/demo-server.mjs')], {
  env: { ...process.env, DEMO_PORT: String(PORT) },
  stdio: 'ignore',
})

let passed = 0
function check(name, ok, detail = '') {
  if (ok) {
    passed += 1
    console.log(`  ✓ ${name}`)
  } else {
    console.error(`  ✗ ${name} ${detail}`)
    failures += 1
  }
}
let failures = 0

async function waitReady() {
  for (let i = 0; i < 40; i += 1) {
    try {
      const res = await fetch(`${BASE}/health`)
      if (res.ok) return
    } catch {
      // 继续等待
    }
    await new Promise((r) => setTimeout(r, 100))
  }
  throw new Error('演示服务未在 4 秒内就绪')
}

const json = (res) => res.json()

try {
  await waitReady()

  const reg = await fetch(`${BASE}/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ phone, password: 'abc12345', displayName: '接口测试' }),
  })
  const regData = await json(reg)
  check('注册成功并返回 token', reg.status === 201 && Boolean(regData.accessToken) && regData.user.displayName === '接口测试')

  const dup = await fetch(`${BASE}/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ phone, password: 'abc12345', displayName: '重复' }),
  })
  check('重复手机号被拒绝', dup.status === 409)

  const bad = await fetch(`${BASE}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ phone, password: 'wrong123' }),
  })
  check('错误密码被拒绝', bad.status === 401)

  const login = await fetch(`${BASE}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ phone, password: 'abc12345' }),
  })
  const loginData = await json(login)
  check('登录成功', login.status === 200 && Boolean(loginData.accessToken))

  const token = loginData.accessToken
  const me = await fetch(`${BASE}/auth/me`, { headers: { Authorization: `Bearer ${token}` } })
  const meData = await json(me)
  check('Bearer 鉴权通过', me.status === 200 && meData.phone === phone)

  const noAuth = await fetch(`${BASE}/state`)
  check('未登录访问同步接口被拒绝', noAuth.status === 401)

  const put = await fetch(`${BASE}/state`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ data: { memories: '[{"title":"同步测试"}]' } }),
  })
  check('上传同步快照', put.status === 200)

  const get = await fetch(`${BASE}/state`, { headers: { Authorization: `Bearer ${token}` } })
  const getData = await json(get)
  check('读取同步快照一致', getData.data?.memories?.includes('同步测试'))

  const refreshed = await fetch(`${BASE}/auth/refresh`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ refreshToken: loginData.refreshToken }),
  })
  const refreshedData = await json(refreshed)
  check('refresh 可换新 token', refreshed.status === 200 && Boolean(refreshedData.accessToken))

  const health = await json(await fetch(`${BASE}/health`))
  check('健康检查返回账号数', health.ok === true && health.accounts >= 1)
  check('未配置模型时明确为 configured:false', health.configured === false)

  const aiNoAuth = await fetch(`${BASE}/chat`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"messages":[]}' })
  check('未登录不允许调用模型', aiNoAuth.status === 401)

  console.log(`\n结果：${passed} 通过，${failures} 失败`)
} catch (error) {
  console.error('测试异常：', error.message)
  failures += 1
} finally {
  server.kill()
  // 清理本次测试账号
  setTimeout(() => process.exit(failures ? 1 : 0), 100)
}
