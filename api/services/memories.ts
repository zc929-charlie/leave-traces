import { eq, and, lt, gt, or, desc } from "drizzle-orm";
import { getDb } from "../queries/connection";
import { media, memories, emotionAnalyses } from "@db/schema";
import { err } from "../lib/errors";
import { recordChange } from "../lib/changes";
import { isoReq, encodeCursor, decodeCursor } from "./serialize";

export function memoryJson(m: typeof memories.$inferSelect, emotion?: { label: string } | null) {
  return {
    id: m.id,
    mediaId: m.mediaId,
    src: `/api/media/${m.mediaId}/content`,
    capturedAt: isoReq(m.capturedAt),
    title: m.title,
    note: m.note,
    location: m.location,
    mood: m.mood,
    tag: m.tag,
    emotionAnalysis: emotion ?? null,
    version: m.version,
    createdAt: isoReq(m.createdAt),
    updatedAt: isoReq(m.updatedAt),
  };
}

export async function listMemories(
  ownerId: string,
  opts: {
    query?: string;
    tag?: string;
    from?: string;
    to?: string;
    limit: number;
    cursor?: string;
  },
) {
  const db = getDb();
  const cursor = opts.cursor ? decodeCursor(opts.cursor) : null;
  if (opts.cursor && !cursor) throw err.validation("cursor 无效");

  let rows = await db
    .select()
    .from(memories)
    .where(
      and(
        eq(memories.ownerId, ownerId),
        opts.tag ? eq(memories.tag, opts.tag) : undefined,
        opts.from ? gt(memories.capturedAt, new Date(opts.from)) : undefined,
        opts.to ? lt(memories.capturedAt, new Date(opts.to)) : undefined,
        cursor
          ? or(
              lt(memories.createdAt, new Date(cursor.ts)),
              and(eq(memories.createdAt, new Date(cursor.ts)), lt(memories.id, cursor.id)),
            )
          : undefined,
      ),
    )
    .orderBy(desc(memories.createdAt), desc(memories.id))
    .limit(opts.limit + 1);

  if (opts.query) {
    const q = opts.query.toLowerCase();
    rows = rows.filter(
      (r) =>
        r.title.toLowerCase().includes(q) ||
        (r.note ?? "").toLowerCase().includes(q) ||
        (r.location ?? "").toLowerCase().includes(q),
    );
  }

  const hasMore = rows.length > opts.limit;
  const items = hasMore ? rows.slice(0, opts.limit) : rows;
  const last = items[items.length - 1];
  return {
    items: items.map((m) => memoryJson(m)),
    nextCursor: hasMore && last ? encodeCursor(last.createdAt, last.id) : null,
  };
}

export async function createMemory(
  ownerId: string,
  data: {
    mediaId: string;
    capturedAt: string;
    title: string;
    note?: string | null;
    location?: string | null;
    mood?: string | null;
    tag?: string | null;
  },
) {
  const db = getDb();
  const m = await db.query.media.findFirst({ where: eq(media.id, data.mediaId) });
  if (!m || m.ownerId !== ownerId) throw err.validation("mediaId 无效或不属于当前用户");
  const bound = await db.query.memories.findFirst({ where: eq(memories.mediaId, m.id) });
  if (bound) throw err.conflict("MEDIA_ALREADY_BOUND", "该媒体已绑定其他记忆");
  const id = crypto.randomUUID();
  await db.insert(memories).values({
    id,
    ownerId,
    mediaId: data.mediaId,
    capturedAt: new Date(data.capturedAt),
    title: data.title,
    note: data.note ?? null,
    location: data.location ?? null,
    mood: data.mood ?? null,
    tag: data.tag ?? null,
  });
  const row = (await db.query.memories.findFirst({ where: eq(memories.id, id) }))!;
  await recordChange({ ownerId, entityType: "memory", entityId: id, operation: "upsert", version: row.version });
  return row;
}

export async function getOwnedMemory(ownerId: string, id: string) {
  const db = getDb();
  const row = await db.query.memories.findFirst({ where: eq(memories.id, id) });
  if (!row || row.ownerId !== ownerId) throw err.notFound();
  return row;
}

export async function updateMemory(
  ownerId: string,
  id: string,
  data: {
    capturedAt?: string;
    title?: string;
    note?: string | null;
    location?: string | null;
    mood?: string | null;
    tag?: string | null;
    version?: number;
  },
) {
  const db = getDb();
  const row = await getOwnedMemory(ownerId, id);
  if (data.version === undefined) throw err.validation("缺少 version");
  if (row.version !== data.version) {
    throw err.conflict("VERSION_CONFLICT", "版本不一致，请刷新后重试", { version: row.version });
  }
  const newVersion = row.version + 1;
  await db
    .update(memories)
    .set({
      capturedAt: data.capturedAt ? new Date(data.capturedAt) : row.capturedAt,
      title: data.title ?? row.title,
      note: data.note !== undefined ? data.note : row.note,
      location: data.location !== undefined ? data.location : row.location,
      mood: data.mood !== undefined ? data.mood : row.mood,
      tag: data.tag !== undefined ? data.tag : row.tag,
      version: newVersion,
      updatedAt: new Date(),
    })
    .where(eq(memories.id, id));
  await recordChange({ ownerId, entityType: "memory", entityId: id, operation: "upsert", version: newVersion });
  return (await db.query.memories.findFirst({ where: eq(memories.id, id) }))!;
}

export async function deleteMemory(ownerId: string, id: string) {
  const db = getDb();
  const row = await getOwnedMemory(ownerId, id);
  await db.delete(memories).where(eq(memories.id, id));
  // 关联的情绪分析结果一并清理（媒体遵循引用计数，不影响其他记录）
  await db.delete(emotionAnalyses).where(eq(emotionAnalyses.memoryId, id));
  await recordChange({ ownerId, entityType: "memory", entityId: id, operation: "delete", version: row.version });
  const remaining = await db.query.memories.findFirst({ where: eq(memories.mediaId, row.mediaId) });
  void remaining;
}
