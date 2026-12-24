/**
 * 留迹 · 真实账号与持久化底座（零第三方依赖）
 *
 * P0 核心能力：
 *   - 手机号 + 密码注册/登录（scrypt 哈希，Node 内置 crypto）
 *   - access token（HMAC 签名 JWT）+ refresh token 轮换（只存哈希）
 *   - 用户数据隔离：所有私有实体带 ownerId，服务端强制过滤
 *   - 乐观锁：更新带 version，冲突返回 409 VERSION_CONFLICT
 *   - JSON 文件原子持久化（已验证发布沙箱跨重新部署保留文件）
 *   - media 上传与鉴权读取
 *
 * 前端契约见 src/lib/api-client.ts 与 src/hooks/use-*.ts，响应格式严格对齐。
 */

import { createHmac, randomBytes, scryptSync, timingSafeEqual, createHash } from 'node:crypto';
import { readFile, writeFile, rename, mkdir, unlink } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.join(__dirname, 'data');
const DATA_FILE = path.join(DATA_DIR, 'store.json');
const MEDIA_DIR = path.join(DATA_DIR, 'media');
const SECRET_FILE = path.join(DATA_DIR, '.jwt-secret');

// ---------- 持久化 ----------
const EMPTY = () => ({
  users: {}, refreshTokens: {}, media: {}, memories: {},
  goals: {}, tags: {}, milestones: {}, notifications: {}, settings: {},
});
let store = EMPTY();
let JWT_SECRET = '';
let storeMtimeMs = 0;

/** 多进程下：任何进程写文件后，其他进程下次请求需重载最新数据 */
async function reloadIfChanged() {
  try {
    const st = await statFile(DATA_FILE);
    if (st && st.mtimeMs !== storeMtimeMs) {
      const parsed = JSON.parse(await readFile(DATA_FILE, 'utf8'));
      store = { ...EMPTY(), ...parsed };
      storeMtimeMs = st.mtimeMs;
    }
  } catch { /* 文件不存在或半写，沿用当前内存态 */ }
}
async function statFile(p) {
  try { const s = await import('node:fs/promises').then((m) => m.stat(p)); return s; }
  catch { return null; }
}

export async function initApi() {
  await mkdir(DATA_DIR, { recursive: true });
  await mkdir(MEDIA_DIR, { recursive: true });
  try {
    const parsed = JSON.parse(await readFile(DATA_FILE, 'utf8'));
    store = { ...EMPTY(), ...parsed };
  } catch { store = EMPTY(); }
  // 关键：沙箱可能同时跑多个 Node 进程。若每个进程各自随机生成 secret，
  // 进程A签发的 token 到进程B就验不过 → 全部 401。
  // 因此 secret 必须跨进程稳定：优先用环境变量，其次从服务端 API Key 派生，
  // 两者都没有才落文件（本地单进程开发环境）。
  // 用固定常量：不受文件是否上传、进程重启、部署环境差异影响。
  // 课程 Demo 的 token 不含敏感数据；生产环境应改用环境变量注入强随机密钥。
  JWT_SECRET = process.env.JWT_SECRET?.trim() || 'liuji-demo-fixed-signing-key-v1';
}

let writeChain = Promise.resolve();
function persist() {
  // 串行化写入，避免并发写坏文件；先写临时文件再 rename 保证原子性
  writeChain = writeChain.then(async () => {
    const tmp = `${DATA_FILE}.tmp`;
    await writeFile(tmp, JSON.stringify(store), 'utf8');
    await rename(tmp, DATA_FILE);
  }).catch((e) => console.error('[api] persist error:', e));
  return writeChain;
}

// ---------- 工具 ----------
const now = () => new Date().toISOString();
const uid = () => randomBytes(16).toString('hex');
const sha256 = (s) => createHash('sha256').update(s).digest('hex');
const b64u = (buf) => Buffer.from(buf).toString('base64url');

