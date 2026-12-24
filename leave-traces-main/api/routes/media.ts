import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { eq, and } from "drizzle-orm";
import imageSize from "image-size";
import { getDb } from "../queries/connection";
import { media, submissions, memories } from "@db/schema";
import { requireAuth, authUser, verifyAccessToken, loadUser } from "../lib/authn";
import { err } from "../lib/errors";
import { getObjectStore } from "../lib/object-store";

export const mediaRoutes = new Hono();

const MAX_BYTES = 10 * 1024 * 1024; // 10 MB
const MIME_EXT: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

function sniffMime(buf: Uint8Array): string | null {
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return "image/jpeg";
  if (
    buf.length >= 8 &&
    buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47 &&
    buf[4] === 0x0d && buf[5] === 0x0a && buf[6] === 0x1a && buf[7] === 0x0a
  )
    return "image/png";
  if (
    buf.length >= 12 &&
    buf[0] === 0x52 && buf[1] === 0x49 && buf[2] === 0x46 && buf[3] === 0x46 &&
    buf[8] === 0x57 && buf[9] === 0x45 && buf[10] === 0x42 && buf[11] === 0x50
  )
    return "image/webp";
  return null;
}

function mediaJson(m: {
  id: string;
  mimeType: string;
  width: number;
  height: number;
  size: number;
}) {
  return {
    media: {
      id: m.id,
      url: `/api/media/${m.id}/content`,
      mimeType: m.mimeType,
      width: m.width,
      height: m.height,
      size: m.size,
    },
  };
}

// POST /api/media（认证，multipart/form-data）
mediaRoutes.post(
  "/",
  bodyLimit({ maxSize: MAX_BYTES + 512 * 1024, onError: (c) => c.body(null, 413) }),
  requireAuth,
  async (c) => {
    const me = authUser(c);
    const form = await c.req.parseBody();
    const file = form["file"];
    if (!(file instanceof File)) {
      throw err.validation("缺少文件字段 file", { file: "required" }, 400);
    }
    const declared = file.type?.toLowerCase();
    if (!declared || !(declared in MIME_EXT)) {
      throw err.validation("仅支持 JPEG/PNG/WebP 图片", { mimeType: declared ?? "unknown" });
    }
    const buf = new Uint8Array(await file.arrayBuffer());
    if (buf.length > MAX_BYTES) {
      throw err.validation("文件超过 10 MB 上限", { size: buf.length });
    }
    const sniffed = sniffMime(buf);
    if (!sniffed || sniffed !== declared) {
      throw err.validation("文件内容与声明的类型不符", {}, 400);
    }
    let width = 0;
    let height = 0;
    try {
      const dim = imageSize(Buffer.from(buf));
      width = dim.width ?? 0;
      height = dim.height ?? 0;
    } catch {
      throw err.validation("无法解析图片尺寸", {}, 400);
    }
    if (!width || !height) throw err.validation("无法解析图片尺寸", {}, 400);

    const purpose =
      typeof form["purpose"] === "string" ? (form["purpose"] as string) : "memory";
    if (!["memory", "face_enrollment"].includes(purpose)) {
      throw err.validation("purpose 仅支持 memory|face_enrollment");
    }

    const id = crypto.randomUUID();
    const key = `media/${me.id}/${id}.${MIME_EXT[sniffed]}`;
    let saved;
    try {
      saved = await getObjectStore().uploadFile({
        fileContent: buf,
        fileName: key,
        contentType: sniffed,
      });
    } catch (e) {
      const code = (e as { code?: string }).code ?? "STORAGE_UPSTREAM_ERROR";
      throw err.unavailable(code, "对象存储不可用");
    }
    const db = getDb();
    await db.insert(media).values({
      id,
      ownerId: me.id,
      storageKey: saved.key,
      mimeType: sniffed,
      width,
      height,
      size: buf.length,
      purpose,
    });
    const row = (await db.query.media.findFirst({ where: eq(media.id, id) }))!;
    return c.json(mediaJson(row), 201);
  },
);

// GET /api/media/{id}/content（认证；本人媒体，或班级 approved 投稿引用的媒体且当前用户是该班成员）
// 支持 Authorization 头，或 query 参数 access_token（供 <img> 标签使用，私有缓存）
mediaRoutes.get("/:id/content", async (c) => {
  const headerToken = c.req.header("Authorization")?.replace(/^Bearer\s+/i, "");
  const queryToken = c.req.query("access_token");
  const token = headerToken || queryToken;
  if (!token) throw err.unauthorized("缺少访问凭证");
  let me;
  try {
    const payload = verifyAccessToken(token);
    me = await loadUser(payload.sub);
  } catch {
    throw err.unauthorized("访问凭证无效或已过期");
  }
  const id = c.req.param("id");
  const db = getDb();
  const row = await db.query.media.findFirst({ where: eq(media.id, id) });
  if (!row) throw err.notFound();

  let allowed = row.ownerId === me.id;
  if (!allowed && me.classId) {
    // 班级成员可读本班 approved 投稿所引用的媒体
    const mem = await db.query.memories.findFirst({
      where: eq(memories.mediaId, id),
    });
    if (mem) {
      const linked = await db.query.submissions.findFirst({
        where: and(
          eq(submissions.memoryId, mem.id),
          eq(submissions.status, "approved"),
          eq(submissions.classId, me.classId),
        ),
      });
      allowed = !!linked;
    }
  }
  if (!allowed) throw err.notFound(); // 隐藏他人资源 → 404

  let bytes: Uint8Array;
  try {
    bytes = await getObjectStore().readFile({ fileKey: row.storageKey });
  } catch (e) {
    const code = (e as { code?: string }).code ?? "STORAGE_UPSTREAM_ERROR";
    throw err.unavailable(code, "对象存储读取失败");
  }
  c.header("Content-Type", row.mimeType);
  c.header("Cache-Control", "private, max-age=60");
  return c.body(bytes as unknown as ArrayBuffer);
});
