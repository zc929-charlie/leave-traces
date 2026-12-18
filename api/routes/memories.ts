import { Hono } from "hono";
import { z } from "zod";
import { requireAuth, authUser } from "../lib/authn";
import { parseBody } from "../lib/validate";
import { withIdempotency } from "../lib/idempotency";
import { err } from "../lib/errors";
import {
  listMemories,
  createMemory,
  getOwnedMemory,
  updateMemory,
  deleteMemory,
  memoryJson,
} from "../services/memories";

export const memoriesRoutes = new Hono();
memoriesRoutes.use("*", requireAuth);

// GET /api/memories
memoriesRoutes.get("/", async (c) => {
  const me = authUser(c);
  const limitRaw = Number(c.req.query("limit") ?? 20);
  const limit = Number.isInteger(limitRaw) && limitRaw > 0 ? Math.min(limitRaw, 100) : 20;
  const result = await listMemories(me.id, {
    query: c.req.query("query") || undefined,
    tag: c.req.query("tag") || undefined,
    from: c.req.query("from") || undefined,
    to: c.req.query("to") || undefined,
    limit,
    cursor: c.req.query("cursor") || undefined,
  });
  return c.json(result);
});

const createSchema = z.object({
  mediaId: z.string().min(1),
  capturedAt: z.string().datetime({ message: "capturedAt 需为 ISO 8601 时间" }),
  title: z.string().min(1).max(200),
  note: z.string().max(2000).nullish(),
  location: z.string().max(200).nullish(),
  mood: z.string().max(50).nullish(),
  tag: z.string().max(50).nullish(),
});

// POST /api/memories
memoriesRoutes.post("/", async (c) => {
  const me = authUser(c);
  const body = await parseBody(c, createSchema);
  const result = await withIdempotency(c, me.id, body, async () => {
    const row = await createMemory(me.id, body);
    return { status: 201, payload: memoryJson(row) };
  });
  return c.json(result.payload, result.status as 201);
});

// GET /api/memories/{id}（owner）
memoriesRoutes.get("/:id", async (c) => {
  const row = await getOwnedMemory(authUser(c).id, c.req.param("id"));
  return c.json(memoryJson(row));
});

const updateSchema = z.object({
  capturedAt: z.string().datetime().optional(),
  title: z.string().min(1).max(200).optional(),
  note: z.string().max(2000).nullish(),
  location: z.string().max(200).nullish(),
  mood: z.string().max(50).nullish(),
  tag: z.string().max(50).nullish(),
  version: z.number().int().min(1),
});

// PUT /api/memories/{id}（owner，version 乐观锁）
memoriesRoutes.put("/:id", async (c) => {
  const me = authUser(c);
  const body = await parseBody(c, updateSchema);
  const row = await updateMemory(me.id, c.req.param("id"), body);
  return c.json(memoryJson(row));
});

// DELETE /api/memories/{id}（owner）
memoriesRoutes.delete("/:id", async (c) => {
  await deleteMemory(authUser(c).id, c.req.param("id"));
  return c.body(null, 204);
});
