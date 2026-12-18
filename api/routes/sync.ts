import { Hono } from "hono";
import { z } from "zod";
import { eq, and, gt, or } from "drizzle-orm";
import { stream } from "hono/streaming";
import { getDb } from "../queries/connection";
import { syncChanges, clientMutations, userSettings } from "@db/schema";
import { requireAuth, authUser, ensureSettings } from "../lib/authn";
import { err } from "../lib/errors";
import { parseBody } from "../lib/validate";
import { isoReq } from "../services/serialize";
import { createGoal, updateGoal, deleteGoal, goalJson } from "../services/goals";
import {
  createMemory,
  updateMemory,
  deleteMemory,
  memoryJson,
} from "../services/memories";
import { recordChange } from "../lib/changes";

export const syncRoutes = new Hono();
syncRoutes.use("*", requireAuth);

function parseCursor(v: string | undefined): number {
  if (!v) return 0;
  const n = Number(v);
  if (!Number.isInteger(n) || n < 0) throw err.validation("cursor 无效");
  return n;
}

// GET /api/sync/changes?cursor=...（只含当前用户有权数据）
syncRoutes.get("/changes", async (c) => {
  const me = authUser(c);
  const cursor = parseCursor(c.req.query("cursor"));
  const db = getDb();
  const cond = me.classId
    ? or(eq(syncChanges.ownerId, me.id), eq(syncChanges.classId, me.classId))
    : eq(syncChanges.ownerId, me.id);
  const rows = await db
    .select()
    .from(syncChanges)
    .where(and(cond, gt(syncChanges.seq, cursor)))
    .orderBy(syncChanges.seq)
    .limit(100);
  const nextCursor = rows.length ? rows[rows.length - 1].seq : cursor;
  return c.json({
    changes: rows.map((r) => ({
      cursor: r.seq,
      entityType: r.entityType,
      entityId: r.entityId,
      operation: r.operation,
      version: r.version,
      occurredAt: isoReq(r.occurredAt),
    })),
    nextCursor,
  });
});

const mutationSchema = z.object({
  clientMutationId: z.string().min(1).max(255),
  entityType: z.enum(["goal", "memory", "settings"]),
  operation: z.enum(["upsert", "delete"]),
  entityId: z.string().min(1).nullable(),
  data: z.record(z.string(), z.unknown()).nullable(),
  baseVersion: z.number().int().min(1).nullable(),
});

