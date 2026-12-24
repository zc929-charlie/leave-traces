import { Hono } from "hono";
import { z } from "zod";
import { requireAuth, authUser } from "../lib/authn";
import { parseBody } from "../lib/validate";
import { withIdempotency } from "../lib/idempotency";
import {
  listMilestones,
  createMilestone,
  updateMilestone,
  deleteMilestone,
  milestoneJson,
} from "../services/milestones";

export const milestoneRoutes = new Hono();
milestoneRoutes.use("*", requireAuth);

milestoneRoutes.get("/", async (c) => {
  const rows = await listMilestones(authUser(c).id);
  return c.json({ items: rows.map(milestoneJson) });
});

const createSchema = z.object({
  title: z.string().min(1).max(120),
  date: z.string().min(1).max(32),
  memoryId: z.string().uuid().nullish(),
  kind: z.string().max(32).optional(),
});

milestoneRoutes.post("/", async (c) => {
  const me = authUser(c);
  const body = await parseBody(c, createSchema);
  const result = await withIdempotency(c, me.id, body, async () => {
    const row = await createMilestone(me.id, body);
    return { status: 201, payload: milestoneJson(row) };
  });
  return c.json(result.payload, result.status as 201);
});

const updateSchema = z.object({
  title: z.string().min(1).max(120).optional(),
  date: z.string().min(1).max(32).optional(),
  memoryId: z.string().uuid().nullish(),
  kind: z.string().max(32).optional(),
  version: z.number().int().min(1),
});

milestoneRoutes.put("/:id", async (c) => {
  const me = authUser(c);
  const body = await parseBody(c, updateSchema);
  const row = await updateMilestone(me.id, c.req.param("id"), body);
  return c.json(milestoneJson(row));
});

milestoneRoutes.delete("/:id", async (c) => {
  await deleteMilestone(authUser(c).id, c.req.param("id"));
  return c.body(null, 204);
});