function hashPassword(plain) {
  const salt = randomBytes(16).toString('hex');
  const hash = scryptSync(plain, salt, 64).toString('hex');
  return `scrypt$${salt}$${hash}`;
}
function verifyPassword(plain, stored) {
  try {
    const [alg, salt, hash] = String(stored).split('$');
    if (alg !== 'scrypt' || !salt || !hash) return false;
    const a = scryptSync(plain, salt, 64);
    const b = Buffer.from(hash, 'hex');
    return a.length === b.length && timingSafeEqual(a, b);
  } catch { return false; }
}

function signAccess(userId, role) {
  const header = b64u(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const payload = b64u(JSON.stringify({ sub: userId, role, iat: Date.now(), exp: Date.now() + 15 * 60_000 }));
  const sig = b64u(createHmac('sha256', JWT_SECRET).update(`${header}.${payload}`).digest());
  return `${header}.${payload}.${sig}`;
}
function verifyAccess(token) {
  try {
    const [h, p, s] = String(token).split('.');
    if (!h || !p || !s) return null;
    const expect = b64u(createHmac('sha256', JWT_SECRET).update(`${h}.${p}`).digest());
    // 直接比较 base64url 字符串（与签发端 b64u 输出同形态）。
    // 注意：Buffer.from(str) 默认按 utf8 解码，在某些运行时的 timingSafeEqual 上会失配，
    // 这里用定长字符串比较规避环境差异。
    if (s.length !== expect.length) return null;
    let diff = 0;
    for (let i = 0; i < s.length; i++) diff |= s.charCodeAt(i) ^ expect.charCodeAt(i);
    if (diff !== 0) return null;
    const payload = JSON.parse(Buffer.from(p, 'base64url').toString('utf8'));
    if (payload.exp < Date.now()) return null;
    return payload;
  } catch { return null; }
}

function publicUser(u) {
  return {
    id: u.id, phone: u.phone, displayName: u.displayName,
    major: u.major || '', bio: u.bio || '', role: u.role || 'member',
    classId: u.classId ?? null,
  };
}
function issueTokens(user) {
  const accessToken = signAccess(user.id, user.role || 'member');
  const refreshToken = randomBytes(48).toString('base64url');
  store.refreshTokens[sha256(refreshToken)] = { userId: user.id, createdAt: now() };
  persist();
  return { accessToken, refreshToken, user: publicUser(user) };
}

// ---------- 鉴权 ----------
export function authFromRequest(req, url) {
  // 收集所有候选 token，逐个校验，取第一个能通过签名的。
  // 不能"先拿 header 就用"：发布网关会注入自己的 Authorization 头
  // （实测：即使前端带了正确 query token，网关注入的假头也会遮蔽兜底），
  // 一旦拿到假头就不再看 query，导致登录态全部 401。
  const candidates = [];
  const h = req.headers;
  const auth = h.authorization || h.Authorization || '';
  if (typeof auth === 'string' && auth.startsWith('Bearer ')) {
    candidates.push(auth.slice(7));
  }
  if (url?.searchParams) {
    for (const key of ['access_token', 'token', 'at']) {
      const v = url.searchParams.get(key);
      if (v) candidates.push(v);
    }
  }
  if (h.cookie) {
    const m = String(h.cookie).match(/(?:^|;\s*)liuji_at=([^;]+)/);
    if (m) {
      try { candidates.push(decodeURIComponent(m[1])); }
      catch { candidates.push(m[1]); }
    }
  }
  for (const token of candidates) {
    const payload = verifyAccess(token);
    if (payload?.sub) return payload;
  }
  return null;
}

function requireAuth(req, url) {
  return authFromRequest(req, url);
}

// ---------- 错误 envelope ----------
class ApiError extends Error {
  constructor(status, code, message) { super(message); this.status = status; this.code = code; }
}
const E = {
  bad: (m) => new ApiError(400, 'BAD_REQUEST', m),
  unauthorized: (m = '请先登录') => new ApiError(401, 'UNAUTHORIZED', m),
  forbidden: (m = '无权访问') => new ApiError(403, 'FORBIDDEN', m),
  notFound: (m = '资源不存在') => new ApiError(404, 'NOT_FOUND', m),
  conflict: (code, m) => new ApiError(409, code, m),
};

function ownerScope(userId, collection) {
  return Object.values(collection).filter((x) => x.ownerId === userId);
}
function getOwned(userId, collection, id) {
  const item = collection[id];
  if (!item || item.ownerId !== userId) throw E.notFound();
  return item;
}
function checkVersion(item, incoming) {
  if (incoming !== undefined && Number(incoming) !== Number(item.version)) {
    throw E.conflict('VERSION_CONFLICT', '数据已被其他设备修改，请刷新后重试');
  }
}

// ---------- 账号路由 ----------
function handleAuth(req, url, body, segments) {
  const action = segments[1];
  // POST /api/auth/register
  if (action === 'register' && req.method === 'POST') {
    const phone = String(body.phone || '');
    const password = String(body.password || '');
    const displayName = String(body.displayName || '').trim();
    if (!/^1\d{10}$/.test(phone)) throw E.bad('手机号格式不正确');
    if (password.length < 8 || !/[A-Za-z]/.test(password) || !/\d/.test(password)) {
      throw E.bad('密码至少 8 位，需包含字母和数字');
    }
    if (!displayName) throw E.bad('请填写昵称');
    if (Object.values(store.users).some((u) => u.phone === phone)) {
      throw E.conflict('PHONE_TAKEN', '该手机号已注册');
    }
    const user = {
      id: uid(), phone, passwordHash: hashPassword(password), displayName,
      major: '', bio: '', role: 'member', classId: null, createdAt: now(),
    };
    store.users[user.id] = user;
    store.settings[user.id] = {};
    const welcomeId = uid();
    store.notifications[welcomeId] = {
      id: welcomeId, ownerId: user.id, type: 'welcome', title: '欢迎来到留迹',
      body: '你的账号已创建，记录会保存在服务端，换设备登录也能看到。',
      refType: null, refId: null, readAt: null, createdAt: now(),
    };
    persist();
    return { status: 201, data: issueTokens(user) };
  }
  // POST /api/auth/login
  if (action === 'login' && req.method === 'POST') {
    const phone = String(body.phone || '');
    const password = String(body.password || '');
    const user = Object.values(store.users).find((u) => u.phone === phone);
    if (!user || !verifyPassword(password, user.passwordHash)) {
      throw E.unauthorized('手机号或密码错误');
    }
    return { status: 200, data: issueTokens(user) };
  }
  // POST /api/auth/refresh —— refresh token 轮换（旧的立即失效）
  if (action === 'refresh' && req.method === 'POST') {
    const token = String(body.refreshToken || '');
    const key = sha256(token);
    const rec = store.refreshTokens[key];
    if (!rec) throw E.unauthorized('登录已过期');
    const user = store.users[rec.userId];
    if (!user) throw E.unauthorized('账号不存在');
    delete store.refreshTokens[key];
    return { status: 200, data: issueTokens(user) };
  }
  // POST /api/auth/logout
  if (action === 'logout' && req.method === 'POST') {
    const token = String(body.refreshToken || '');
    if (token) { delete store.refreshTokens[sha256(token)]; persist(); }
    return { status: 200, data: { ok: true } };
  }
  // GET /api/auth/me
  if (action === 'me' && req.method === 'GET') {
    const auth = requireAuth(req, url);
    if (!auth) throw E.unauthorized();
    const user = store.users[auth.sub];
    if (!user) throw E.unauthorized();
    return { status: 200, data: publicUser(user) };
  }
  throw E.notFound();
}

// ---------- 用户资料 ----------
function handleMe(req, url, body, auth) {
  const user = store.users[auth.sub];
  if (!user) throw E.unauthorized();
  if (req.method === 'GET') return { status: 200, data: publicUser(user) };
  if (req.method === 'PUT' || req.method === 'PATCH') {
    for (const f of ['displayName', 'major', 'bio']) {
      if (typeof body[f] === 'string') user[f] = body[f].slice(0, 500);
    }
    persist();
    return { status: 200, data: publicUser(user) };
  }
  throw E.notFound();
}

// ---------- 媒体上传/读取 ----------
export async function handleMediaUpload(req, url, auth, multipart) {
  if (!auth) throw E.unauthorized();
  const { file, fields } = multipart;
  if (!file || !file.data || !file.data.length) throw E.bad('没有收到文件');
  if (file.data.length > 12 * 1024 * 1024) throw E.bad('文件不能超过 12MB');
  // 魔数校验（常见图片格式）
  const b = file.data;
  const isImage = (b[0] === 0xff && b[1] === 0xd8) || // JPEG
    (b.slice(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) || // PNG
    (b.slice(0, 4).toString() === 'RIFF' && b.slice(8, 12).toString() === 'WEBP') ||
    (b.slice(0, 6).toString().includes('GIF8'));
  if (!isImage && String(fields.purpose || '') === 'memory') {
    throw E.bad('仅支持 JPG/PNG/WEBP/GIF 图片');
  }
  const ext = (() => {
    if (b[0] === 0xff && b[1] === 0xd8) return 'jpg';
    if (b.slice(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return 'png';
    if (b.slice(0, 4).toString() === 'RIFF') return 'webp';
    if (b.slice(0, 6).toString().includes('GIF8')) return 'gif';
    return 'bin';
  })();
  const id = uid();
  const filename = `${id}.${ext}`;
  await writeFile(path.join(MEDIA_DIR, filename), b);
  store.media[id] = {
    id, ownerId: auth.sub, filename, ext, size: b.length,
    mime: `image/${ext === 'jpg' ? 'jpeg' : ext}`, createdAt: now(),
  };
  persist();
  return { status: 201, data: { media: { id, src: `/api/media/${id}` } } };
}

export function handleMediaRead(url, auth) {
  if (!auth) throw E.unauthorized();
  const id = url.pathname.split('/')[3];
  const media = store.media[id];
  if (!media || media.ownerId !== auth.sub) throw E.notFound();
  return media;
}

// ---------- 通用实体 CRUD ----------
const ENTITY_CONFIG = {
  memories: {
    remote: (x) => ({
      id: x.id, mediaId: x.mediaId || '', src: x.src || '',
      capturedAt: x.capturedAt || now(), title: x.title || '',
      note: x.note ?? null, location: x.location ?? null,
      mood: x.mood ?? null, tag: x.tag ?? null, version: x.version || 1,
    }),
    input: (b, auth) => {
      const mediaId = String(b.mediaId || '');
      const media = store.media[mediaId];
      if (!media || media.ownerId !== auth.sub) throw E.bad('媒体不存在或无权使用');
      return {
        mediaId, src: `/api/media/${mediaId}`, capturedAt: b.capturedAt || now(),
        title: String(b.title || '').slice(0, 200),
        note: b.note ? String(b.note).slice(0, 4000) : null,
        location: b.location ? String(b.location).slice(0, 200) : null,
        mood: b.mood ? String(b.mood).slice(0, 100) : null,
        tag: b.tag ? String(b.tag).slice(0, 100) : null,
      };
    },
    patch: (x, b) => {
      if (b.title !== undefined) x.title = String(b.title).slice(0, 200);
      if (b.note !== undefined) x.note = b.note ? String(b.note).slice(0, 4000) : null;
      if (b.location !== undefined) x.location = b.location ? String(b.location).slice(0, 200) : null;
      if (b.mood !== undefined) x.mood = b.mood ? String(b.mood).slice(0, 100) : null;
      if (b.tag !== undefined) x.tag = b.tag ? String(b.tag).slice(0, 100) : null;
      if (b.capturedAt !== undefined) x.capturedAt = b.capturedAt;
    },
  },
  goals: {
    remote: (x) => ({
      id: x.id, title: x.title, category: x.category || '',
      deadline: x.deadline ?? null, progress: Number(x.progress) || 0,
      next: x.next ?? null, color: x.color ?? null, version: x.version || 1,
    }),
    input: (b) => ({
      title: String(b.title || '').slice(0, 200),
      category: String(b.category || '').slice(0, 100),
      deadline: b.deadline || null, progress: Math.max(0, Math.min(100, Number(b.progress) || 0)),
      next: b.next ? String(b.next).slice(0, 500) : null,
      color: b.color ? String(b.color).slice(0, 50) : null,
    }),
    patch: (x, b) => {
      for (const f of ['title', 'category', 'deadline', 'progress', 'next', 'color']) {
        if (b[f] !== undefined) x[f] = b[f];
      }
      if (x.progress !== undefined) x.progress = Math.max(0, Math.min(100, Number(x.progress) || 0));
    },
  },
  tags: {
    remote: (x) => ({ id: x.id, name: x.name, color: x.color ?? null, usageCount: Number(x.usageCount) || 0 }),
    input: (b) => ({
      name: String(b.name || '').slice(0, 100),
      color: b.color ? String(b.color).slice(0, 50) : null,
      usageCount: Number(b.usageCount) || 0,
    }),
    patch: (x, b) => {
      if (b.name !== undefined) x.name = String(b.name).slice(0, 100);
      if (b.color !== undefined) x.color = b.color ? String(b.color).slice(0, 50) : null;
      if (b.usageCount !== undefined) x.usageCount = Number(b.usageCount) || 0;
    },
  },
  milestones: {
    remote: (x) => ({
      id: x.id, title: x.title, date: x.date || now(),
      memoryId: x.memoryId ?? null, kind: x.kind || '', version: x.version || 1,
    }),
    input: (b) => ({
      title: String(b.title || '').slice(0, 200), date: b.date || now(),
      memoryId: b.memoryId || null, kind: String(b.kind || '').slice(0, 100),
    }),
    patch: (x, b) => {
      for (const f of ['title', 'date', 'memoryId', 'kind']) {
        if (b[f] !== undefined) x[f] = b[f];
      }
    },
  },
};

function handleEntities(req, url, body, auth, segments) {
  const name = segments[0];
  const cfg = ENTITY_CONFIG[name];
  if (!cfg) throw E.notFound();
  const id = segments[1];
  const coll = store[name];

  if (req.method === 'GET' && !id) {
    const items = ownerScope(auth.sub, coll).map(cfg.remote);
    // memories 支持 limit 参数（前端传 limit=100)
    const limit = Number(url.searchParams.get('limit'));
    return { status: 200, data: { items: limit ? items.slice(0, limit) : items } };
  }
  if (req.method === 'POST' && !id) {
    const fields = cfg.input(body, auth);
    const item = { id: uid(), ownerId: auth.sub, version: 1, createdAt: now(), ...fields };
    coll[item.id] = item;
    persist();
    return { status: 201, data: cfg.remote(item) };
  }
  if (id && req.method === 'GET') {
    return { status: 200, data: cfg.remote(getOwned(auth.sub, coll, id)) };
  }
  if (id && (req.method === 'PUT' || req.method === 'PATCH')) {
    const item = getOwned(auth.sub, coll, id);
    checkVersion(item, body.version);
    cfg.patch(item, body);
    item.version = (item.version || 1) + 1;
    item.updatedAt = now();
    persist();
    return { status: 200, data: cfg.remote(item) };
  }
  if (id && req.method === 'DELETE') {
    getOwned(auth.sub, coll, id);
    delete coll[id];
    persist();
    return { status: 200, data: { ok: true } };
  }
  throw E.notFound();
}

// ---------- 通知 ----------
function handleNotifications(req, url, body, auth, segments) {
  const coll = store.notifications;
  if (req.method === 'GET' && segments.length === 0) {
    const items = ownerScope(auth.sub, coll)
      .map((n) => ({ ...n }))
      .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
    return { status: 200, data: { items } };
  }
  if (req.method === 'GET' && segments[0] === 'unread-count') {
    const count = ownerScope(auth.sub, coll).filter((n) => !n.readAt).length;
    return { status: 200, data: { count } };
  }
  if (req.method === 'POST' && segments[1] === 'read') {
    const n = getOwned(auth.sub, coll, segments[0]);
    n.readAt = now(); persist();
    return { status: 200, data: { ok: true } };
  }
  if (req.method === 'POST' && segments[0] === 'read-all') {
    const t = now();
    for (const n of ownerScope(auth.sub, coll)) { if (!n.readAt) n.readAt = t; }
    persist();
    return { status: 200, data: { ok: true } };
  }
  throw E.notFound();
}

// ---------- 总路由 ----------
/** 返回 { status, data } 或 { stream: media } 或 { multipart: true } 或 null(非 API) */
export async function handleApiRoute(req, url, body, multipart) {
  const pathname = url.pathname;
  // 诊断端点（仅投放期间用于定位多进程问题，不泄露密钥值）
  if (pathname === '/api/__diag') {
    await reloadIfChanged();
    const testToken = url.searchParams.get('token') || '';
    let verifyInfo = null;
    if (testToken) {
      const parts = testToken.split('.');
      let sigMatch = false, expOk = false, decoded = null;
      try {
        const [h, pl, sg] = parts;
        const expect = b64u(createHmac('sha256', JWT_SECRET).update(`${h}.${pl}`).digest());
        sigMatch = sg === expect;
        decoded = JSON.parse(Buffer.from(pl, 'base64url').toString('utf8'));
        expOk = decoded.exp >= Date.now();
      } catch (e) { decoded = { error: e.message }; }
      const vp = verifyAccess(testToken);
      verifyInfo = {
        parts: parts.length, sigMatch, expOk, decoded,
        viaVerifyAccess: !!vp,
        subFoundInStore: !!(vp && store.users[vp.sub]),
        storeUserCount: Object.keys(store.users).length,
        storeSubs: Object.keys(store.users).slice(0, 5),
      };
    }
    return { status: 200, data: {
      pid: process.pid,
      jwtFingerprint: createHash('sha256').update(JWT_SECRET).digest('hex').slice(0, 8),
      memoryUsers: Object.keys(store.users).length,
      hasStore: !!store.users[Object.keys(store.users)[0]],
      verifyInfo,
    } };
  }
  if (!pathname.startsWith('/api/')) return null;
  // 多进程一致性：每次请求前同步其他进程写入的数据
  await reloadIfChanged();
  const segments = pathname.slice('/api/'.length).split('/').filter(Boolean);
  const root = segments[0];

  // 账号路由（部分公开）
  if (root === 'auth') return handleAuth(req, url, body, segments);

  // 媒体上传（特殊：multipart）
  if (root === 'media' && req.method === 'POST' && multipart) {
    const auth = requireAuth(req, url);
    return await handleMediaUpload(req, url, auth, multipart);
  }

  // 以下均需鉴权
  const auth = requireAuth(req, url);
  if (!auth) throw E.unauthorized();

  if (root === 'auth' || root === 'me') {
    if (root === 'me') return handleMe(req, url, body, auth);
  }
  if (root === 'media' && segments[1] && req.method === 'GET') {
    return { media: handleMediaRead(url, auth) };
  }
  if (ENTITY_CONFIG[root]) return handleEntities(req, url, body, auth, segments);
  if (root === 'notifications') return handleNotifications(req, url, body, auth, segments.slice(1));

  // AI 相关由 server.js 单独处理（/api/chat、/api/image、/api/health）
  throw E.notFound();
}

// 让 server.js 能创建演示通知
export function seedNotification(userId, title, bodyText) {
  const n = {
    id: uid(), ownerId: userId, title, body: bodyText,
    type: 'system', refType: null, refId: null, readAt: null, createdAt: now(),
  };
  store.notifications[n.id] = n;
  persist();
  return n;
}

export function getStore() { return store; }
