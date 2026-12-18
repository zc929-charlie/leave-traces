import { getDb } from "../queries/connection";
import { syncChanges } from "@db/schema";

/** 记录一条变更到共享事实源，供增量同步与 SSE 使用。 */
export async function recordChange(input: {
  ownerId?: string | null;
  classId?: string | null;
  entityType: string;
  entityId: string;
  operation: "upsert" | "delete";
  version: number;
}): Promise<number> {
  const db = getDb();
  await db.insert(syncChanges).values({
    ownerId: input.ownerId ?? null,
    classId: input.classId ?? null,
    entityType: input.entityType,
    entityId: input.entityId,
    operation: input.operation,
    version: input.version,
  });
  const rows = await db.query.syncChanges.findFirst({
    orderBy: (t, { desc }) => [desc(t.seq)],
  });
  return rows?.seq ?? 0;
}
