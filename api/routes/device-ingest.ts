import { Hono } from "hono";
import { eq } from "drizzle-orm";
import { getDb } from "../queries/connection";
import { campusDevices, deviceEvents } from "@db/schema";
import { err } from "../lib/errors";
import { openString } from "../lib/crypto-vault";
import { canonicalString, verifyHmac } from "../lib/device-signing";

export const deviceIngestRoutes = new Hono();

/** 允许的时间戳偏差（毫秒），超过视为过期重放。 */
const MAX_SKEW_MS = 5 * 60 * 1000;

/**
 * 设备事件入口。设备用自身对称密钥对原始请求体做 HMAC，
 * 不依赖用户 Bearer，签名本身即设备身份凭证。
 */
deviceIngestRoutes.post("/device-events", async (c) => {
  const deviceId = c.req.header("x-device-id") ?? "";
  const nonce = c.req.header("x-nonce") ?? "";
  const timestamp = c.req.header("x-timestamp") ?? "";
  const signature = c.req.header("x-signature") ?? "";
  if (!deviceId || !nonce || !timestamp || !signature) {
    throw err.badRequest("MISSING_DEVICE_HEADERS", "缺少设备签名所需的请求头");
  }

  // 时间戳新鲜度
  const ts = Number(timestamp);
  if (!Number.isFinite(ts) || Math.abs(Date.now() - ts) > MAX_SKEW_MS) {
    throw err.unauthorized("STALE_TIMESTAMP", "请求时间戳过期或无效");
  }

  const db = getDb();
  const device = await db.query.campusDevices.findFirst({ where: eq(campusDevices.id, deviceId) });
  if (!device || device.status !== "active") {
    throw err.unauthorized("DEVICE_NOT_ACTIVE", "设备不存在或已停用");
  }

  // 必须用原始文本参与验签，保证字节一致
  const rawBody = await c.req.raw.text();
  let payload: Record<string, unknown>;
  try {
    payload = JSON.parse(rawBody) as Record<string, unknown>;
  } catch {
    throw err.badRequest("BAD_JSON", "请求体不是合法 JSON");
  }

  const secret = openString(device.secretEnc);
  const canonical = canonicalString({ deviceId, nonce, timestamp, body: rawBody });
  const valid = verifyHmac(secret, canonical, signature);
  if (!valid) {
    throw err.unauthorized("BAD_SIGNATURE", "设备签名校验失败");
  }

  const eventType = typeof payload.eventType === "string" ? payload.eventType : "capture";
  const mediaId = typeof payload.mediaId === "string" ? payload.mediaId : null;

  const id = crypto.randomUUID();
  try {
    await db.insert(deviceEvents).values({
      id,
      deviceId,
      placeId: device.placeId,
      eventType,
      mediaId,
      nonce,
      signatureValid: true,
      payload,
      occurredAt: new Date(ts),
    });
  } catch (e) {
    // Drizzle 会把驱动错误包装成 "Failed query"，原始错误在 cause 上；
    // MySQL 唯一约束冲突：code=ER_DUP_ENTRY 或 errno=1062。
    const raw =
      e && typeof e === "object" && "cause" in e
        ? (e as { cause?: unknown }).cause
        : e;
    const isDup =
      (raw as { code?: string } | null)?.code === "ER_DUP_ENTRY" ||
      (raw as { errno?: number } | null)?.errno === 1062 ||
      (e as { code?: string } | null)?.code === "ER_DUP_ENTRY";
    if (isDup) {
      throw err.conflict("REPLAY_DETECTED", "该事件已提交过，请勿重复发送");
    }
    throw e;
  }

  await db
    .update(campusDevices)
    .set({ lastSeenAt: new Date(), updatedAt: new Date() })
    .where(eq(campusDevices.id, deviceId));

  return c.json(
    {
      id,
      deviceId,
      placeId: device.placeId,
      eventType,
      mediaId,
      signatureValid: true,
      occurredAt: new Date(ts).toISOString(),
    },
    201,
  );
});
