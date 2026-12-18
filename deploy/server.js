/**
 * 留迹 · 单端口整合服务（零第三方依赖）
 *
 * 一个服务同时提供：
 *   1. 静态前端（web/ 目录，同源加载，无跨域问题）
 *   2. AI 代理（/health、/api/chat、/api/image）转发智谱 BigModel 免费模型
 *
 * 关键设计：
 *   - 只监听 process.env.PORT，绑定 0.0.0.0（发布平台要求）
 *   - API Key 从服务端读取（config.json 或环境变量），前端 bundle 里没有、访客也拿不到
 *   - 未配置 Key 时明确返回 503，绝不伪装成规则演示
 *   - Key 读取优先级：环境变量 BIGMODEL_API_KEY > 同目录 config.json
 */

import http from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { initApi, handleApiRoute, handleMediaRead } from './api.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WEB_ROOT = path.join(__dirname, 'web');
const PORT = Number(process.env.PORT) || 3000;

const BIGMODEL_BASE = 'https://open.bigmodel.cn/api/paas/v4';
// 免费文本模型降级链：优先 4.7，拥堵/无权限时自动切下一个，都是智谱永久免费模型。
const TEXT_MODEL_FALLBACKS = ['glm-4.7-flash', 'glm-4.5-flash', 'glm-4-flash'];
const DEFAULT_TEXT_MODEL = TEXT_MODEL_FALLBACKS[0];
const DEFAULT_IMAGE_MODEL = 'cogview-3-flash'; // 免费文生图

// ---------- 服务端密钥（前端与访客均不可见） ----------
async function loadApiKey() {
  if (process.env.BIGMODEL_API_KEY?.trim()) return process.env.BIGMODEL_API_KEY.trim();
  try {
    const raw = await readFile(path.join(__dirname, 'config.json'), 'utf8');
    const cfg = JSON.parse(raw);
    return (cfg.BIGMODEL_API_KEY || '').trim();
  } catch {
    return '';
  }
}
const API_KEY = await loadApiKey();

// ---------- 工具函数 ----------
const JSON_HEADERS = { 'Content-Type': 'application/json; charset=utf-8' };

function corsHeaders(req) {
  const origin = req.headers.origin || '';
  return {
    'Access-Control-Allow-Origin': origin || '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
}

function sendJson(res, status, data, extra = {}) {
  res.writeHead(status, { ...JSON_HEADERS, ...extra });
  res.end(JSON.stringify(data));
}

function errorBody(code, message) {
  return { error: { code, message } };
}

function classifyUpstream(status, msg) {
  const lower = String(msg).toLowerCase();
  if (status === 401 || status === 403 || lower.includes('invalid') || lower.includes('unauthorized') || lower.includes('身份验证')) {
    return { code: 'AI_KEY_INVALID', message: '智谱 API Key 无效或已过期，请联系站点管理员', http: 502 };
  }
  if (status === 429 || lower.includes('rate') || lower.includes('concurrent') || lower.includes('limit')) {
    return { code: 'AI_RATE_LIMITED', message: '智谱免费模型调用较频繁，请稍后再试', http: 429 };
  }
  if (status === 400 || lower.includes('sensitive') || lower.includes('moderation')) {
    return { code: 'AI_CONTENT_REJECTED', message: `内容未通过检查：${msg}`.slice(0, 200), http: 400 };
  }
  if (status >= 500) {
    return { code: 'AI_UPSTREAM_ERROR', message: '智谱服务暂时不可用，请稍后重试', http: 502 };
  }
  return { code: 'AI_PROVIDER_ERROR', message: String(msg).slice(0, 200) || '模型调用失败', http: 502 };
}

async function readJsonBody(req, limit = 1024 * 1024) {
  let size = 0;
  const chunks = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) throw new Error('请求体过大');
    chunks.push(chunk);
  }
  if (!chunks.length) return {};
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

/** 解析 multipart/form-data：提取文件二进制与普通字段（零依赖） */
async function readMultipart(req) {
  const contentType = req.headers['content-type'] || '';
  const boundaryMatch = contentType.match(/boundary=(?:"([^"]+)"|([^;]+))/);
  if (!boundaryMatch) throw new Error('缺少 multipart boundary');
  const boundary = boundaryMatch[1] || boundaryMatch[2];
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 14 * 1024 * 1024) throw new Error('上传内容过大');
    chunks.push(chunk);
  }
  const buffer = Buffer.concat(chunks);
  const delim = Buffer.from(`--${boundary}`);
  const fields = {};
  let file = null;
  let pos = 0;
  while ((pos = buffer.indexOf(delim, pos)) !== -1) {
    let partStart = pos + delim.length;
    if (buffer.slice(partStart, partStart + 2).toString() === '--') break;
    // 跳过 CRLF
    if (buffer.slice(partStart, partStart + 2).toString() === '\r\n') partStart += 2;
    const headerEnd = buffer.indexOf('\r\n\r\n', partStart);
    if (headerEnd === -1) break;
    const headerText = buffer.slice(partStart, headerEnd).toString('utf8');
    const bodyStart = headerEnd + 4;
    const nextDelim = buffer.indexOf(delim, bodyStart);
    const bodyEnd = nextDelim === -1 ? buffer.length : nextDelim - 2; // 去掉尾部 CRLF
    const nameMatch = headerText.match(/name="([^"]+)"/);
    const filenameMatch = headerText.match(/filename="([^"]*)"/);
    const fieldName = nameMatch ? nameMatch[1] : '';
    if (filenameMatch && filenameMatch[1]) {
      file = { field: fieldName, filename: filenameMatch[1], data: buffer.slice(bodyStart, bodyEnd) };
    } else if (fieldName) {
      fields[fieldName] = buffer.slice(bodyStart, bodyEnd).toString('utf8');
    }
    pos = bodyEnd;
  }
  return { fields, file };
}

