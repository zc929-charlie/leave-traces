import { eq, asc } from "drizzle-orm";
import { getDb } from "../queries/connection";
import {
  exportJobs,
  memories,
  goals,
  milestones,
  tags,
  users,
} from "@db/schema";
import { err } from "../lib/errors";
import { getObjectStore } from "../lib/object-store";
import { isoReq } from "./serialize";

export function exportJobJson(j: typeof exportJobs.$inferSelect) {
  return {
    id: j.id,
    format: j.format,
    scope: j.scope,
    exportStatus: j.status,
    resultKey: j.resultKey,
    errorMessage: j.errorMessage,
    createdAt: isoReq(j.requestedAt),
    finishedAt: j.finishedAt ? isoReq(j.finishedAt) : null,
  };
}

export async function listExportJobs(userId: string) {
  return getDb()
    .select()
    .from(exportJobs)
    .where(eq(exportJobs.userId, userId))
    .orderBy(asc(exportJobs.requestedAt));
}

export async function getOwnedExportJob(userId: string, id: string) {
  const row = await getDb().query.exportJobs.findFirst({ where: eq(exportJobs.id, id) });
  if (!row || row.userId !== userId) throw err.notFound();
  return row;
}

export async function createExportJob(
  userId: string,
  data: { format: string; scope?: string },
) {
  if (!["json", "pdf", "zip"].includes(data.format)) {
    throw err.badRequest("BAD_FORMAT", "仅支持 json、pdf、zip 导出格式");
  }
  const db = getDb();
  const id = crypto.randomUUID();
  await db.insert(exportJobs).values({
    id,
    userId,
    format: data.format,
    scope: data.scope ?? "all",
  });
  return (await db.query.exportJobs.findFirst({ where: eq(exportJobs.id, id) }))!;
}

/**
 * 真实处理一个导出任务。
 * json：聚合用户资料与全部业务数据，生成 JSON 文件并持久化到对象存储。
 * pdf/zip：本地缺少中文字体与打包依赖，明确标记失败，绝不伪造成功文件。
 */
export async function processExportJob(job: typeof exportJobs.$inferSelect) {
  const db = getDb();
  if (job.format !== "json") {
    await db
      .update(exportJobs)
      .set({
        status: "failed",
        errorMessage: "当前环境未配置中文字体/打包组件，pdf、zip 导出暂不可用，请使用 json 导出。",
        finishedAt: new Date(),
      })
      .where(eq(exportJobs.id, job.id));
    return;
  }

  await db
    .update(exportJobs)
    .set({ status: "processing" })
    .where(eq(exportJobs.id, job.id));

  try {
    const user = await db.query.users.findFirst({ where: eq(users.id, job.userId) });
    const [memRows, goalRows, milestoneRows, tagRows] = await Promise.all([
      db.select().from(memories).where(eq(memories.ownerId, job.userId)),
      db.select().from(goals).where(eq(goals.ownerId, job.userId)),
      db.select().from(milestones).where(eq(milestones.userId, job.userId)),
      db.select().from(tags).where(eq(tags.userId, job.userId)),
    ]);

    const bundle = {
      exportedAt: new Date().toISOString(),
      app: "留迹",
      profile: user
        ? {
            id: user.id,
            phone: user.phone,
            displayName: user.displayName,
            major: user.major,
            bio: user.bio,
          }
        : null,
      memories: memRows.map((m) => ({ ...m, createdAt: isoReq(m.createdAt), updatedAt: isoReq(m.updatedAt) })),
      goals: goalRows.map((g) => ({ ...g, createdAt: isoReq(g.createdAt), updatedAt: isoReq(g.updatedAt) })),
      milestones: milestoneRows.map((m) => ({ ...m, createdAt: isoReq(m.createdAt), updatedAt: isoReq(m.updatedAt) })),
      tags: tagRows.map((t) => ({ ...t, createdAt: isoReq(t.createdAt), updatedAt: isoReq(t.updatedAt) })),
    };

    const bytes = Buffer.from(JSON.stringify(bundle, null, 2), "utf8");
    const store = getObjectStore();
    const uploaded = await store.uploadFile({
      fileContent: bytes,
      fileName: `export-${job.id}.json`,
      contentType: "application/json; charset=utf-8",
    });

    await db
      .update(exportJobs)
      .set({
        status: "succeeded",
        resultKey: uploaded.key,
        errorMessage: null,
        finishedAt: new Date(),
      })
      .where(eq(exportJobs.id, job.id));
  } catch (e) {
    await db
      .update(exportJobs)
      .set({
        status: "failed",
        errorMessage: e instanceof Error ? e.message.slice(0, 300) : "导出失败",
        finishedAt: new Date(),
      })
      .where(eq(exportJobs.id, job.id));
  }
}

/** 取出所有待处理任务并逐个处理，供调度 tick 调用。 */
export async function processDueExportJobs() {
  const db = getDb();
  const pending = await db
    .select()
    .from(exportJobs)
    .where(eq(exportJobs.status, "pending"));
  for (const job of pending) {
    await processExportJob(job);
  }
}
