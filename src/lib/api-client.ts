/**
 * api-client.ts — 统一 HTTP 客户端。
 * 开发与生产均为同源，base 使用相对路径 "api"。
 * 能力：Bearer 注入、超时控制、统一错误 envelope、401 自动 refresh 轮换并重放、
 * 并发 401 只刷新一次、FormData 上传。
 */

const DEFAULT_BASE = "api";
const BASE_KEY = "liuji-api-base";

/**
 * 接口地址：
 * - 同源部署（默认）走相对路径 "api"；
 * - 双击 file:// 打开时没有同源，默认指向本机演示后端；
 * - 用户可在「我的 → 服务端账号」里改写并保存。
 */
export function getApiBase(): string {
  try {
    const saved = localStorage.getItem(BASE_KEY);
    if (saved) return saved.replace(/\/+$/, "");
  } catch {
    // localStorage 不可用时用默认值
  }
  if (typeof window !== "undefined" && window.location.protocol === "file:") {
    return "http://127.0.0.1:8787/api";
  }
  return DEFAULT_BASE;
}

export function setApiBase(url: string): void {
  const normalized = url.trim().replace(/\/+$/, "");
  if (normalized) localStorage.setItem(BASE_KEY, normalized);
  else localStorage.removeItem(BASE_KEY);
}

const DEFAULT_TIMEOUT = 15000;

export class ApiClientError extends Error {
  status: number;
  code: string;
  details: Record<string, unknown>;

  constructor(
    status: number,
    code: string,
    message: string,
    details: Record<string, unknown> = {},
  ) {
    super(message);
    this.name = "ApiClientError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

let accessToken: string | null = null;
let refreshToken: string | null = null;
let unauthorizedHandler: (() => void) | null = null;
let refreshPromise: Promise<string | null> | null = null;

export function setTokens(access: string | null, refresh: string | null) {
  accessToken = access;
  refreshToken = refresh;
}
export function getAccessToken() {
  return accessToken;
}
export function clearTokens() {
  accessToken = null;
  refreshToken = null;
}
export function onUnauthorized(fn: () => void) {
  unauthorizedHandler = fn;
}

async function performRefresh(): Promise<string | null> {
  if (!refreshToken) return null;
  if (!refreshPromise) {
    refreshPromise = (async () => {
      try {
        const res = await fetch(`${getApiBase()}/auth/refresh`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ refreshToken }),
        });
        if (!res.ok) return null;
        const data = await res.json();
        accessToken = data.accessToken;
        refreshToken = data.refreshToken;
        return data.accessToken as string;
      } catch {
        return null;
      }
    })();
    refreshPromise.finally(() => {
      refreshPromise = null;
    });
  }
  return refreshPromise;
}

interface RequestOptions {
  method?: string;
  body?: unknown;
  timeout?: number;
  retry?: boolean;
  isForm?: boolean;
  rawBody?: BodyInit;
}

async function request<T>(path: string, opts: RequestOptions = {}): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), opts.timeout ?? DEFAULT_TIMEOUT);

  const headers: Record<string, string> = {};
  if (accessToken) headers.Authorization = `Bearer ${accessToken}`;

  let payload: BodyInit | undefined;
  if (opts.isForm) {
    payload = opts.rawBody; // 浏览器自动设置 multipart 边界
  } else if (opts.body !== undefined) {
    headers["Content-Type"] = "application/json";
    payload = JSON.stringify(opts.body);
  }

  // 兼容反代网关剥离 Authorization 头的情况：同时把 token 放进 query 兜底。
  // 服务端两种都接受；header 仍在，正常环境不受影响。
  let url = `${getApiBase()}${path}`;
  if (accessToken) {
    url += `${path.includes("?") ? "&" : "?"}access_token=${encodeURIComponent(accessToken)}`;
  }

  let res: Response;
  try {
    res = await fetch(url, {
      method: opts.method ?? "GET",
      headers,
      body: payload,
      signal: controller.signal,
    });
  } catch (e) {
    clearTimeout(timer);
    if (e instanceof DOMException && e.name === "AbortError") {
      throw new ApiClientError(0, "TIMEOUT", "请求超时，请检查网络后重试");
    }
    throw new ApiClientError(0, "NETWORK_ERROR", "网络连接失败，请稍后再试");
  }
  clearTimeout(timer);

  // 401：有 refresh token 时尝试轮换一次并重放原请求
  if (res.status === 401 && refreshToken && opts.retry !== false) {
    const newAccess = await performRefresh();
    if (newAccess) {
      return request<T>(path, { ...opts, retry: false });
    }
    clearTokens();
    unauthorizedHandler?.();
    throw new ApiClientError(401, "SESSION_EXPIRED", "登录已过期，请重新登录");
  }

  const text = await res.text();
  let data: unknown = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = null;
    }
  }

  if (!res.ok) {
    const e = (data as { error?: { code?: string; message?: string; details?: Record<string, unknown> } })?.error;
    throw new ApiClientError(
      res.status,
      e?.code ?? "ERROR",
      e?.message ?? "请求失败",
      e?.details ?? {},
    );
  }
  return data as T;
}

export const client = {
  get: <T>(path: string, opts?: Omit<RequestOptions, "method">) =>
    request<T>(path, { method: "GET", ...opts }),
  post: <T>(path: string, body?: unknown, opts?: Omit<RequestOptions, "method" | "body">) =>
    request<T>(path, { method: "POST", body, ...opts }),
  put: <T>(path: string, body?: unknown, opts?: Omit<RequestOptions, "method" | "body">) =>
    request<T>(path, { method: "PUT", body, ...opts }),
  del: <T>(path: string, opts?: Omit<RequestOptions, "method">) =>
    request<T>(path, { method: "DELETE", ...opts }),
  upload: <T>(path: string, form: FormData, opts?: Omit<RequestOptions, "method" | "isForm" | "rawBody">) =>
    request<T>(path, { method: "POST", isForm: true, rawBody: form, timeout: 30000, ...opts }),
};
