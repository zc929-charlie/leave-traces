import { Hono } from "hono";
import { eq, and, desc, isNull } from "drizzle-orm";
import { requireAuth, authUser } from "../lib/authn";
import { err } from "../lib/errors";
import { getDb } from "../queries/connection";
import { notifications } from "@db/schema";

export const notificationRoutes = new Hono();

function notificationJson(n: typeof notifications.$inferSelect) {
  return {
    id: n.id,
    type: n.type,
    title: n.title,
    body: n.body,
    refType: n.refType,
    refId: n.refId,
    readAt: n.readAt ? n.readAt.toISOString() : null,
    createdAt: n.createdAt.toISOString(),
  };
}

notificationRoutes.get("/notifications", requireAuth, async (c) => {
  const me = authUser(c);
  const unreadOnly = c.req.query("unreadOnly") === "1";
  const db = getDb();
  const rows = await db
    .select()
    .from(notifications)
    .where(
      unreadOnly
        ? and(eq(notifications.userId, me.id), isNull(notifications.readAt))
        : eq(notifications.userId, me.id),
    )
    .orderBy(desc(notifications.createdAt))
    .limit(100);
  return c.json({ items: rows.map(notificationJson) });
});

notificationRoutes.get("/notifications/unread-count", requireAuth, async (c) => {
  const me = authUser(c);
  const db = getDb();
  const rows = await db
    .select()
    .from(notifications)
    .where(and(eq(notifications.userId, me.id), isNull(notifications.readAt)));
  return c.json({ count: rows.length });
});

notificationRoutes.post("/notifications/:id/read", requireAuth, async (c) => {
  const me = authUser(c);
  const db = getDb();
  const row = await db.query.notifications.findFirst({
    where: and(eq(notifications.id, c.req.param("id")), eq(notifications.userId, me.id)),
  });
  if (!row) throw err.notFound();
  if (!row.readAt) {
    await db
      .update(notifications)
      .set({ readAt: new Date() })
      .where(eq(notifications.id, row.id));
  }
  const updated = (await db.query.notifications.findFirst({
    where: eq(notifications.id, row.id),
  }))!;
  return c.json(notificationJson(updated));
});

notificationRoutes.post("/notifications/read-all", requireAuth, async (c) => {
  const me = authUser(c);
  await getDb()
    .update(notifications)
    .set({ readAt: new Date() })
    .where(and(eq(notifications.userId, me.id), isNull(notifications.readAt)));
  return c.json({ ok: true });
});
