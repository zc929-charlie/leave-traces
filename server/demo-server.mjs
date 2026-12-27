/**
 * 【新增文件 · 2026-12-22 · 轻量演示后端】demo-server.mjs
 *
 * 用途：让「服务端账号」在本地真正可用（原 api/ 目录仍缺 @db/schema，无法构建）。
 * 账号、同步与可选的 Pi 工具服务，数据落 .local-data/：
 *   1) 账号：注册 / 登录 / 刷新 / 当前用户 / 退出（密码 scrypt 加盐，token 为 HMAC 签名）
 *   2) 按账号同步一份前端状态（相册、目标、活动等），换浏览器登录可恢复
 * 不替代正式后端，也不模拟学校系统；仅用于演示与联调。
 *
 * 启动：node server/demo-server.mjs   （默认 http://127.0.0.1:8787）
 */
import { createServer } from 'node:http'
import { createHmac, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto'
import fs from 'node:fs'
import fsp from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const DATA_DIR = path.join(ROOT, '.local-data', 'demo-server')
const USERS_FILE = path.join(DATA_DIR, 'users.json')
const PORT = Number(process.env.DEMO_PORT || 8787)
const HOST = process.env.DEMO_HOST || '127.0.0.1'
const MAX_BODY = 12 * 1024 * 1024

fs.mkdirSync(DATA_DIR, { recursive: true })

const secretFile = path.join(DATA_DIR, 'secret.txt')
if (!fs.existsSync(secretFile)) fs.writeFileSync(secretFile, randomBytes(32).toString('hex'), { mode: 0o600 })
const SECRET = fs.readFileSync(secretFile, 'utf8').trim()

function readUsers() {
  try {
    return JSON.parse(fs.readFileSync(USERS_FILE, 'utf8'))
  } catch {
    return {}
  }
}
function writeUsers(users) {
  fs.writeFileSync(USERS_FILE, JSON.stringify(users, null, 2))
}
function stateFile(userId) {
  return path.join(DATA_DIR, `state-${userId}.json`)
}

function hashPassword(password, salt) {
  return scryptSync(password, salt, 64).toString('hex')
}

function b64url(input) {
  return Buffer.from(input).toString('base64url')
}
function sign(payload) {
  const body = b64url(JSON.stringify(payload))
  const sig = createHmac('sha256', SECRET).update(body).digest('base64url')
  return `${body}.${sig}`
}
function verify(token) {
  if (typeof token !== 'string' || !token.includes('.')) return null
  const [body, sig] = token.split('.')
  const expected = createHmac('sha256', SECRET).update(body).digest('base64url')
  const a = Buffer.from(sig)
  const b = Buffer.from(expected)
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null
  try {
    const payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'))
    if (!payload.exp || payload.exp < Date.now()) return null
    return payload
  } catch {
    return null
  }
}
function issue(userId) {
  const now = Date.now()
  return {
    accessToken: sign({ sub: userId, typ: 'access', exp: now + 2 * 60 * 60 * 1000 }),
    refreshToken: sign({ sub: userId, typ: 'refresh', exp: now + 30 * 24 * 60 * 60 * 1000 }),
  }
}

function publicUser(user) {
  return {
    id: user.id,
    phone: user.phone,
    displayName: user.displayName,
    major: user.major || '演示账号',
    bio: user.bio || '',
    role: 'member',
    classId: null,
  }
}

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET,POST,PUT,DELETE,OPTIONS',
  'Access-Control-Allow-Headers': 'Authorization,Content-Type',
  'Access-Control-Max-Age': '86400',
}

