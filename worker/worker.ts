/**
 * 留迹 · 免费 AI 代理（Cloudflare Workers）
 *
 * 职责：
 * 1. 后端持有智谱 BigModel API Key（环境变量），前端永远看不到；
 * 2. 补齐 CORS 头，解决浏览器跨域预检；
 * 3. 文本对话（/api/chat）与文生图（/api/image）转发到智谱免费模型；
 * 4. 未配置 Key 时明确返回 503，绝不伪装成演示结果。
 *
 * 计费：Cloudflare Workers 免费层 + 智谱 Flash 系列永久免费。
 */

interface Env {
  BIGMODEL_API_KEY?: string;
  ALLOWED_ORIGIN?: string;
  TEXT_MODEL?: string;
  IMAGE_MODEL?: string;
  ENABLE_THINKING?: string;
}

const BIGMODEL_BASE = "https://open.bigmodel.cn/api/paas/v4";
const DEFAULT_TEXT_MODEL = "glm-4.7-flash"; // 200K 上下文，永久免费
const DEFAULT_IMAGE_MODEL = "cogview-3-flash"; // 免费文生图

const JSON_HEADERS = { "Content-Type": "application/json; charset=utf-8" };

type ChatMsg = { role: "system" | "user" | "assistant"; content: string };

function corsHeaders(req: Request, env: Env): Record<string, string> {
  const origin = req.headers.get("Origin") ?? "";
  const allow = env.ALLOWED_ORIGIN?.trim();
  // 未设置白名单时回显来源（公开 Demo 方便）；设置后仅放行指定来源
  const allowOrigin = allow ? allow : origin || "*";
  return {
    "Access-Control-Allow-Origin": allowOrigin,
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
    "Access-Control-Max-Age": "86400",
    "Vary": "Origin",
  };
}

function json(data: unknown, status: number, cors: Record<string, string>): Response {
  return new Response(JSON.stringify(data), { status, headers: { ...JSON_HEADERS, ...cors } });
}

function errorBody(code: string, message: string) {
  return { error: { code, message } };
}

/** 把智谱上游错误归类成稳定的业务码，前端据此显示明确状态 */
function classifyUpstream(status: number, msg: string): { code: string; message: string; http: number } {
  const lower = msg.toLowerCase();
  if (status === 401 || status === 403 || lower.includes("invalid") || lower.includes("unauthorized")) {
    return { code: "AI_KEY_INVALID", message: "智谱 API Key 无效或已过期，请检查 Worker 密钥配置", http: 502 };
  }
  if (status === 429 || lower.includes("rate") || lower.includes("concurrent") || lower.includes("limit")) {
    return { code: "AI_RATE_LIMITED", message: "智谱免费模型调用较频繁，请稍后再试（免费版并发有限）", http: 429 };
  }
  if (status === 400 || lower.includes("prompt") || lower.includes("sensitive") || lower.includes("moderation")) {
    return { code: "AI_CONTENT_REJECTED", message: `内容未通过检查：${msg}`.slice(0, 200), http: 400 };
  }
  if (status >= 500) {
    return { code: "AI_UPSTREAM_ERROR", message: "智谱服务暂时不可用，请稍后重试", http: 502 };
  }
  return { code: "AI_PROVIDER_ERROR", message: msg.slice(0, 200) || "模型调用失败", http: 502 };
}

function apiKeyConfigured(env: Env): boolean {
  return !!(env.BIGMODEL_API_KEY && env.BIGMODEL_API_KEY.trim());
}

