import { Hono } from "hono";
import { z } from "zod";
import { requireAuth, authUser } from "../lib/authn";
import { parseBody } from "../lib/validate";
import { withIdempotency } from "../lib/idempotency";
import {
  listGoals,
  createGoal,
  getOwnedGoal,
  updateGoal,
  deleteGoal,
  goalJson,
} from "../services/goals";

export const goalsRoutes = new Hono();
goalsRoutes.use("*", requireAuth);

// GET /api/goals
goalsRoutes.get("/", async (c) => {
  const rows = await listGoals(authUser(c).id);
  return c.json({ items: rows.map(goalJson) });
});

const createSchema = z.object({
  title: z.string().min(1).max(200),
  category: z.string().max(50).optional(),
  deadline: z.string().max(32).nullish(),
  progress: z.number().int().min(0).max(100).optional(),
  next: z.string().max(300).nullish(),
  color: z.string().max(32).nullish(),
});

// POST /api/goals
goalsRoutes.post("/", async (c) => {
  const me = authUser(c);
  const body = await parseBody(c, createSchema);
  const result = await withIdempotency(c, me.id, body, async () => {
    const row = await createGoal(me.id, body);
    return { status: 201, payload: goalJson(row) };
  });
  return c.json(result.payload, result.status as 201);
});

const updateSchema = z.object({
  title: z.string().min(1).max(200).optional(),
  category: z.string().max(50).optional(),
  deadline: z.string().max(32).nullish(),
  progress: z.number().int().min(0).max(100).optional(),
  next: z.string().max(300).nullish(),
  color: z.string().max(32).nullish(),
  version: z.number().int().min(1),
});

// PUT /api/goals/{id}（owner，version 乐观锁）
goalsRoutes.put("/:id", async (c) => {
  const me = authUser(c);
  const body = await parseBody(c, updateSchema);
  const row = await updateGoal(me.id, c.req.param("id"), body);
  return c.json(goalJson(row));
});

// DELETE /api/goals/{id}（owner）
goalsRoutes.delete("/:id", async (c) => {
  await deleteGoal(authUser(c).id, c.req.param("id"));
  return c.body(null, 204);
});