// POST /api/sync/mutations（幂等 mutation + 乐观锁）
syncRoutes.post("/mutations", async (c) => {
  const me = authUser(c);
  const body = await parseBody(c, mutationSchema);
  const db = getDb();

  // 重复 clientMutationId → 返回首次结果
  const existing = await db.query.clientMutations.findFirst({
    where: and(
      eq(clientMutations.userId, me.id),
      eq(clientMutations.clientMutationId, body.clientMutationId),
    ),
  });
  if (existing) {
    const payload = JSON.parse(existing.responseJson) as Record<string, unknown>;
    return c.json({ ...payload, duplicate: true });
  }

  let entity: unknown;
  let changeCursor: number;

  if (body.entityType === "goal") {
    if (body.operation === "delete") {
      if (!body.entityId) throw err.validation("delete 需要 entityId");
      await deleteGoal(me.id, body.entityId);
      entity = { id: body.entityId, deleted: true };
      changeCursor = await latestSeq();
    } else {
      const data = (body.data ?? {}) as Record<string, unknown>;
      if (body.entityId) {
        const row = await updateGoal(me.id, body.entityId, {
          ...data,
          version: body.baseVersion ?? undefined,
        } as never);
        entity = goalJson(row);
      } else {
        const row = await createGoal(me.id, data as never);
        entity = goalJson(row);
      }
      changeCursor = await latestSeq();
    }
  } else if (body.entityType === "memory") {
    if (body.operation === "delete") {
      if (!body.entityId) throw err.validation("delete 需要 entityId");
      await deleteMemory(me.id, body.entityId);
      entity = { id: body.entityId, deleted: true };
      changeCursor = await latestSeq();
    } else {
      const data = (body.data ?? {}) as Record<string, unknown>;
      if (body.entityId) {
        const row = await updateMemory(me.id, body.entityId, {
          ...data,
          version: body.baseVersion ?? undefined,
        } as never);
        entity = memoryJson(row);
      } else {
        const row = await createMemory(me.id, data as never);
        entity = memoryJson(row);
      }
      changeCursor = await latestSeq();
    }
  } else {
    // settings
    if (body.operation === "delete") throw err.validation("settings 不支持 delete");
    const data = (body.data ?? {}) as {
      faceConsent: boolean;
      blurOthers: boolean;
      emotionConsent: boolean;
      togetherConsent: boolean;
      retentionDays: number | null;
      push: {
        onThisDay: boolean;
        weekly: boolean;
        blindBox: boolean;
        dailyTime: string;
        timezone: string;
      };
    };
    const s = await ensureSettings(me.id);
    if (body.baseVersion === null || body.baseVersion === undefined) {
      throw err.validation("settings upsert 需要 baseVersion");
    }
    if (s.version !== body.baseVersion) {
      throw err.conflict("VERSION_CONFLICT", "版本不一致，请刷新后重试", { version: s.version });
    }
    const newVersion = s.version + 1;
    await db
      .update(userSettings)
      .set({
        faceConsent: data.faceConsent,
        blurOthers: data.blurOthers,
        emotionConsent: data.emotionConsent,
        togetherConsent: data.togetherConsent,
        retentionDays: data.retentionDays,
        pushOnThisDay: data.push.onThisDay,
        pushWeekly: data.push.weekly,
        pushBlindBox: data.push.blindBox,
        pushDailyTime: data.push.dailyTime,
        pushTimezone: data.push.timezone,
        version: newVersion,
        updatedAt: new Date(),
      })
      .where(eq(userSettings.userId, me.id));
    changeCursor = await recordChange({
      ownerId: me.id,
      entityType: "settings",
      entityId: me.id,
      operation: "upsert",
      version: newVersion,
    });
    entity = { ...data, version: newVersion };
  }

  const payload = { entity, changeCursor, duplicate: false };
  try {
    await db.insert(clientMutations).values({
      id: crypto.randomUUID(),
      userId: me.id,
      clientMutationId: body.clientMutationId,
      responseJson: JSON.stringify(payload),
    });
  } catch {
    // 并发重复：返回首个结果
    const first = await db.query.clientMutations.findFirst({
      where: and(
        eq(clientMutations.userId, me.id),
        eq(clientMutations.clientMutationId, body.clientMutationId),
      ),
    });
    if (first) {
      return c.json({ ...(JSON.parse(first.responseJson) as object), duplicate: true });
    }
  }
  return c.json(payload);
});

async function latestSeq(): Promise<number> {
  const row = await getDb().query.syncChanges.findFirst({
    orderBy: (t, { desc: d }) => [d(t.seq)],
  });
  return row?.seq ?? 0;
}

/**
 * GET /api/sync/events（认证，SSE）
 * 事件 change 包含 changeCursor/entityType/entityId；定期 heartbeat。
 * 前端使用带 Authorization 的 fetch stream，不在 URL 传 token。
 */
syncRoutes.get("/events", async (c) => {
  const me = authUser(c);
  const cursor = parseCursor(c.req.query("cursor"));
  const db = getDb();

  return stream(c, async (s) => {
    c.header("Content-Type", "text/event-stream");
    c.header("Cache-Control", "no-cache");
    c.header("Connection", "keep-alive");
    let lastSeq = cursor;
    const started = Date.now();
    // 最长保持 5 分钟，客户端自动重连
    while (Date.now() - started < 5 * 60_000) {
      const cond = me.classId
        ? or(eq(syncChanges.ownerId, me.id), eq(syncChanges.classId, me.classId))
        : eq(syncChanges.ownerId, me.id);
      const rows = await db
        .select()
        .from(syncChanges)
        .where(and(cond, gt(syncChanges.seq, lastSeq)))
        .orderBy(syncChanges.seq)
        .limit(100);
      for (const r of rows) {
        lastSeq = Math.max(lastSeq, r.seq);
        await s.write(
          `event: change\ndata: ${JSON.stringify({
            changeCursor: r.seq,
            entityType: r.entityType,
            entityId: r.entityId,
            operation: r.operation,
            version: r.version,
          })}\n\n`,
        );
      }
      await s.write(`event: heartbeat\ndata: {"ts":"${new Date().toISOString()}"}\n\n`);
      await s.sleep(3000);
    }
    await s.write(`event: close\ndata: {}\n\n`);
  });
});
