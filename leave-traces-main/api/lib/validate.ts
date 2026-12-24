import type { Context } from "hono";
import { z } from "zod";
import { err, ApiError } from "./errors";

/** JSON body 上限 1 MB（上传走 multipart 独立限制）。 */
const JSON_MAX_BYTES = 1024 * 1024;

/** 解析并校验 JSON body；非法 JSON → 400，schema 不符 → 422，超限 → 413。 */
export async function parseBody<S extends z.ZodType>(
  c: Context,
  schema: S,
): Promise<z.output<S>> {
  const len = Number(c.req.header("Content-Length") ?? 0);
  if (Number.isFinite(len) && len > JSON_MAX_BYTES) {
    throw new ApiError(413, "PAYLOAD_TOO_LARGE", "请求体过大");
  }
  let raw: unknown;
  try {
    raw = await c.req.json();
  } catch {
    throw err.validation("请求体不是合法 JSON", {}, 400);
  }
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    const details: Record<string, string> = {};
    for (const issue of parsed.error.issues) {
      details[issue.path.join(".") || "(root)"] = issue.message;
    }
    throw err.validation("请求参数不符合要求", details);
  }
  return parsed.data as z.output<S>;
}

export function getParam(c: Context, name: string): string {
  const v = c.req.param(name);
  if (!v) throw err.validation(`缺少路径参数 ${name}`);
  return v;
}
