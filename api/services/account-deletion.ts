/**
 * 账号删除服务。
 * 先给出影响清单（将删除 / 依法保留），确认并重新校验密码后，
 * 清理归属当前用户的全部业务数据与存储文件，最后删除用户记录；
 * 审计日志保留，但不含照片正文、令牌、密钥或完整手机号。
 */
import { eq, inArray, or, and } from "drizzle-orm";
import { getDb } from "../queries/connection";
import {
  users,
  userSettings,
  refreshTokens,
  media,
  memories,
  goals,
  faceTemplates,
  emotionAnalyses,
  conversations,
  messages,
  pushSubscriptions,
  submissions,
  orders,
  payments,
  consentGrants,
  matchCandidates,
  personShareGrants,
  milestones,
  tags,
  notifications,
  exportJobs,
  futureLetters,
  idempotencyKeys,
  clientMutations,
  syncChanges,
} from "@db/schema";
import { getObjectStore } from "../lib/object-store";
import { writeAudit } from "../lib/audit-log";

async function countRows<T>(q: Promise<T[]>): Promise<number> {
  return (await q).length;
}

export interface DeletionPlan {
  willDelete: Record<string, number>;
  storageFiles: number;
  approvedSubmissions: number;
  willRetain: string[];
}

const WILL_RETAIN = [
  "审计日志：仅保留操作类型、结果与时间，不含照片正文、令牌、密钥或完整手机号。",
  "学校、校区、地点、设备及设备事件等校方数据。",
  "班级与班级权限设置本身。",
  "推送调度的运行记录（不含消息正文）。",
];

export async function buildDeletionPlan(userId: string): Promise<DeletionPlan> {
  const db = getDb();

  const convRows = await db
    .select({ id: conversations.id })
    .from(conversations)
    .where(eq(conversations.ownerId, userId));
  const convIds = convRows.map((r) => r.id);

  const ordRows = await db
    .select({ id: orders.id })
    .from(orders)
    .where(eq(orders.ownerId, userId));
  const ordIds = ordRows.map((r) => r.id);

  const willDelete: Record<string, number> = {};
  willDelete.memories = await countRows(
    db.select({ id: memories.id }).from(memories).where(eq(memories.ownerId, userId)),
  );
  willDelete.media = await countRows(
    db.select({ id: media.id }).from(media).where(eq(media.ownerId, userId)),
  );
  willDelete.goals = await countRows(
    db.select({ id: goals.id }).from(goals).where(eq(goals.ownerId, userId)),
  );
  willDelete.milestones = await countRows(
    db.select({ id: milestones.id }).from(milestones).where(eq(milestones.userId, userId)),
  );
  willDelete.tags = await countRows(
    db.select({ id: tags.id }).from(tags).where(eq(tags.userId, userId)),
  );
  willDelete.futureLetters = await countRows(
    db.select({ id: futureLetters.id }).from(futureLetters).where(eq(futureLetters.userId, userId)),
  );
  willDelete.conversations = convIds.length;
  willDelete.messages = convIds.length
    ? await countRows(
        db.select({ id: messages.id }).from(messages).where(inArray(messages.conversationId, convIds)),
      )
    : 0;
  willDelete.emotionAnalyses = await countRows(
    db.select({ id: emotionAnalyses.id }).from(emotionAnalyses).where(eq(emotionAnalyses.ownerId, userId)),
  );
  willDelete.faceTemplates = await countRows(
    db.select({ userId: faceTemplates.userId }).from(faceTemplates).where(eq(faceTemplates.userId, userId)),
  );
  willDelete.submissions = await countRows(
    db.select({ id: submissions.id }).from(submissions).where(eq(submissions.authorId, userId)),
  );
  willDelete.orders = ordIds.length;
  willDelete.payments = ordIds.length
    ? await countRows(
        db.select({ id: payments.id }).from(payments).where(inArray(payments.orderId, ordIds)),
      )
    : 0;
  willDelete.pushSubscriptions = await countRows(
    db.select({ id: pushSubscriptions.id }).from(pushSubscriptions).where(eq(pushSubscriptions.userId, userId)),
  );
  willDelete.notifications = await countRows(
    db.select({ id: notifications.id }).from(notifications).where(eq(notifications.userId, userId)),
  );
  willDelete.consentGrants = await countRows(
    db.select({ id: consentGrants.id }).from(consentGrants).where(eq(consentGrants.userId, userId)),
  );
  willDelete.matchCandidates = await countRows(
    db.select({ id: matchCandidates.id }).from(matchCandidates).where(eq(matchCandidates.userId, userId)),
  );
  willDelete.personShareGrants = await countRows(
    db
      .select({ id: personShareGrants.id })
      .from(personShareGrants)
      .where(
        or(
          eq(personShareGrants.ownerUserId, userId),
          eq(personShareGrants.otherUserId, userId),
        ),
      ),
  );
  willDelete.userSettings = await countRows(
    db.select({ userId: userSettings.userId }).from(userSettings).where(eq(userSettings.userId, userId)),
  );
  willDelete.refreshTokens = await countRows(
    db.select({ id: refreshTokens.id }).from(refreshTokens).where(eq(refreshTokens.userId, userId)),
  );
  willDelete.idempotencyKeys = await countRows(
    db.select({ id: idempotencyKeys.id }).from(idempotencyKeys).where(eq(idempotencyKeys.userId, userId)),
  );
  willDelete.clientMutations = await countRows(
    db.select({ id: clientMutations.id }).from(clientMutations).where(eq(clientMutations.userId, userId)),
  );
  willDelete.syncChanges = await countRows(
    db.select({ seq: syncChanges.seq }).from(syncChanges).where(eq(syncChanges.ownerId, userId)),
  );

  const mediaKeyRows = await db
    .select({ k: media.storageKey })
    .from(media)
    .where(eq(media.ownerId, userId));
  const exportKeyRows = await db
    .select({ k: exportJobs.resultKey })
    .from(exportJobs)
    .where(eq(exportJobs.userId, userId));
  const storageFiles =
    mediaKeyRows.length + exportKeyRows.filter((r) => r.k).length;

  const approvedSubmissions = await countRows(
    db
      .select({ id: submissions.id })
      .from(submissions)
      .where(
        and(eq(submissions.authorId, userId), eq(submissions.status, "approved")),
      ),
  );

  return {
    willDelete,
    storageFiles,
    approvedSubmissions,
    willRetain: WILL_RETAIN,
  };
}

