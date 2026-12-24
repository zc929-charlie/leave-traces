import { Hono } from "hono";
import { z } from "zod";
import { requireAuth, authUser } from "../lib/authn";
import { parseBody } from "../lib/validate";
import { withIdempotency } from "../lib/idempotency";
import {
  listTags,
  createTag,
  updateTag,
  deleteTag,
  tagJson,
} from "../services/tags";

export const tagsRoutes = new Hono();
tagsRoutes.use("*", requireAuth);

tagsRoutes.get("/", async (c) => {
  const rows = await listTags(authUser(c).id);
  return c.json({ items: rows.map(tagJson) });
});

const createSchema = z.object({
  name: z.string().min(1).max(50),
  color: z.string().max(32).nullish(),
});

tagsRoutes.post("/", async (c) => {
  const me = authUser(c);
  const body = await parseBody(c, createSchema);
  const result = await withIdempotency(c, me.id, body, async () => {
    const row = await createTag(me.id, body);
    return { status: 201, payload: tagJson(row) };
  });
  return c.json(result.payload, result.status as 201);
});

const updateSchema = z.object({
  name: z.string().min(1).max(50).optional(),
  color: z.string().max(32).nullish(),
});

tagsRoutes.put("/:id", async (c) => {
  const me = authUser(c);
  const body = await parseBody(c, updateSchema);
  const row = await updateTag(me.id, c.req.param("id"), body);
  return c.json(tagJson(row));
});

tagsRoutes.delete("/:id", async (c) => {
  await deleteTag(authUser(c).id, c.req.param("id"));
  return c.body(null, 204);
});
