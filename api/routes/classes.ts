import { Hono } from "hono";
import { z } from "zod";
import { eq, and, or, desc } from "drizzle-orm";
import { getDb } from "../queries/connection";
import { classes, classPermissions, submissions, memories, users } from "@db/schema";
import { requireAuth, authUser } from "../lib/authn";
import { err } from "../lib/errors";
import { parseBody } from "../lib/validate";
import { isoReq } from "../services/serialize";
import { recordChange } from "../lib/changes";

export const classesRoutes = new Hono();
classesRoutes.use("*", requireAuth);

function submissionJson(s: typeof submissions.$inferSelect) {
  return {
    id: s.id,
    classId: s.classId,
    authorId: s.authorId,
    authorName: s.authorName,
    memoryId: s.memoryId,
    title: s.title,
    status: s.status,
    reviewerId: s.reviewerId,
    reviewedAt: s.reviewedAt ? s.reviewedAt.toISOString() : null,
    version: s.version,
    createdAt: isoReq(s.createdAt),
  };
}

/** 校验当前用户是该班成员；不是 → 404（不暴露班级存在性）。 */
async function assertClassMember(classId: string, userId: string) {
  const db = getDb();
  const cls = await db.query.classes.findFirst({ where: eq(classes.id, classId) });
  const meRow = await db.query.users.findFirst({ where: eq(users.id, userId) });
  if (!cls || !meRow || meRow.classId !== classId) throw err.notFound();
  return { cls, me: meRow };
}

async function ensurePermissions(classId: string) {
  const db = getDb();
  const row = await db.query.classPermissions.findFirst({
    where: eq(classPermissions.classId, classId),
  });
  if (row) return row;
  await db.insert(classPermissions).values({ classId });
  return (await db.query.classPermissions.findFirst({
    where: eq(classPermissions.classId, classId),
  }))!;
}

// GET /api/classes/{classId}/submissions（本班成员；member 只能看 approved 或本人）
classesRoutes.get("/:classId/submissions", async (c) => {
  const me = authUser(c);
  const classId = c.req.param("classId");
  const { me: meRow } = await assertClassMember(classId, me.id);
  const db = getDb();
  const cond =
    meRow.role === "class_admin"
      ? eq(submissions.classId, classId)
      : and(
          eq(submissions.classId, classId),
          or(eq(submissions.status, "approved"), eq(submissions.authorId, me.id)),
        );
  const rows = await db
    .select()
    .from(submissions)
    .where(cond)
    .orderBy(desc(submissions.createdAt), desc(submissions.id));
  return c.json({ items: rows.map(submissionJson) });
});

// POST /api/classes/{classId}/submissions（本班成员且允许投稿）
classesRoutes.post("/:classId/submissions", async (c) => {
  const me = authUser(c);
  const classId = c.req.param("classId");
  await assertClassMember(classId, me.id);
  const perms = await ensurePermissions(classId);
  if (!perms.allowSubmit) {
    throw err.forbidden("SUBMIT_NOT_ALLOWED", "班级当前不允许投稿");
  }
  const body = await parseBody(
    c,
    z.object({ memoryId: z.string().min(1), title: z.string().min(1).max(200) }),
  );
  const db = getDb();
  const mem = await db.query.memories.findFirst({ where: eq(memories.id, body.memoryId) });
  if (!mem || mem.ownerId !== me.id) throw err.validation("memoryId 无效或不属于当前用户");
  const id = crypto.randomUUID();
  await db.insert(submissions).values({
    id,
    classId,
    authorId: me.id,
    authorName: me.displayName,
    memoryId: body.memoryId,
    title: body.title,
    status: "pending",
  });
  const row = (await db.query.submissions.findFirst({ where: eq(submissions.id, id) }))!;
  await recordChange({
    ownerId: me.id,
    classId,
    entityType: "submission",
    entityId: id,
    operation: "upsert",
    version: row.version,
  });
  return c.json(submissionJson(row), 201);
});

// POST /api/classes/{classId}/submissions/{id}/review（仅 class_admin）
classesRoutes.post("/:classId/submissions/:id/review", async (c) => {
  const me = authUser(c);
  const classId = c.req.param("classId");
  const { me: meRow } = await assertClassMember(classId, me.id);
  if (meRow.role !== "class_admin") {
    throw err.forbidden("REVIEW_NOT_ALLOWED", "仅班级管理员可审核投稿");
  }
  const body = await parseBody(
    c,
    z.object({
      decision: z.enum(["approved", "rejected"]),
      version: z.number().int().min(1),
    }),
  );
  const db = getDb();
  const row = await db.query.submissions.findFirst({
    where: eq(submissions.id, c.req.param("id")),
  });
  if (!row || row.classId !== classId) throw err.notFound();
  if (row.version !== body.version) {
    throw err.conflict("VERSION_CONFLICT", "版本不一致，请刷新后重试", { version: row.version });
  }
  if (row.status !== "pending") {
    throw err.conflict("ALREADY_REVIEWED", "该投稿已完成审核");
  }
  const newVersion = row.version + 1;
  await db
    .update(submissions)
    .set({
      status: body.decision,
      reviewerId: me.id,
      reviewedAt: new Date(),
      version: newVersion,
      updatedAt: new Date(),
    })
    .where(eq(submissions.id, row.id));
  await recordChange({
    ownerId: row.authorId,
    classId,
    entityType: "submission",
    entityId: row.id,
    operation: "upsert",
    version: newVersion,
  });
  const updated = (await db.query.submissions.findFirst({
    where: eq(submissions.id, row.id),
  }))!;
  return c.json(submissionJson(updated));
});

// GET /api/classes/{classId}/permissions（本班成员）
classesRoutes.get("/:classId/permissions", async (c) => {
  const me = authUser(c);
  const classId = c.req.param("classId");
  await assertClassMember(classId, me.id);
  const perms = await ensurePermissions(classId);
  return c.json({
    allowSubmit: perms.allowSubmit,
    allowReview: perms.allowReview,
    allowDownload: perms.allowDownload,
    version: perms.version,
  });
});

// PUT /api/classes/{classId}/permissions（仅 class_admin）
classesRoutes.put("/:classId/permissions", async (c) => {
  const me = authUser(c);
  const classId = c.req.param("classId");
  const { me: meRow } = await assertClassMember(classId, me.id);
  if (meRow.role !== "class_admin") {
    throw err.forbidden("PERMISSION_DENIED", "仅班级管理员可修改班级权限");
  }
  const body = await parseBody(
    c,
    z.object({
      allowSubmit: z.boolean(),
      allowReview: z.boolean(),
      allowDownload: z.boolean(),
      version: z.number().int().min(1),
    }),
  );
  const db = getDb();
  const perms = await ensurePermissions(classId);
  if (perms.version !== body.version) {
    throw err.conflict("VERSION_CONFLICT", "版本不一致，请刷新后重试", { version: perms.version });
  }
  const newVersion = perms.version + 1;
  await db
    .update(classPermissions)
    .set({
      allowSubmit: body.allowSubmit,
      allowReview: body.allowReview,
      allowDownload: body.allowDownload,
      version: newVersion,
      updatedAt: new Date(),
    })
    .where(eq(classPermissions.classId, classId));
  await recordChange({
    classId,
    entityType: "class_permissions",
    entityId: classId,
    operation: "upsert",
    version: newVersion,
  });
  const updated = (await db.query.classPermissions.findFirst({
    where: eq(classPermissions.classId, classId),
  }))!;
  return c.json({
    allowSubmit: updated.allowSubmit,
    allowReview: updated.allowReview,
    allowDownload: updated.allowDownload,
    version: updated.version,
  });
});
