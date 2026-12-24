import type { MiddlewareHandler } from "hono";
import { err } from "./errors";

/** 简单滑动窗口内存限流（限流本身不属于业务持久化数据）。 */
interface Bucket {
  timestamps: number[];
}

const buckets = new Map<string, Bucket>();

function prune(b: Bucket, windowMs: number, now: number) {
  b.timestamps = b.timestamps.filter((t) => now - t < windowMs);
}

export function rateLimit(opts: {
  key: string; // 静态前缀，如 "login"
  max: number;
  windowMs: number;
}): MiddlewareHandler {
  return async (c, next) => {
    const ip =
      c.req.header("x-forwarded-for")?.split(",")[0]?.trim() ||
      c.req.header("x-real-ip") ||
      "unknown";
    const k = `${opts.key}:${ip}`;
    const now = Date.now();
    let b = buckets.get(k);
    if (!b) {
      b = { timestamps: [] };
      buckets.set(k, b);
    }
    prune(b, opts.windowMs, now);
    if (b.timestamps.length >= opts.max) {
      throw err.rateLimited();
    }
    b.timestamps.push(now);
    // 防止 map 无限增长
    if (buckets.size > 10_000) {
      for (const [bk, bv] of buckets) {
        prune(bv, opts.windowMs, now);
        if (bv.timestamps.length === 0) buckets.delete(bk);
      }
    }
    await next();
  };
}
