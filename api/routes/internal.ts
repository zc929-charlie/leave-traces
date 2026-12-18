import { Hono } from "hono";
import { runScheduledTick } from "../services/scheduler";
import { processDueExportJobs } from "../services/exports";
import { err } from "../lib/errors";

export const internalRoutes = new Hono();

function assertInternalKey(c: { req: { header: (k: string) => string | undefined } }) {
  const expected = process.env.INTERNAL_KEY || process.env.TOKEN_SECRET;
  const got = c.req.header("x-internal-key");
  if (!expected || got !== expected) {
    throw err.unauthorized("BAD_INTERNAL_KEY", "内部入口密钥无效");
  }
}

// POST /api/internal/scheduler/tick：触发未来信投递、候选过期、保留期治理与导出处理
internalRoutes.post("/internal/scheduler/tick", async (c) => {
  assertInternalKey(c);
  const tick = await runScheduledTick();
  await processDueExportJobs();
  return c.json(tick);
});
