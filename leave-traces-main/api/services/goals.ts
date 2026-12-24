import { eq, desc } from "drizzle-orm";
import { getDb } from "../queries/connection";
import { goals } from "@db/schema";
import { err } from "../lib/errors";
import { recordChange } from "../lib/changes";
import { isoReq } from "./serialize";

export function goalJson(g: typeof goals.$inferSelect) {
  return {
    id: g.id,
    title: g.title,
    category: g.category,
    deadline: g.deadline,
    progress: g.progress,
    next: g.next,
    color: g.color,
    version: g.version,
    createdAt: isoReq(g.createdAt),
    updatedAt: isoReq(g.updatedAt),
  };
}

export async function listGoals(ownerId: string) {
  const rows = await getDb()
    .select()
    .from(goals)
    .where(eq(goals.ownerId, ownerId))
    .orderBy(desc(goals.createdAt), desc(goals.id));
  return rows;
}

export async function createGoal(
  ownerId: string,
  data: {
    title: string;
    category?: string;
    deadline?: string | null;
    progress?: number;
    next?: string | null;
    color?: string | null;
  },
) {
  const db = getDb();
  const id = crypto.randomUUID();
  await db.insert(goals).values({
    id,
    ownerId,
    title: data.title,
    category: data.category ?? "成长",
    deadline: data.deadline ?? null,
    progress: data.progress ?? 0,
    next: data.next ?? null,
    color: data.color ?? null,
  });
  const row = (await db.query.goals.findFirst({ where: eq(goals.id, id) }))!;
  await recordChange({ ownerId, entityType: "goal", entityId: id, operation: "upsert", version: row.version });
  return row;
}

export async function getOwnedGoal(ownerId: string, id: string) {
  const row = await getDb().query.goals.findFirst({ where: eq(goals.id, id) });
  if (!row || row.ownerId !== ownerId) throw err.notFound();
  return row;
}

export async function updateGoal(
  ownerId: string,
  id: string,
  data: {
    title?: string;
    category?: string;
    deadline?: string | null;
    progress?: number;
    next?: string | null;
    color?: string | null;
    version?: number;
  },
) {
  const db = getDb();
  const row = await getOwnedGoal(ownerId, id);
  if (data.version === undefined) throw err.validation("缺少 version");
  if (row.version !== data.version) {
    throw err.conflict("VERSION_CONFLICT", "版本不一致，请刷新后重试", { version: row.version });
  }
  const newVersion = row.version + 1;
  await db
    .update(goals)
    .set({
      title: data.title ?? row.title,
      category: data.category ?? row.category,
      deadline: data.deadline !== undefined ? data.deadline : row.deadline,
      progress: data.progress ?? row.progress,
      next: data.next !== undefined ? data.next : row.next,
      color: data.color !== undefined ? data.color : row.color,
      version: newVersion,
      updatedAt: new Date(),
    })
    .where(eq(goals.id, id));
  await recordChange({ ownerId, entityType: "goal", entityId: id, operation: "upsert", version: newVersion });
  return (await db.query.goals.findFirst({ where: eq(goals.id, id) }))!;
}

export async function deleteGoal(ownerId: string, id: string) {
  const db = getDb();
  const row = await getOwnedGoal(ownerId, id);
  await db.delete(goals).where(eq(goals.id, id));
  await recordChange({ ownerId, entityType: "goal", entityId: id, operation: "delete", version: row.version });
}
