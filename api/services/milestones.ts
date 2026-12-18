import { eq, asc } from "drizzle-orm";
import { getDb } from "../queries/connection";
import { milestones } from "@db/schema";
import { err } from "../lib/errors";
import { recordChange } from "../lib/changes";
import { isoReq } from "./serialize";

export function milestoneJson(m: typeof milestones.$inferSelect) {
  return {
    id: m.id,
    title: m.title,
    date: m.date,
    memoryId: m.memoryId,
    kind: m.kind,
    version: m.version,
    createdAt: isoReq(m.createdAt),
    updatedAt: isoReq(m.updatedAt),
  };
}

export async function listMilestones(userId: string) {
  return getDb()
    .select()
    .from(milestones)
    .where(eq(milestones.userId, userId))
    .orderBy(asc(milestones.date), asc(milestones.createdAt));
}

export async function createMilestone(
  userId: string,
  data: { title: string; date: string; memoryId?: string | null; kind?: string },
) {
  const db = getDb();
  const id = crypto.randomUUID();
  await db.insert(milestones).values({
    id,
    userId,
    title: data.title,
    date: data.date,
    memoryId: data.memoryId ?? null,
    kind: data.kind ?? "milestone",
  });
  const row = (await db.query.milestones.findFirst({ where: eq(milestones.id, id) }))!;
  await recordChange({ ownerId: userId, entityType: "milestone", entityId: id, operation: "upsert", version: row.version });
  return row;
}

async function getOwned(userId: string, id: string) {
  const row = await getDb().query.milestones.findFirst({ where: eq(milestones.id, id) });
  if (!row || row.userId !== userId) throw err.notFound();
  return row;
}

export async function updateMilestone(
  userId: string,
  id: string,
  data: { title?: string; date?: string; memoryId?: string | null; kind?: string; version: number },
) {
  const db = getDb();
  const row = await getOwned(userId, id);
  if (row.version !== data.version) {
    throw err.conflict("VERSION_CONFLICT", "版本不一致，请刷新后重试", { version: row.version });
  }
  const newVersion = row.version + 1;
  await db
    .update(milestones)
    .set({
      title: data.title ?? row.title,
      date: data.date ?? row.date,
      memoryId: data.memoryId !== undefined ? data.memoryId : row.memoryId,
      kind: data.kind ?? row.kind,
      version: newVersion,
      updatedAt: new Date(),
    })
    .where(eq(milestones.id, id));
  await recordChange({ ownerId: userId, entityType: "milestone", entityId: id, operation: "upsert", version: newVersion });
  return (await db.query.milestones.findFirst({ where: eq(milestones.id, id) }))!;
}

export async function deleteMilestone(userId: string, id: string) {
  const db = getDb();
  const row = await getOwned(userId, id);
  await db.delete(milestones).where(eq(milestones.id, id));
  await recordChange({ ownerId: userId, entityType: "milestone", entityId: id, operation: "delete", version: row.version });
}