function send(res, status, data) {
  const body = JSON.stringify(data)
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': Buffer.byteLength(body), ...CORS })
  res.end(body)
}
function fail(res, status, code, message) {
  send(res, status, { error: { code, message } })
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0
    const chunks = []
    req.on('data', (chunk) => {
      size += chunk.length
      if (size > MAX_BODY) {
        reject(new Error('BODY_TOO_LARGE'))
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')))
    req.on('error', reject)
  })
}

async function readJson(req) {
  const raw = await readBody(req)
  if (!raw) return {}
  try {
    return JSON.parse(raw)
  } catch {
    throw new Error('BAD_JSON')
  }
}

function findUserById(users, id) {
  return Object.values(users).find((user) => user.id === id) || null
}

function currentUser(req, users) {
  const header = req.headers.authorization || ''
  const bearer = header.startsWith('Bearer ') ? header.slice(7) : ''
  const url = new URL(req.url, 'http://localhost')
  const token = bearer || url.searchParams.get('access_token') || ''
  const payload = verify(token)
  if (!payload || payload.typ !== 'access') return null
  return findUserById(users, payload.sub)
}

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.jpg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.woff2': 'font/woff2' }

async function serveStatic(req, res) {
  const dist = path.join(ROOT, 'dist')
  if (!fs.existsSync(dist)) return false
  const url = new URL(req.url, 'http://localhost')
  let filePath = path.join(dist, decodeURIComponent(url.pathname.replace(/^\/leave-traces\//, '/')))
  if (filePath !== dist && !filePath.startsWith(dist + path.sep)) return false
  if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) filePath = path.join(dist, 'index.html')
  if (!fs.existsSync(filePath)) return false
  const body = await fsp.readFile(filePath)
  res.writeHead(200, { 'Content-Type': MIME[path.extname(filePath)] || 'application/octet-stream', 'Content-Length': body.length })
  res.end(body)
  return true
}

function aiConfigFile(userId) {
  return path.join(DATA_DIR, `ai-${userId}.json`)
}
function readAiConfig(userId) {
  try {
    return JSON.parse(fs.readFileSync(aiConfigFile(userId), 'utf8'))
  } catch {
    return null
  }
}

async function forwardJson(url, apiKey, payload, timeoutMs = 60000) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
      body: JSON.stringify(payload),
      signal: controller.signal,
    })
    const text = await res.text()
    let data = {}
    try {
      data = text ? JSON.parse(text) : {}
    } catch {
      throw new Error('模型服务返回了无法解析的内容')
    }
    if (!res.ok) {
      const msg = data?.error?.message || `模型服务返回 ${res.status}`
      throw new Error(msg)
    }
    return data
  } finally {
    clearTimeout(timer)
  }
}