async function callBigModel(endpoint, payload) {
  const res = await fetch(`${BIGMODEL_BASE}${endpoint}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${API_KEY}`,
    },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(60000),
  });
  const text = await res.text();
  let data = {};
  try { data = text ? JSON.parse(text) : {}; } catch { /* 非 JSON 错误页 */ }
  if (!res.ok) {
    throw Object.assign(new Error(data?.error?.message || `HTTP ${res.status}`), {
      status: res.status,
      providerCode: String(data?.error?.code ?? ''),
    });
  }
  return data;
}

function dataErrorCode(err) {
  return err?.providerCode || '';
}

// ---------- 静态文件服务 ----------
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
};

async function serveStatic(req, res, pathname) {
  // 解码 + 规范化，防路径穿越
  let decoded;
  try { decoded = decodeURIComponent(pathname); } catch { decoded = pathname; }
  const clean = path.normalize(decoded).replace(/^(\.\.[/\\])+/, '');
  let filePath = path.join(WEB_ROOT, clean);
  if (!filePath.startsWith(WEB_ROOT)) {
    res.writeHead(403); res.end('Forbidden'); return;
  }

  try {
    let info = await stat(filePath);
    if (info.isDirectory()) filePath = path.join(filePath, 'index.html');
    const body = await readFile(filePath);
    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      // Service Worker 必须_no-cache 才可靠更新；其余静态资源可缓存
      'Cache-Control': ext === '.html' || filePath.endsWith('sw.js') ? 'no-cache' : 'public, max-age=3600',
    });
    res.end(body);
  } catch {
    // SPA 回退：无扩展名的路径返回 index.html
    if (!path.extname(filePath)) {
      try {
        const body = await readFile(path.join(WEB_ROOT, 'index.html'));
        res.writeHead(200, { 'Content-Type': MIME['.html'], 'Cache-Control': 'no-cache' });
        res.end(body);
        return;
      } catch { /* fallthrough */ }
    }
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('404 Not Found');
  }
}

