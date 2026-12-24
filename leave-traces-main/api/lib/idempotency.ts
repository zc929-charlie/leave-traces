import { createHash } from "node:crypto";
import { and, eq } from "drizzle-orm";
import type { Context } from "hono";
import { getDb } from "../queries/connection";
import { idempotencyKeys } from "@db/schema";
import { err } from "./errors";

function hashRequest(endpoint: string, body: unknown): string {
  return createHash("sha256")
    .update(endpoint + "|" + JSON.stringify(body ?? null))
    .digest("hex");
}

/**
 * Idempotency-Key 执行包装：
 * - 无 Idempotency-Key 头 → 直接执行。
 * - 同用户 + 同 key + 同请求 → 返回首次结果（不重复执行）。
 * - 同 key 不同请求 → 409 IDEMPOTENCY_CONFLICT。
 */
export async function withIdempotency<T>(
  c: Context,
  userId: string,
  body: unknown,
  fn: () => Promise<{ status: number; payload: T }>,
): Promise<{ status: number; payload: T; replayed: boolean }> {
  const key = c.req.header("Idempotency-Key");
  if (!key) {
    const r = await fn();
    return { ...r, replayed: false };
  }
  if (key.length > 255) throw err.validation("Idempotency-Key 过长");

  const db = getDb();
  const endpoint = `${c.req.method} ${c.req.path}`;
  const requestHash = hashRequest(endpoint, body);
  const existing = await db.query.idempotencyKeys.findFirst({
    where: and(eq(idempotencyKeys.userId, userId), eq(idempotencyKeys.ikey, key)),
  });
  if (existing) {
    if (existing.requestHash !== requestHash) {
      throw err.conflict(
        "IDEMPOTENCY_CONFLICT",
        "同一 Idempotency-Key 提交了不同的请求",
      );
    }
    return {
      status: existing.statusCode,
      payload: JSON.parse(existing.responseJson) as T,
      replayed: true,
    };
  }

  const result = await fn();
  try {
    await db.insert(idempotencyKeys).values({
      id: crypto.randomUUID(),
      userId,
      ikey: key,
      requestHash,
      endpoint,
      statusCode: result.status,
      responseJson: JSON.stringify(result.payload),
    });
  } catch {
    // 并发同 key 撞唯一索引：读取已落库的首个结果返回
    const first = await db.query.idempotencyKeys.findFirst({
      where: and(eq(idempotencyKeys.userId, userId), eq(idempotencyKeys.ikey, key)),
    });
    if (first && first.requestHash === requestHash) {
      return {
        status: first.statusCode,
        payload: JSON.parse(first.responseJson) as T,
        replayed: true,
      };
    }
    throw err.conflict("IDEMPOTENCY_CONFLICT", "同一 Idempotency-Key 提交了不同的请求");
  }
  return { ...result, replayed: false };
}
