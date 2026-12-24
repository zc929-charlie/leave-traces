import { eq, asc } from "drizzle-orm";
import { getDb } from "../queries/connection";
import { tags } from "@db/schema";
import { err } from "../lib/errors";
import { recordChange } from "../lib/changes";
import { isoReq } from "./serialize";

export function tagJson(t: typeof tags.$inferSelect) {
  return {
    id: t.id,
    name: t.name,
    color: t.color,
    usageCount: t.usageCount,
    createdAt: isoReq(t.createdAt),
    updatedAt: isoReq(t.updatedAt),
  };
}

export async function listTags(userId: string) {
  return getDb()
    .select()
    .from(tags)
    .where(eq(tags.userId, userId))
    .orderBy(asc(tags.name));
}

export async function createTag(
  userId: string,
  data: { name: string; color?: string | null },
) {
  const db = getDb();
  const dup = await db.query.tags.findFirst({
    where: eq(tags.name, data.name),
  });
  if (dup && dup.userId === userId) {
    throw err.conflict("TAG_NAME_TAKEN", "同名标签已存在");
  }
  const id = crypto.randomUUID();
  await db.insert(tags).values({
    id,
    userId,
    name: data.name,
    color: data.color ?? null,
  });
  const row = (await db.query.tags.findFirst({ where: eq(tags.id, id) }))!;
  await recordChange({ ownerId: userId, entityType: "tag", entityId: id, operation: "upsert", version: 1 });
  return row;
}

async function getOwned(userId: string, id: string) {
  const row = await getDb().query.tags.findFirst({ where: eq(tags.id, id) });
  if (!row || row.userId !== userId) throw err.notFound();
  return row;
}

export async function updateTag(
  userId: string,
  id: string,
  data: { name?: string; color?: string | null },
) {
  const db = getDb();
  const row = await getOwned(userId, id);
  await db
    .update(tags)
    .set({
      name: data.name ?? row.name,
      color: data.color !== undefined ? data.color : row.color,
      updatedAt: new Date(),
    })
    .where(eq(tags.id, id));
  await recordChange({ ownerId: userId, entityType: "tag", entityId: id, operation: "upsert", version: 1 });
  return (await db.query.tags.findFirst({ where: eq(tags.id, id) }))!;
}

export async function deleteTag(userId: string, id: string) {
  const db = getDb();
  await getOwned(userId, id);
  await db.delete(tags).where(eq(tags.id, id));
  await recordChange({ ownerId: userId, entityType: "tag", entityId: id, operation: "delete", version: 1 });
}
