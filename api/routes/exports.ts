import { Hono } from "hono";
import { z } from "zod";
import { requireAuth, authUser } from "../lib/authn";
import { parseBody } from "../lib/validate";
import { err } from "../lib/errors";
import { getObjectStore } from "../lib/object-store";
import {
  createExportJob,
  listExportJobs,
  getOwnedExportJob,
  processExportJob,
  exportJobJson,
} from "../services/exports";
import { writeAudit } from "../lib/audit-log";

export const exportRoutes = new Hono();

exportRoutes.get("/exports", requireAuth, async (c) => {
  const rows = await listExportJobs(authUser(c).id);
  return c.json({ items: rows.map(exportJobJson) });
});

exportRoutes.get("/exports/:id", requireAuth, async (c) => {
  const me = authUser(c);
  const job = await getOwnedExportJob(me.id, c.req.param("id"));
  return c.json(exportJobJson(job));
});

const createSchema = z.object({
  format: z.string().min(1).max(16),
  scope: z.string().max(32).optional(),
});

exportRoutes.post("/exports", requireAuth, async (c) => {
  const me = authUser(c);
  const body = await parseBody(c, createSchema);
  const job = await createExportJob(me.id, body);
  await writeAudit({ userId: me.id, action: "export.create", details: { exportId: job.id, format: job.format } });
  // 本地无独立常驻 worker，创建后立即处理，确保无外部调度也能跑通
  await processExportJob(job);
  const finished = await getOwnedExportJob(me.id, job.id);
  return c.json(exportJobJson(finished), 201);
});

exportRoutes.get("/exports/:id/download", requireAuth, async (c) => {
  const me = authUser(c);
  const job = await getOwnedExportJob(me.id, c.req.param("id"));
  if (job.status !== "succeeded" || !job.resultKey) {
    throw err.conflict("EXPORT_NOT_READY", "导出尚未成功，无法下载");
  }
  const raw = await getObjectStore().readFile({ fileKey: job.resultKey });
  // Buffer 基于 ArrayBuffer，满足 Hono 对响应体的类型要求
  const bytes = Buffer.from(raw);
  const fileName = `liuji-export-${job.id}.${job.format}`;
  return c.body(bytes, 200, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Disposition": `attachment; filename="${fileName}"`,
  });
});
