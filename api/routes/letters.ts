import { Hono } from "hono";
import { z } from "zod";
import { eq, and, asc } from "drizzle-orm";
import { requireAuth, authUser } from "../lib/authn";
import { parseBody } from "../lib/validate";
import { withIdempotency } from "../lib/idempotency";
import { err } from "../lib/errors";
import { getDb } from "../queries/connection";
import { futureLetters } from "@db/schema";

export const letterRoutes = new Hono();

function letterJson(l: typeof futureLetters.$inferSelect) {
  return {
    id: l.id,
    content: l.content,
    deliverAt: l.deliverAt.toISOString(),
    letterStatus: l.status,
    deliveredAt: l.deliveredAt ? l.deliveredAt.toISOString() : null,
    createdAt: l.createdAt.toISOString(),
  };
}

letterRoutes.get("/letters", requireAuth, async (c) => {
  const me = authUser(c);
  const rows = await getDb()
    .select()
    .from(futureLetters)
    .where(eq(futureLetters.userId, me.id))
    .orderBy(asc(futureLetters.deliverAt));
  return c.json({ items: rows.map(letterJson) });
});

const createSchema = z.object({
  content: z.string().min(1).max(5000),
  deliverAt: z.string().datetime(),
});

letterRoutes.post("/letters", requireAuth, async (c) => {
  const me = authUser(c);
  const body = await parseBody(c, createSchema);
  const deliverAt = new Date(body.deliverAt);
  if (deliverAt.getTime() <= Date.now()) {
    throw err.badRequest("DELIVER_IN_PAST", "投递时间必须晚于当前时间");
  }
  const result = await withIdempotency(c, me.id, body, async () => {
    const db = getDb();
    const id = crypto.randomUUID();
    await db.insert(futureLetters).values({ id, userId: me.id, content: body.content, deliverAt });
    const row = (await db.query.futureLetters.findFirst({ where: eq(futureLetters.id, id) }))!;
    return { status: 201, payload: letterJson(row) };
  });
  return c.json(result.payload, result.status as 201);
});

letterRoutes.post("/letters/:id/cancel", requireAuth, async (c) => {
  const me = authUser(c);
  const db = getDb();
  const row = await db.query.futureLetters.findFirst({
    where: and(eq(futureLetters.id, c.req.param("id")), eq(futureLetters.userId, me.id)),
  });
  if (!row) throw err.notFound();
  if (row.status !== "waiting") {
    throw err.conflict("LETTER_NOT_WAITING", "只有待投递的信件可以取消");
  }
  await db
    .update(futureLetters)
    .set({ status: "cancelled" })
    .where(eq(futureLetters.id, row.id));
  const updated = (await db.query.futureLetters.findFirst({
    where: eq(futureLetters.id, row.id),
  }))!;
  return c.json(letterJson(updated));
});