// ---------- 路由 ----------
async function handleApi(req, res, url, cors) {
  const pathname = url.pathname;

  // 健康检查：只报告配置状态，绝不泄露 Key 值
  if (pathname === '/health' || pathname === '/api/health' || pathname === '/api/status') {
    sendJson(res, 200, {
      ok: true,
      provider: 'bigmodel',
      configured: !!API_KEY,
      textModel: DEFAULT_TEXT_MODEL,
      imageModel: DEFAULT_IMAGE_MODEL,
    }, cors);
    return;
  }

  if (req.method === 'OPTIONS') {
    res.writeHead(204, cors); res.end(); return;
  }

  if (req.method !== 'POST') {
    sendJson(res, 405, errorBody('METHOD_NOT_ALLOWED', '仅支持 GET /health 与 POST /api/*'), cors);
    return;
  }

  if (!API_KEY) {
    sendJson(res, 503, errorBody('AI_NOT_CONFIGURED', 'AI 服务尚未配置：服务端缺少 BIGMODEL_API_KEY'), cors);
    return;
  }

  let body;
  try { body = await readJsonBody(req); }
  catch { sendJson(res, 400, errorBody('BAD_REQUEST', '请求体不是合法 JSON'), cors); return; }

  try {
    if (pathname === '/api/chat') {
      const rawMessages = Array.isArray(body.messages) ? body.messages : [];
      const messages = rawMessages
        .filter((m) => m && typeof m.content === 'string' && ['system', 'user', 'assistant'].includes(m.role))
        .map((m) => ({ role: m.role, content: m.content.slice(0, 12000) }))
        .slice(-30); // 控制上下文长度
      if (!messages.length) { sendJson(res, 400, errorBody('BAD_REQUEST', 'messages 不能为空'), cors); return; }

      // 依次尝试免费模型；拥堵(1305/429)、无权限(1220)等可恢复错误自动降级到下一个
      let lastErr = null;
      let usedModel = DEFAULT_TEXT_MODEL;
      for (const model of TEXT_MODEL_FALLBACKS) {
        usedModel = model;
        try {
          const data = await callBigModel('/chat/completions', {
            model,
            messages,
            stream: false,
            thinking: { type: 'disabled' },
          });
          const msg = data?.choices?.[0]?.message ?? {};
          // 部分 Flash 模型把正文放在 reasoning_content / content 二选一
          const reply = (typeof msg.content === 'string' && msg.content.trim())
            ? msg.content
            : (typeof msg.reasoning_content === 'string' ? msg.reasoning_content : '');
          if (!reply || !reply.trim()) throw new Error('模型返回内容为空');
          sendJson(res, 200, { reply, model, provider: 'bigmodel' }, cors);
          return;
        } catch (e) {
          lastErr = e;
          const code = String(dataErrorCode(e));
          const status = e.status ?? 0;
          const recoverable = status === 429 || status >= 500 || ['1305', '1220', '1300'].includes(code)
            || /访问量过大|稍后|限流|rate|busy|无权/.test(String(e.message));
          if (!recoverable) break;
          // 可恢复错误 → 尝试下一个模型
          continue;
        }
      }
      const classified = classifyUpstream(lastErr?.status ?? 502, lastErr?.message ?? '所有免费模型均不可用');
      sendJson(res, classified.http, errorBody(classified.code, classified.message), cors);
      return;
    }

    if (pathname === '/api/image') {
      const prompt = typeof body.prompt === 'string' ? body.prompt.trim().slice(0, 1000) : '';
      if (!prompt) { sendJson(res, 400, errorBody('BAD_REQUEST', 'prompt 不能为空'), cors); return; }
      const allowed = ['1024x1024', '768x1344', '864x1152', '1344x768', '1152x864', '1440x720', '720x1440'];
      const size = allowed.includes(String(body.size)) ? String(body.size) : '1024x1024';
      const data = await callBigModel('/images/generations', {
        model: DEFAULT_IMAGE_MODEL, prompt, n: 1, size,
      });
      const url = data?.data?.[0]?.url;
      if (!url) throw new Error('图像生成未返回图片地址');
      sendJson(res, 200, {
        url, model: DEFAULT_IMAGE_MODEL, provider: 'bigmodel',
        expiresHint: '图片链接约 30 天后失效，请及时保存',
      }, cors);
      return;
    }

    sendJson(res, 404, errorBody('NOT_FOUND', '未知接口'), cors);
  } catch (e) {
    const classified = classifyUpstream(e.status ?? 502, e.message ?? '模型调用失败');
    sendJson(res, classified.http, errorBody(classified.code, classified.message), cors);
  }
}

// ---------- 账号/数据 API 分发 ----------
async function handleDataApi(req, res, url, cors) {
  const pathname = url.pathname;
  const isUpload = pathname === '/api/media' && req.method === 'POST';
  let multipart = null;
  let body = {};

  try {
    if (isUpload) {
      multipart = await readMultipart(req);
    } else if (req.method === 'POST' || req.method === 'PUT' || req.method === 'PATCH') {
      body = await readJsonBody(req);
    }
    const result = await handleApiRoute(req, url, body, multipart);
    if (!result) { sendJson(res, 404, errorBody('NOT_FOUND', '未知接口'), cors); return; }

    // 媒体文件读取：返回二进制
    if (result.media) {
      const full = path.join(__dirname, 'data', 'media', result.media.filename);
      const buf = await readFile(full);
      res.writeHead(200, {
        'Content-Type': result.media.mime || 'application/octet-stream',
        'Cache-Control': 'private, max-age=3600',
      });
      res.end(buf);
      return;
    }
    sendJson(res, result.status || 200, result.data, cors);
  } catch (e) {
    const status = e.status || 500;
    const code = e.code || 'INTERNAL_ERROR';
    sendJson(res, status, errorBody(code, e.message || '服务内部错误'), cors);
  }
}

// ---------- 主服务 ----------
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
  const cors = corsHeaders(req);
  const p = url.pathname;

  try {
    // 预检
    if (req.method === 'OPTIONS') { res.writeHead(204, cors); res.end(); return; }

    // AI 端点（保持原有逻辑）
    if (p === '/health' || p === '/api/health' || p === '/api/status' || p === '/api/chat' || p === '/api/image') {
      await handleApi(req, res, url, cors);
      return;
    }

    // 账号与数据 API
    if (p.startsWith('/api/')) {
      await handleDataApi(req, res, url, cors);
      return;
    }

    // 静态页面
    if (req.method === 'GET' || req.method === 'HEAD') {
      await serveStatic(req, res, p);
    } else {
      res.writeHead(405); res.end('Method Not Allowed');
    }
  } catch (err) {
    console.error('[server] error:', err);
    if (!res.headersSent) sendJson(res, 500, errorBody('INTERNAL_ERROR', '服务内部错误'), cors);
    else res.end();
  }
});

await initApi();
server.listen(PORT, '0.0.0.0', () => {
  console.log(`[liuji] server running on 0.0.0.0:${PORT}`);
  console.log(`[liuji] AI key configured: ${API_KEY ? 'yes' : 'no'}`);
  console.log(`[liuji] data dir ready (accounts + persistence)`);
});
