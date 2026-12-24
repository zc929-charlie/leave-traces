import { Hono } from "hono";
import { z } from "zod";
import { eq } from "drizzle-orm";
import { getDb } from "../queries/connection";
import { faceTemplates, media } from "@db/schema";
import { requireAuth, authUser, ensureSettings } from "../lib/authn";
import { err } from "../lib/errors";
import { parseBody } from "../lib/validate";
import { assertFaceModelAvailable } from "../lib/face";
import { rateLimit } from "../lib/ratelimit";

export const faceRoutes = new Hono();
faceRoutes.use("*", requireAuth);

async function assertFaceConsent(userId: string) {
  const s = await ensureSettings(userId);
  if (!s.faceConsent) {
    throw err.forbidden("FACE_CONSENT_REQUIRED", "请先在设置中开启人脸授权");
  }
}

async function assertOwnedMedia(userId: string, mediaId: string) {
  const m = await getDb().query.media.findFirst({ where: eq(media.id, mediaId) });
  if (!m || m.ownerId !== userId) throw err.notFound();
  return m;
}

// POST /api/face/enrollment（认证 + faceConsent）
faceRoutes.post(
  "/enrollment",
  rateLimit({ key: "face-enroll", max: 30, windowMs: 10 * 60_000 }),
  async (c) => {
    const me = authUser(c);
    const body = await parseBody(
      c,
      z.object({
        mediaId: z.string().min(1),
        replace: z.boolean().optional(),
        version: z.number().int().min(1).optional(),
      }),
    );
    await assertFaceConsent(me.id);
    await assertOwnedMedia(me.id, body.mediaId);
    // 无真实模型时明确 503，绝不伪造 embedding 或相似度
    assertFaceModelAvailable();
    throw err.unavailable("FACE_MODEL_UNAVAILABLE", "人脸模型未配置或不可用");
  },
);

// DELETE /api/face/enrollment（认证）—— 永久删除模板与关联中间特征，不依赖模型可用性
faceRoutes.delete("/enrollment", async (c) => {
  const me = authUser(c);
  const db = getDb();
  await db.delete(faceTemplates).where(eq(faceTemplates.userId, me.id));
  return c.body(null, 204);
});

// POST /api/face/match（认证 + faceConsent）
faceRoutes.post(
  "/match",
  rateLimit({ key: "face-match", max: 60, windowMs: 10 * 60_000 }),
  async (c) => {
    const me = authUser(c);
    const body = await parseBody(c, z.object({ mediaId: z.string().min(1) }));
    await assertFaceConsent(me.id);
    await assertOwnedMedia(me.id, body.mediaId);
    const db = getDb();
    const tpl = await db.query.faceTemplates.findFirst({
      where: eq(faceTemplates.userId, me.id),
    });
    if (!tpl) {
      throw err.conflict("FACE_NOT_ENROLLED", "尚未归档人脸模板");
    }
    // 有模板但无模型：真实匹配不可执行，明确 503
    assertFaceModelAvailable();
    throw err.unavailable("FACE_MODEL_UNAVAILABLE", "人脸模型未配置或不可用");
  },
);
