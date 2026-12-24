import { eq, lte, and, isNotNull } from "drizzle-orm";
import { getDb } from "../queries/connection";
import {
  futureLetters,
  matchCandidates,
  userSettings,
  media,
} from "@db/schema";
import { createNotification } from "../lib/notify";
import { getObjectStore } from "../lib/object-store";

/** 到期未来信：waiting → delivered，并写入站内通知。 */
export async function deliverDueLetters(now = new Date()): Promise<number> {
  const db = getDb();
  const due = await db
    .select()
    .from(futureLetters)
    .where(and(eq(futureLetters.status, "waiting"), lte(futureLetters.deliverAt, now)));
  for (const letter of due) {
    await db
      .update(futureLetters)
      .set({ status: "delivered", deliveredAt: now })
      .where(eq(futureLetters.id, letter.id));
    await createNotification({
      userId: letter.userId,
      type: "letter_delivered",
      title: "你有一封未来信已送达",
      body: letter.content.slice(0, 60),
      refType: "letter",
      refId: letter.id,
    });
  }
  return due.length;
}

/** 过期候选：pending（且 expiresAt 已到）→ expired。 */
export async function expireCandidates(now = new Date()): Promise<number> {
  const db = getDb();
  const due = await db
    .select()
    .from(matchCandidates)
    .where(
      and(
        eq(matchCandidates.status, "pending"),
        isNotNull(matchCandidates.expiresAt),
        lte(matchCandidates.expiresAt, now),
      ),
    );
  for (const c of due) {
    await db
      .update(matchCandidates)
      .set({ status: "expired", updatedAt: now })
      .where(eq(matchCandidates.id, c.id));
  }
  return due.length;
}

/** 保留期治理：删除超过用户 retentionDays 的媒体记录与存储文件。 */
export async function enforceRetention(now = new Date()): Promise<number> {
  const db = getDb();
  const settingsList = await db
    .select()
    .from(userSettings)
    .where(isNotNull(userSettings.retentionDays));
  const store = getObjectStore();
  let deleted = 0;
  for (const s of settingsList) {
    if (!s.retentionDays) continue;
    const cutoff = new Date(now.getTime() - s.retentionDays * 86400_000);
    const old = await db
      .select()
      .from(media)
      .where(and(eq(media.ownerId, s.userId), lte(media.createdAt, cutoff)));
    for (const m of old) {
      try {
        await store.deleteFile({ fileKey: m.storageKey });
      } catch {
        // 存储文件删除失败不阻断数据库记录清理
      }
      await db.delete(media).where(eq(media.id, m.id));
      deleted += 1;
    }
  }
  return deleted;
}

/** 一次完整调度 tick，汇总各项处理数量。 */
export async function runScheduledTick(now = new Date()) {
  const deliveredLetters = await deliverDueLetters(now);
  const expiredCandidates = await expireCandidates(now);
  const deletedMedia = await enforceRetention(now);
  return {
    deliveredLetters,
    expiredCandidates,
    deletedMedia,
    ranAt: now.toISOString(),
  };
}