// The shared key is opt-in and available only to a loopback deployment.
const envFile = path.join(ROOT, '.env.local')
if (fs.existsSync(envFile)) process.loadEnvFile(envFile)
const localHost = host => /^(127\.0\.0\.1|localhost)(:\d+)?$/.test(host || '')
function guideConfig(req,user) {
  if (!localHost(HOST) || !localHost(req.headers.host)) return null
  const account = user && readAiConfig(user.id)
  if (account?.apiKey) return account
  const apiKey = process.env.DEEPSEEK_API_KEY?.trim()
  return apiKey ? {baseURL:'https://api.deepseek.com',model:process.env.DEEPSEEK_MODEL || 'deepseek-flash',apiKey} : null
}
let running = 0
const server = createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost')
  const route = url.pathname.replace(/^\/leave-traces\/api\//, '/api/').replace(/^\/api/, '') || '/'
  const method = req.method || 'GET'

  if (method === 'OPTIONS') {
    res.writeHead(204, CORS)
    return res.end()
  }

  try {
    if (route === '/auth/register' && method === 'POST') {
      const body = await readJson(req)
      const phone = String(body.phone || '').trim()
      const password = String(body.password || '')
      const displayName = String(body.displayName || '').trim()
      if (!/^1\d{10}$/.test(phone)) return fail(res, 400, 'BAD_PHONE', '请输入正确的 11 位手机号')
      if (password.length < 8 || !/[A-Za-z]/.test(password) || !/\d/.test(password)) {
        return fail(res, 400, 'WEAK_PASSWORD', '密码至少 8 位，且需同时包含字母和数字')
      }
      if (!displayName) return fail(res, 400, 'NO_NAME', '请填写昵称')
      const users = readUsers()
      if (users[phone]) return fail(res, 409, 'PHONE_TAKEN', '这个手机号已经注册，请直接登录')
      const salt = randomBytes(16).toString('hex')
      const user = {
        id: `u_${randomBytes(8).toString('hex')}`,
        phone,
        displayName,
        salt,
        hash: hashPassword(password, salt),
        createdAt: new Date().toISOString(),
      }
      users[phone] = user
      writeUsers(users)
      return send(res, 201, { ...issue(user.id), user: publicUser(user) })
    }

    if (route === '/auth/login' && method === 'POST') {
      const body = await readJson(req)
      const phone = String(body.phone || '').trim()
      const password = String(body.password || '')
      const users = readUsers()
      const user = users[phone]
      if (!user) return fail(res, 401, 'BAD_CREDENTIALS', '手机号或密码不正确')
      const attempt = Buffer.from(hashPassword(password, user.salt), 'hex')
      const stored = Buffer.from(user.hash, 'hex')
      if (attempt.length !== stored.length || !timingSafeEqual(attempt, stored)) {
        return fail(res, 401, 'BAD_CREDENTIALS', '手机号或密码不正确')
      }
      return send(res, 200, { ...issue(user.id), user: publicUser(user) })
    }

    if (route === '/auth/refresh' && method === 'POST') {
      const body = await readJson(req)
      const payload = verify(String(body.refreshToken || ''))
      const users = readUsers()
      const user = payload ? findUserById(users, payload.sub) : null
      if (!payload || payload.typ !== 'refresh' || !user) {
        return fail(res, 401, 'BAD_REFRESH', '登录已过期，请重新登录')
      }
      return send(res, 200, { ...issue(user.id), user: publicUser(user) })
    }

    if (route === '/auth/logout' && method === 'POST') {
      // 无状态 token：客户端丢弃即可；保留接口以兼容前端
      return send(res, 200, { ok: true })
    }

    if (route === '/auth/me' && method === 'GET') {
      const user = currentUser(req, readUsers())
      if (!user) return fail(res, 401, 'UNAUTHORIZED', '登录已失效，请重新登录')
      return send(res, 200, publicUser(user))
    }

    if (route === '/state' && (method === 'GET' || method === 'PUT')) {
      const user = currentUser(req, readUsers())
      if (!user) return fail(res, 401, 'UNAUTHORIZED', '登录已失效，请重新登录')
      if (method === 'GET') {
        try {
          return send(res, 200, { data: JSON.parse(fs.readFileSync(stateFile(user.id), 'utf8')) })
        } catch {
          return send(res, 200, { data: {} })
        }
      }
      const body = await readJson(req)
      const data = body.data && typeof body.data === 'object' ? body.data : {}
      const serialized = JSON.stringify(data)
      if (Buffer.byteLength(serialized) > MAX_BODY) return fail(res, 413, 'TOO_LARGE', '数据超过 12MB，请减少照片数量')
      fs.writeFileSync(stateFile(user.id), serialized)
      return send(res, 200, { ok: true })
    }

    // ---- AI：模型由用户自己填写，Key 只存在本机服务端，不下发到浏览器 ----
    if (route === '/ai/config' && method === 'PUT') {
      const user = currentUser(req, readUsers())
      if (!user) return fail(res, 401, 'UNAUTHORIZED', '登录已失效，请重新登录')
      const body = await readJson(req)
      const baseURL = String(body.baseURL || '').trim().replace(/\/+$/, '')
      const model = String(body.model || '').trim()
      const apiKey = String(body.apiKey || '').trim()
      if (!/^https?:\/\//.test(baseURL)) return fail(res, 400, 'BAD_BASE_URL', '接口地址需以 http:// 或 https:// 开头')
      if (!model) return fail(res, 400, 'NO_MODEL', '请填写文本模型名称')
      const prev = readAiConfig(user.id)
      // 没重新填 Key 时沿用已保存的 Key，避免每次保存都要重输
      const finalKey = apiKey || (prev?.baseURL===baseURL ? prev.apiKey : '')
      if (!finalKey) return fail(res, 400, 'NO_KEY', '首次配置或更换地址，请填写对应的 API Key')
      const config = {
        baseURL,
        model,
        imageModel: String(body.imageModel || '').trim() || prev?.imageModel || '',
        visionModel: String(body.visionModel || '').trim() || prev?.visionModel || model,
        apiKey: finalKey,
        updatedAt: new Date().toISOString(),
      }
      fs.writeFileSync(aiConfigFile(user.id), JSON.stringify(config), { mode: 0o600 })
      return send(res, 200, { ok: true, configured: true, textModel: config.model, imageModel: config.imageModel, visionModel: config.visionModel })
    }

    if (route === '/health' && method === 'GET') {
      const user = currentUser(req, readUsers())
      const config = user ? readAiConfig(user.id) : null
      return send(res, 200, {
        ok: true,
        service: 'liuji-demo-server',
        guideModel: guideConfig(req,user)?.model || '',
        accounts: Object.keys(readUsers()).length,
        provider: config ? 'openai-compatible' : 'none',
        configured: Boolean(config),
        textModel: config?.model || '',
        imageModel: config?.imageModel || '',
        reason: config ? undefined : '尚未填写模型接口与 Key（我的 → AI 模型设置）',
      })
    }

    if (route === '/guide' && method === 'POST') {
      // Only the local UI may invoke the paid agent. No remote proxy or generic command interface.
      const origin = req.headers.origin
      if ((origin && origin !== 'http://'+req.headers.host && origin !== 'https://'+req.headers.host)
        || !req.headers['content-type']?.startsWith('application/json') || req.headers['x-liuji']!=='guide')
        return fail(res,403,'ORIGIN','仅支持本机页面')
      const user = currentUser(req,readUsers())
      if (req.headers.authorization && !user) return fail(res,401,'AUTH','请重新登录')
      const config = guideConfig(req,user)
      if (!config) return fail(res,400,'NO_MODEL','尚未配置模型')
      if (running>=2) return fail(res,429,'BUSY','请稍后重试')
      const {guide,input}=await import('./guide.mjs')
      const parsed=input.safeParse(await readJson(req))
      if (!parsed.success) return fail(res,400,'DATA','请检查输入长度或档案格式')
      const controller=new AbortController()
      const timer=setTimeout(()=>controller.abort(),60000)
      res.on('close',()=>controller.abort())
      res.writeHead(200,{'Content-Type':'application/x-ndjson; charset=utf-8','Cache-Control':'no-store'})
      const emit = value=>{if(!res.destroyed)res.write(JSON.stringify(value)+'\n')}
      running++
      try {
        const answer=await guide(parsed.data,config,emit,controller.signal)
        emit({answer})
      } catch {
        emit({error:'模型暂时不可用，请检查模型配置和网络。'})
      } finally { running--;clearTimeout(timer);res.end() }
      return
    }

    if (route === '/chat' && method === 'POST') {
      const user = currentUser(req, readUsers())
      if (!user) return fail(res, 401, 'UNAUTHORIZED', '登录已失效，请重新登录')
      const config = readAiConfig(user.id)
      if (!config) return fail(res, 400, 'AI_NOT_CONFIGURED', '尚未配置模型，请先在「我的 → AI 模型设置」填写')
      const body = await readJson(req)
      const messages = Array.isArray(body.messages) ? body.messages : []
      try {
        const data = await forwardJson(`${config.baseURL}/chat/completions`, config.apiKey, {
          model: config.model,
          messages,
          temperature: 0.6,
        })
        const reply = data?.choices?.[0]?.message?.content
        if (!reply) return fail(res, 502, 'EMPTY_REPLY', '模型没有返回文本')
        return send(res, 200, { reply, model: config.model, provider: 'openai-compatible' })
      } catch (error) {
        return fail(res, 502, 'UPSTREAM_ERROR', `模型调用失败：${error.message}`)
      }
    }

    if (route === '/image' && method === 'POST') {
      const user = currentUser(req, readUsers())
      if (!user) return fail(res, 401, 'UNAUTHORIZED', '登录已失效，请重新登录')
      const config = readAiConfig(user.id)
      if (!config?.imageModel) return fail(res, 400, 'AI_NOT_CONFIGURED', '尚未配置图像模型')
      const body = await readJson(req)
      try {
        const data = await forwardJson(
          `${config.baseURL}/images/generations`,
          config.apiKey,
          { model: config.imageModel, prompt: String(body.prompt || ''), size: body.size || '1024x1024', n: 1 },
          90000,
        )
        const item = data?.data?.[0] || {}
        const url = item.url || (item.b64_json ? `data:image/png;base64,${item.b64_json}` : '')
        if (!url) return fail(res, 502, 'EMPTY_IMAGE', '图像模型没有返回图片')
        return send(res, 200, { url, model: config.imageModel, provider: 'openai-compatible', expiresHint: '链接可能有时效，请及时保存' })
      } catch (error) {
        return fail(res, 502, 'UPSTREAM_ERROR', `图像生成失败：${error.message}`)
      }
    }

    if (route === '/ai/vision' && method === 'POST') {
      const user = currentUser(req, readUsers())
      if (!user) return fail(res, 401, 'UNAUTHORIZED', '登录已失效，请重新登录')
      const config = readAiConfig(user.id)
      if (!config) return fail(res, 400, 'AI_NOT_CONFIGURED', '尚未配置模型，请先在「我的 → AI 模型设置」填写')
      const body = await readJson(req)
      const image = String(body.image || '')
      if (!image.startsWith('data:image/')) return fail(res, 400, 'BAD_IMAGE', '请上传一张地图图片')
      try {
        const data = await forwardJson(`${config.baseURL}/chat/completions`, config.apiKey, {
          model: config.visionModel || config.model,
          messages: [
            {
              role: 'user',
              content: [
                { type: 'text', text: String(body.prompt || '识别这张学校地图上的建筑名称与大致位置') },
                { type: 'image_url', image_url: { url: image } },
              ],
            },
          ],
          temperature: 0.2,
        }, 90000)
        const text = data?.choices?.[0]?.message?.content
        if (!text) return fail(res, 502, 'EMPTY_REPLY', '模型没有返回识别结果')
        return send(res, 200, { text, model: config.visionModel || config.model })
      } catch (error) {
        return fail(res, 502, 'UPSTREAM_ERROR', `地图识别失败：${error.message}`)
      }
    }

    if (route.startsWith('/auth/')) return fail(res, 404, 'NOT_FOUND', '接口不存在')

    // 同源托管构建产物（可选）：方便用一条命令同时跑前端 + 接口
    if (method === 'GET' && (await serveStatic(req, res))) return

    return fail(res, 404, 'NOT_FOUND', '接口不存在')
  } catch (error) {
    if (error.message === 'BAD_JSON') return fail(res, 400, 'BAD_JSON', '请求体不是合法 JSON')
    if (error.message === 'BODY_TOO_LARGE') return fail(res, 413, 'TOO_LARGE', '请求体过大')
    console.error('[demo-server]', error)
    return fail(res, 500, 'INTERNAL', '服务端处理失败')
  }
})

server.listen(PORT, HOST, () => {
  console.log(`留迹演示后端已启动：http://${HOST}:${PORT}`)
  console.log(`账号与同步数据目录：${DATA_DIR}`)
})
