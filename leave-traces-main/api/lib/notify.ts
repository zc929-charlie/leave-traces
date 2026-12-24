/**
 * notify.ts — 应用内通知写入 helper。
 * 与 Web Push 不同，这是站内通知，落库后在通知中心展示。
 */
import { getDb } from "../queries/connection";
import { notifications } from "@db/schema";

export async function createNotification(input: {
  userId: string;
  type: string;
  title: string;
  body?: string | null;
  refType?: string | null;
  refId?: string | null;
}) {
  await getDb().insert(notifications).values({
    id: crypto.randomUUID(),
    userId: input.userId,
    type: input.type,
    title: input.title,
    body: input.body ?? null,
    refType: input.refType ?? null,
    refId: input.refId ?? null,
  });
}
