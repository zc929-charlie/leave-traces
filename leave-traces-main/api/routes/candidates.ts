import { Hono } from "hono";
import { eq, and, desc } from "drizzle-orm";
import { requireAuth, authUser } from "../lib/authn";
import { err } from "../lib/errors";
import { getDb } from "../queries/connection";
import { matchCandidates, media } from "@db/schema";
import { createNotification } from "../lib/notify";

export const candidateRoutes = new Hono();

function candidateJson(c: typeof matchCandidates.$inferSelect) {
  return {
    id: c.id,
    placeId: c.placeId,
    deviceId: c.deviceId,
    mediaId: c.mediaId,
    matchStatus: c.status,
    matchScore: c.matchScore,
    expiresAt: c.expiresAt ? c.expiresAt.toISOString() : null,
    decidedAt: c.decidedAt ? c.decidedAt.toISOString() : null,
    createdAt: c.createdAt.toISOString(),
  };
}

candidateRoutes.get("/candidates", requireAuth, async (c) => {
  const me = authUser(c);
  const status = c.req.query("status") ?? "pending";
  const allowed = ["pending", "confirmed", "ignored", "expired", "all"];
  if (!allowed.includes(status)) {
    throw err.badRequest("BAD_STATUS", "非法的候选状态过滤");
  }
  const db = getDb();
  const rows = await db
    .select()
    .from(matchCandidates)
    .where(
      status === "all"
        ? eq(matchCandidates.userId, me.id)
        : and(
            eq(matchCandidates.userId, me.id),
            eq(
              matchCandidates.status,
              status as "pending" | "confirmed" | "ignored" | "expired",
            ),
          ),
    )
    .orderBy(desc(matchCandidates.createdAt));
  return c.json({ items: rows.map(candidateJson) });
});

candidateRoutes.post("/candidates/:id/confirm", requireAuth, async (c) => {
  const me = authUser(c);
  const db = getDb();
  const row = await db.query.matchCandidates.findFirst({
    where: and(eq(matchCandidates.id, c.req.param("id")), eq(matchCandidates.userId, me.id)),
  });
  if (!row) throw err.notFound();
  if (row.status !== "pending") {
    throw err.conflict("CANDIDATE_DECIDED", "该候选已处理，无法重复确认");
  }
  await db
    .update(matchCandidates)
    .set({ status: "confirmed", decidedAt: new Date(), updatedAt: new Date() })
    .where(eq(matchCandidates.id, row.id));

  // 确认后把关联媒体归属到当前用户，进入其相册
  if (row.mediaId) {
    const m = await db.query.media.findFirst({ where: eq(media.id, row.mediaId) });
    if (m) {
      await db.update(media).set({ ownerId: me.id }).where(eq(media.id, m.id));
    }
  }
  await createNotification({
    userId: me.id,
    type: "candidate_confirmed",
    title: "已确认一张同框照片",
    body: "照片已加入你的相册。",
    refType: "candidate",
    refId: row.id,
  });
  const updated = (await db.query.matchCandidates.findFirst({
    where: eq(matchCandidates.id, row.id),
  }))!;
  return c.json(candidateJson(updated));
});

candidateRoutes.post("/candidates/:id/ignore", requireAuth, async (c) => {
  const me = authUser(c);
  const db = getDb();
  const row = await db.query.matchCandidates.findFirst({
    where: and(eq(matchCandidates.id, c.req.param("id")), eq(matchCandidates.userId, me.id)),
  });
  if (!row) throw err.notFound();
  if (row.status !== "pending") {
    throw err.conflict("CANDIDATE_DECIDED", "该候选已处理，无法重复操作");
  }
  await db
    .update(matchCandidates)
    .set({ status: "ignored", decidedAt: new Date(), updatedAt: new Date() })
    .where(eq(matchCandidates.id, row.id));
  const updated = (await db.query.matchCandidates.findFirst({
    where: eq(matchCandidates.id, row.id),
  }))!;
  return c.json(candidateJson(updated));
});
