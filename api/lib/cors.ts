import type { MiddlewareHandler } from "hono";

/** 契约固定 CORS allowlist，不支持通配符。 */
export const ALLOWED_ORIGINS = [
  "https://cvswkma7sfcn4.ok.kimi.link",
  "http://localhost:3000",
  "http://127.0.0.1:3000",
  "http://localhost:7100",
];

const ALLOWED_METHODS = "GET, POST, PUT, DELETE, OPTIONS";
const ALLOWED_HEADERS = "Authorization, Content-Type, Idempotency-Key";

export const apiCors: MiddlewareHandler = async (c, next) => {
  const origin = c.req.header("Origin");
  const allowed = origin && ALLOWED_ORIGINS.includes(origin);

  if (c.req.method === "OPTIONS") {
    if (!allowed) return c.body(null, 403);
    c.header("Access-Control-Allow-Origin", origin!);
    c.header("Vary", "Origin");
    c.header("Access-Control-Allow-Methods", ALLOWED_METHODS);
    c.header("Access-Control-Allow-Headers", ALLOWED_HEADERS);
    c.header("Access-Control-Max-Age", "86400");
    return c.body(null, 204);
  }

  await next();
  if (allowed) {
    c.res.headers.set("Access-Control-Allow-Origin", origin!);
    c.res.headers.set("Vary", "Origin");
  }
};