async function callChat(env: Env, messages: ChatMsg[]): Promise<string> {
  const model = env.TEXT_MODEL?.trim() || DEFAULT_TEXT_MODEL;
  const enableThinking = env.ENABLE_THINKING === "true";
  const res = await fetch(`${BIGMODEL_BASE}/chat/completions`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${env.BIGMODEL_API_KEY!.trim()}`,
    },
    body: JSON.stringify({
      model,
      messages,
      stream: false,
      // Flash 默认关闭深度思考，响应更快；需要时可用 ENABLE_THINKING=true 打开
      thinking: { type: enableThinking ? "enabled" : "disabled" },
    }),
    signal: AbortSignal.timeout(60_000),
  });
  const text = await res.text();
  let data: { choices?: Array<{ message?: { content?: string } }>; error?: { message?: string } } = {};
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    // 下游返回非 JSON（网关错误页）
  }
  if (!res.ok) {
    throw Object.assign(new Error(data?.error?.message || `HTTP ${res.status}`), { status: res.status });
  }
  const reply = data?.choices?.[0]?.message?.content;
  if (!reply || typeof reply !== "string") {
    throw Object.assign(new Error("模型返回内容为空"), { status: 502 });
  }
  return reply;
}

async function callImage(env: Env, prompt: string, size: string): Promise<string> {
  const model = env.IMAGE_MODEL?.trim() || DEFAULT_IMAGE_MODEL;
  const res = await fetch(`${BIGMODEL_BASE}/images/generations`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${env.BIGMODEL_API_KEY!.trim()}`,
    },
    body: JSON.stringify({ model, prompt, n: 1, size }),
    signal: AbortSignal.timeout(60_000),
  });
  const text = await res.text();
  let data: { data?: Array<{ url?: string }>; error?: { message?: string } } = {};
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    // ignore
  }
  if (!res.ok) {
    throw Object.assign(new Error(data?.error?.message || `HTTP ${res.status}`), { status: res.status });
  }
  const url = data?.data?.[0]?.url;
  if (!url) throw Object.assign(new Error("图像生成未返回图片地址"), { status: 502 });
  return url;
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const cors = corsHeaders(req, env);
    const url = new URL(req.url);

    if (req.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: cors });
    }

    // 健康检查：只报告配置状态，不泄露任何值
    if (url.pathname === "/health" || url.pathname === "/api/health") {
      return json(
        {
          ok: true,
          provider: "bigmodel",
          configured: apiKeyConfigured(env),
          textModel: env.TEXT_MODEL?.trim() || DEFAULT_TEXT_MODEL,
          imageModel: env.IMAGE_MODEL?.trim() || DEFAULT_IMAGE_MODEL,
        },
        200,
        cors,
      );
    }

    if (req.method !== "POST") {
      return json(errorBody("METHOD_NOT_ALLOWED", "仅支持 GET /health 与 POST /api/*"), 405, cors);
    }

    if (!apiKeyConfigured(env)) {
      return json(
        errorBody("AI_NOT_CONFIGURED", "AI 服务尚未配置：请先在 Worker 设置 BIGMODEL_API_KEY 密钥"),
        503,
        cors,
      );
    }

    let body: Record<string, unknown>;
    try {
      body = await req.json();
    } catch {
      return json(errorBody("BAD_REQUEST", "请求体不是合法 JSON"), 400, cors);
    }

    try {
      if (url.pathname === "/api/chat") {
        const rawMessages = Array.isArray(body.messages) ? (body.messages as ChatMsg[]) : [];
        const messages = rawMessages
          .filter((m) => m && typeof m.content === "string" && ["system", "user", "assistant"].includes(m.role))
          .map((m) => ({ role: m.role, content: m.content.slice(0, 12000) } as ChatMsg))
          .slice(-30); // 控制上下文长度，避免超出免费模型限额
        if (!messages.length) {
          return json(errorBody("BAD_REQUEST", "messages 不能为空"), 400, cors);
        }
        const reply = await callChat(env, messages);
        return json(
          {
            reply,
            model: env.TEXT_MODEL?.trim() || DEFAULT_TEXT_MODEL,
            provider: "bigmodel",
          },
          200,
          cors,
        );
      }

      if (url.pathname === "/api/image") {
        const prompt = typeof body.prompt === "string" ? body.prompt.trim().slice(0, 1000) : "";
        if (!prompt) return json(errorBody("BAD_REQUEST", "prompt 不能为空"), 400, cors);
        const allowedSizes = ["1024x1024", "768x1344", "864x1152", "1344x768", "1152x864", "1440x720", "720x1440"];
        const size = allowedSizes.includes(String(body.size)) ? String(body.size) : "1024x1024";
        const imageUrl = await callImage(env, prompt, size);
        return json(
          {
            url: imageUrl,
            model: env.IMAGE_MODEL?.trim() || DEFAULT_IMAGE_MODEL,
            provider: "bigmodel",
            // 智谱免费生图 URL 约 30 天有效，前端需明确提示
            expiresHint: "图片链接约 30 天后失效，请及时保存",
          },
          200,
          cors,
        );
      }

      return json(errorBody("NOT_FOUND", "未知接口"), 404, cors);
    } catch (e) {
      const err = e as Error & { status?: number };
      const classified = classifyUpstream(err.status ?? 502, err.message ?? "模型调用失败");
      return json(errorBody(classified.code, classified.message), classified.http, cors);
    }
  },
};
