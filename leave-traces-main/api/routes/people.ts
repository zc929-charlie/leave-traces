import { Hono } from "hono";
import { eq, or, and, desc } from "drizzle-orm";
import { requireAuth, authUser } from "../lib/authn";
import { parseBody } from "../lib/validate";
import { z } from "zod";
import { err } from "../lib/errors";
import { getDb } from "../queries/connection";
import { personShareGrants } from "@db/schema";
import { writeAudit } from "../lib/audit-log";
import { createNotification } from "../lib/notify";

export const peopleRoutes = new Hono();

function grantJson(g: typeof personShareGrants.$inferSelect) {
  return {
    id: g.id,
    ownerUserId: g.ownerUserId,
    otherUserId: g.otherUserId,
    otherName: g.otherName,
    shareStatus: g.status,
    grantedAt: g.grantedAt ? g.grantedAt.toISOString() : null,
    revokedAt: g.revokedAt ? g.revokedAt.toISOString() : null,
    createdAt: g.createdAt.toISOString(),
  };
}

const createSchema = z.object({
  otherName: z.string().min(1).max(40),
  otherUserId: z.string().uuid().optional(),
});

peopleRoutes.post("/people/grants", requireAuth, async (c) => {
  const me = authUser(c);
  const body = await parseBody(c, createSchema);
  const db = getDb();
  const id = crypto.randomUUID();
  await db.insert(personShareGrants).values({
    id,
    ownerUserId: me.id,
    otherUserId: body.otherUserId ?? null,
    otherName: body.otherName,
  });
  await writeAudit({ userId: me.id, action: "person_grant.create", details: { grantId: id } });
  if (body.otherUserId) {
    await createNotification({
      userId: body.otherUserId,
      type: "share_request",
      title: `${me.displayName} 向你发起同框授权请求`,
      body: "确认后对方可在同框记录中使用你的标识。",
      refType: "grant",
      refId: id,
    });
  }
  const row = (await db.query.personShareGrants.findFirst({
    where: eq(personShareGrants.id, id),
  }))!;
  return c.json(grantJson(row), 201);
});

peopleRoutes.get("/people/grants", requireAuth, async (c) => {
  const me = authUser(c);
  const rows = await getDb()
    .select()
    .from(personShareGrants)
    .where(
      or(
        eq(personShareGrants.ownerUserId, me.id),
        eq(personShareGrants.otherUserId, me.id),
      ),
    )
    .orderBy(desc(personShareGrants.createdAt));
  return c.json({ items: rows.map(grantJson) });
});

peopleRoutes.post("/people/grants/:id/accept", requireAuth, async (c) => {
  const me = authUser(c);
  const db = getDb();
  const row = await db.query.personShareGrants.findFirst({
    where: eq(personShareGrants.id, c.req.param("id")),
  });
  if (!row) throw err.notFound();
  if (row.otherUserId !== me.id) {
    throw err.forbidden("NOT_GRANTEE", "只有被授权人可以接受该请求");
  }
  if (row.status !== "pending") {
    throw err.conflict("GRANT_DECIDED", "该授权请求已处理");
  }
  await db
    .update(personShareGrants)
    .set({ status: "active", grantedAt: new Date(), updatedAt: new Date() })
    .where(eq(personShareGrants.id, row.id));
  await createNotification({
    userId: row.ownerUserId,
    type: "share_accepted",
    title: `${row.otherName} 已接受同框授权`,
    refType: "grant",
    refId: row.id,
  });
  const updated = (await db.query.personShareGrants.findFirst({
    where: eq(personShareGrants.id, row.id),
  }))!;
  return c.json(grantJson(updated));
});

peopleRoutes.post("/people/grants/:id/revoke", requireAuth, async (c) => {
  const me = authUser(c);
  const db = getDb();
  const row = await db.query.personShareGrants.findFirst({
    where: and(
      eq(personShareGrants.id, c.req.param("id")),
      eq(personShareGrants.ownerUserId, me.id),
    ),
  });
  if (!row) throw err.notFound();
  if (row.status === "revoked") {
    throw err.conflict("GRANT_REVOKED", "该授权已撤销");
  }
  await db
    .update(personShareGrants)
    .set({ status: "revoked", revokedAt: new Date(), updatedAt: new Date() })
    .where(eq(personShareGrants.id, row.id));
  await writeAudit({ userId: me.id, action: "person_grant.revoke", details: { grantId: row.id } });
  const updated = (await db.query.personShareGrants.findFirst({
    where: eq(personShareGrants.id, row.id),
  }))!;
  return c.json(grantJson(updated));
});
