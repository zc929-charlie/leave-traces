/**
 * audit-log.ts — 审计日志写入 helper。
 * 用于授权变更、账号删除、导出、设备管理等敏感操作，失败不应阻断主流程时由调用方决定。
 */
import { getDb } from "../queries/connection";
import { auditLogs } from "@db/schema";

export async function writeAudit(input: {
  userId?: string | null;
  action: string;
  result?: "success" | "failure";
  ip?: string;
  requestId?: string;
  details?: Record<string, unknown>;
}) {
  await getDb().insert(auditLogs).values({
    id: crypto.randomUUID(),
    userId: input.userId ?? null,
    action: input.action,
    result: input.result ?? "success",
    ip: input.ip ?? null,
    requestId: input.requestId ?? null,
    details: input.details ?? null,
  });
}