export interface DeletionResult {
  deleted: Record<string, number>;
  storage: { deleted: number; failed: number };
}

export async function deleteAccount(
  userId: string,
  meta: { ip?: string; requestId?: string } = {},
): Promise<DeletionResult> {
  const db = getDb();
  const plan = await buildDeletionPlan(userId);

  // 1. 先删除存储文件（best-effort，失败计数但不阻断数据库清理）
  const mediaKeyRows = await db
    .select({ k: media.storageKey })
    .from(media)
    .where(eq(media.ownerId, userId));
  const exportKeyRows = await db
    .select({ k: exportJobs.resultKey })
    .from(exportJobs)
    .where(eq(exportJobs.userId, userId));
  const keys = [
    ...mediaKeyRows.map((r) => r.k),
    ...exportKeyRows.map((r) => r.k).filter((k): k is string => !!k),
  ];
  const store = getObjectStore();
  let storageDeleted = 0;
  let storageFailed = 0;
  for (const key of keys) {
    try {
      await store.deleteFile({ fileKey: key });
      storageDeleted += 1;
    } catch {
      storageFailed += 1;
    }
  }

  // 2. 间接依赖：先删消息、支付
  const convRows = await db
    .select({ id: conversations.id })
    .from(conversations)
    .where(eq(conversations.ownerId, userId));
  const convIds = convRows.map((r) => r.id);
  if (convIds.length) {
    await db.delete(messages).where(inArray(messages.conversationId, convIds));
  }

  const ordRows = await db
    .select({ id: orders.id })
    .from(orders)
    .where(eq(orders.ownerId, userId));
  const ordIds = ordRows.map((r) => r.id);
  if (ordIds.length) {
    await db.delete(payments).where(inArray(payments.orderId, ordIds));
  }

  // 3. 归属当前用户的业务表
  await db.delete(memories).where(eq(memories.ownerId, userId));
  await db.delete(media).where(eq(media.ownerId, userId));
  await db.delete(goals).where(eq(goals.ownerId, userId));
  await db.delete(milestones).where(eq(milestones.userId, userId));
  await db.delete(tags).where(eq(tags.userId, userId));
  await db.delete(futureLetters).where(eq(futureLetters.userId, userId));
  await db.delete(conversations).where(eq(conversations.ownerId, userId));
  await db.delete(emotionAnalyses).where(eq(emotionAnalyses.ownerId, userId));
  await db.delete(faceTemplates).where(eq(faceTemplates.userId, userId));
  await db.delete(submissions).where(eq(submissions.authorId, userId));
  await db.delete(orders).where(eq(orders.ownerId, userId));
  await db.delete(pushSubscriptions).where(eq(pushSubscriptions.userId, userId));
  await db.delete(notifications).where(eq(notifications.userId, userId));
  await db.delete(consentGrants).where(eq(consentGrants.userId, userId));
  await db.delete(matchCandidates).where(eq(matchCandidates.userId, userId));
  await db
    .delete(personShareGrants)
    .where(
      or(
        eq(personShareGrants.ownerUserId, userId),
        eq(personShareGrants.otherUserId, userId),
      ),
    );
  await db.delete(userSettings).where(eq(userSettings.userId, userId));
  await db.delete(refreshTokens).where(eq(refreshTokens.userId, userId));
  await db.delete(idempotencyKeys).where(eq(idempotencyKeys.userId, userId));
  await db.delete(clientMutations).where(eq(clientMutations.userId, userId));
  await db.delete(syncChanges).where(eq(syncChanges.ownerId, userId));

  // 4. 审计保留（在删除用户之前写入）
  await writeAudit({
    userId,
    action: "account.delete",
    result: "success",
    ip: meta.ip,
    requestId: meta.requestId,
    details: {
      deleted: plan.willDelete,
      storageFiles: keys.length,
      storageFailed,
    },
  });

  // 5. 最后删除用户
  await db.delete(users).where(eq(users.id, userId));

  return {
    deleted: plan.willDelete,
    storage: { deleted: storageDeleted, failed: storageFailed },
  };
}
