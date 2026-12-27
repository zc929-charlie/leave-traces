/**
 * ai-client.ts — 前端 AI 服务客户端
 *
 * 部署形态：前端与 AI 代理由同一个零依赖 Node 服务提供（同源）。
 * - 默认代理地址为空 → 请求走同源相对路径（/api/chat、/api/image、/health）。
 * - 用户在「我的 → AI 服务设置」填写的 Cloudflare Worker 地址 / 构建时注入的
 *   VITE_AI_PROXY_URL 仍可覆盖，用于把前端单独部署到 GitHub Pages 的场景。
 *
 * 关键约定：
 * - 这里不存、也不发送任何 API Key。Key 只存在于服务端。
 * - 服务端未配置 Key 时，/health 会返回 configured:false，页面显示「未配置」，
 *   绝不静默退回规则演示来冒充真实 AI。
 */

import { getAccessToken } from './api-client'

const STORAGE_KEY = "liuji-ai-proxy-url";

export type AiStatus = {
  ok: boolean;
  provider: string;
  configured: boolean;
  guideModel?: string;
  textModel: string;
  imageModel: string;
  reason?: string;
};

export type ChatTurn = { role: "user" | "assistant" | "system"; content: string };

export class AiClientError extends Error {
  code: string;
  status: number;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = "AiClientError";
    this.status = status;
    this.code = code;
  }
}

/** 读取用户填写的代理地址；构建时环境变量作为兜底；双击打开时默认本机演示后端 */
export function getProxyUrl(): string {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved) return saved.replace(/\/+$/, "");
  } catch {
    // localStorage 不可用（隐私模式等）
  }
  const builtIn = (import.meta.env.VITE_AI_PROXY_URL as string | undefined)?.trim();
  if (builtIn) return builtIn.replace(/\/+$/, "");
  if (typeof window !== "undefined" && window.location.protocol === "file:") {
    return "http://127.0.0.1:8787";
  }
  return "";
}

export function setProxyUrl(url: string): void {
  const normalized = url.trim().replace(/\/+$/, "");
  if (normalized) localStorage.setItem(STORAGE_KEY, normalized);
  else localStorage.removeItem(STORAGE_KEY);
  window.dispatchEvent(new Event("liuji-proxy-change"));
}

export function isAiConfigured(): boolean {
  if (getProxyUrl()) return true;
  // 同源部署（http/https）由本机演示服务代理；file:// 已回退到本机地址
  return typeof window !== "undefined" && window.location.protocol.startsWith("http");
}

async function request<T>(path: string, body?: unknown, timeoutMs = 70000): Promise<T> {
  // base 为空表示同源部署：直接请求相对路径。填写了 Worker 地址则走绝对地址。
  if (!isAiConfigured()) throw new AiClientError(0, 'AI_NOT_CONFIGURED', '请先配置 AI 代理地址');
  const base = getProxyUrl();
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    const token = !base || new URL(base, location.href).origin===location.origin ? getAccessToken() : null;
    const res = await fetch(`${base}${path}`, {
      method: body === undefined ? "GET" : "POST",
      headers: {
        ...(body === undefined ? {} : { "Content-Type": "application/json" }),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: controller.signal,
    });
    const text = await res.text();
    let data: Record<string, unknown> = {};
    try {
      data = text ? JSON.parse(text) : {};
    } catch {
      throw new AiClientError(res.status, "BAD_RESPONSE", "AI 服务返回了无法解析的内容");
    }
    if (!res.ok) {
      const e = data.error as { code?: string; message?: string } | undefined;
      throw new AiClientError(res.status, e?.code ?? "AI_ERROR", e?.message ?? "AI 服务请求失败");
    }
    return data as T;
  } catch (e) {
    if (e instanceof AiClientError) throw e;
    if (e instanceof DOMException && e.name === "AbortError") {
      throw new AiClientError(0, "TIMEOUT", "AI 服务响应超时，请稍后重试");
    }
    throw new AiClientError(0, "NETWORK_ERROR", "无法连接 AI 服务，请检查地址是否正确或网络是否通畅");
  } finally {
    window.clearTimeout(timer);
  }
}

/** 探测 AI 服务是否可用（用于界面显示状态，不泄露密钥） */
export async function checkAiStatus(): Promise<AiStatus> {
  try {
    const data = await request<Record<string, unknown>>(getProxyUrl() ? "/health" : "/api/health", undefined, 10000);
    return {
      ok: true,
      guideModel: !getProxyUrl() && data.service==="liuji-demo-server" ? String(data.guideModel??"") : "",
      provider: String(data.provider ?? "unknown"),
      configured: data.configured === true,
      textModel: String(data.textModel ?? ""),
      imageModel: String(data.imageModel ?? ""),
    };
  } catch (e) {
    const err = e as AiClientError;
    return {
      ok: false,
      provider: "none",
      configured: false,
      textModel: "",
      imageModel: "",
      reason: err.code === "AI_NOT_CONFIGURED" ? "未设置 AI 服务地址" : err.message,
    };
  }
}

/** 真实大模型对话。系统提示词由前端基于本人记忆/目标组装（harness 层） */
export async function chatWithAi(messages: ChatTurn[]): Promise<{ reply: string; model: string; provider: string }> {
  const data = await request<Record<string, unknown>>("/api/chat", { messages });
  if (typeof data.reply !== 'string' || !data.reply.trim()) throw new AiClientError(502,'EMPTY_REPLY','模型未返回文本');
  return {
    reply: String(data.reply),
    model: String(data.model ?? ""),
    provider: String(data.provider ?? ""),
  };
}

/** 真实图像生成（如果当时 · 虚构重绘） */
export async function generateImage(
  prompt: string,
  size = "1024x1024",
): Promise<{ url: string; model: string; provider: string; expiresHint: string }> {
  const data = await request<Record<string, unknown>>(
    "/api/image",
    { prompt, size },
    90000,
  );
  return {
    url: String(data.url ?? ""),
    model: String(data.model ?? ""),
    provider: String(data.provider ?? ""),
    expiresHint: String(data.expiresHint ?? "图片链接可能有时效，请及时保存"),
  };
}
