import { Hono } from "hono";
import { eq, and, desc } from "drizzle-orm";
import { requireAuth, authUser } from "../lib/authn";
import { getDb } from "../queries/connection";
import { auditLogs } from "@db/schema";

export const auditRoutes = new Hono();

function auditJson(a: typeof auditLogs.$inferSelect) {
  return {
    id: a.id,
    userId: a.userId,
    action: a.action,
    result: a.result,
    ip: a.ip,
    requestId: a.requestId,
    details: a.details,
    createdAt: a.createdAt.toISOString(),
  };
}

auditRoutes.get("/audit-logs", requireAuth, async (c) => {
  const me = authUser(c);
  const action = c.req.query("action");
  const userIdFilter = c.req.query("userId");
  const limit = Math.min(Number(c.req.query("limit") ?? 50) || 50, 200);
  const db = getDb();

  // 校方管理员可看全部，其余角色只能看自己的
  const scopeUserId = me.role === "school_admin" ? userIdFilter ?? null : me.id;

  const conditions = [];
  if (scopeUserId) conditions.push(eq(auditLogs.userId, scopeUserId));
  if (action) conditions.push(eq(auditLogs.action, action));

  const rows = await db
    .select()
    .from(auditLogs)
    .where(conditions.length ? and(...conditions) : undefined)
    .orderBy(desc(auditLogs.createdAt))
    .limit(limit);
  return c.json({ items: rows.map(auditJson) });
});
