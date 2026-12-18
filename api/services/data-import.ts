/**
 * 数据备份导入服务（P2-04）。
 *
 * 三种模式：
 * - preview：只分析，不写库，逐条给出将新增 / 冲突 / 跳过。
 * - merge：保留现有数据，按规则判冲突，其余插入并归属当前用户。
 * - overwrite：先清空当前用户的目标 / 里程碑 / 标签 / 记忆，再写入备份。
 *
 * 备份归属通过 backup.profile.id 判断：
 * - 本人备份（profile.id === 当前用户）：保留实体原 id，按 id 判冲突，用于换设备恢复。
 * - 跨账号备份：实体重新生成 id；标签按名称判冲突，目标 / 里程碑作为新增。
 *
 * 纯 JSON 备份不含媒体二进制：记忆引用的媒体若当前用户不拥有，该记忆跳过
 * （media_missing），绝不创建破图。未来版本号拒绝导入，损坏文件不写库。
 */
import { eq } from "drizzle-orm";
import { getDb } from "../queries/connection";
import { goals, milestones, tags, memories, media } from "@db/schema";
import { err } from "../lib/errors";

/** 当前支持的备份格式版本。 */
export const BACKUP_SCHEMA_VERSION = 1;

export type ImportMode = "preview" | "merge" | "overwrite";

export interface ImportItem {
  entity: "memories" | "goals" | "milestones" | "tags";
  id: string;
  title: string;
  status: "insert" | "conflict" | "skip";
  reason?: string;
  targetId: string;
}

export interface ImportReport {
  mode: ImportMode;
  schemaVersion: number;
  isOwnBackup: boolean;
  summary: { insert: number; conflict: number; skip: number };
  items: ImportItem[];
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null;
}

function asArray(v: unknown): unknown[] {
  if (v === undefined) return [];
  if (!Array.isArray(v)) {
    throw err.validation("备份文件结构损坏：实体字段不是数组", { code: "BACKUP_CORRUPT" });
  }
  return v;
}

/** 解析备份并校验格式版本；旧的无版本导出按 version 1 处理。 */
function resolveVersion(backup: Record<string, unknown>): number {
  if (backup.schemaVersion === undefined) return 1;
  const v = backup.schemaVersion;
  if (typeof v !== "number" || !Number.isInteger(v)) {
    throw err.validation("备份格式版本字段无效", { code: "BACKUP_CORRUPT" });
  }
  if (v > BACKUP_SCHEMA_VERSION) {
    throw err.badRequest(
      "BACKUP_VERSION_UNSUPPORTED",
      `备份版本 ${v} 高于当前支持版本 ${BACKUP_SCHEMA_VERSION}，无法导入`,
    );
  }
  return v;
}

export async function runImport(
  userId: string,
  rawBackup: unknown,
  mode: ImportMode,
): Promise<ImportReport> {
  if (!isRecord(rawBackup)) {
    throw err.validation("备份文件不是有效的对象", { code: "BACKUP_CORRUPT" });
  }
  const schemaVersion = resolveVersion(rawBackup);

  const profileId =
    isRecord(rawBackup.profile) && typeof rawBackup.profile.id === "string"
      ? rawBackup.profile.id
      : null;
  const isOwnBackup = profileId === userId;

  const backupGoals = asArray(rawBackup.goals);
  const backupMilestones = asArray(rawBackup.milestones);
  const backupTags = asArray(rawBackup.tags);
  const backupMemories = asArray(rawBackup.memories);

  const db = getDb();

  // 现有数据
  const existingGoalRows = await db.select({ id: goals.id }).from(goals).where(eq(goals.ownerId, userId));
  const existingMsRows = await db.select({ id: milestones.id }).from(milestones).where(eq(milestones.userId, userId));
  const existingTagRows = await db.select({ id: tags.id, name: tags.name }).from(tags).where(eq(tags.userId, userId));
  const existingMemRows = await db.select({ id: memories.id }).from(memories).where(eq(memories.ownerId, userId));
  const ownedMediaRows = await db.select({ id: media.id }).from(media).where(eq(media.ownerId, userId));

  const existingGoalIds = new Set(existingGoalRows.map((r) => r.id));
  const existingMsIds = new Set(existingMsRows.map((r) => r.id));
  const existingTagIds = new Set(existingTagRows.map((r) => r.id));
  const existingTagNames = new Set(existingTagRows.map((r) => r.name));
  const existingMemIds = new Set(existingMemRows.map((r) => r.id));
  const ownedMedia = new Set(ownedMediaRows.map((r) => r.id));

  const items: ImportItem[] = [];

  // overwrite 先清空当前用户的四类实体（preview 不写）
  if (mode === "overwrite") {
    await db.delete(memories).where(eq(memories.ownerId, userId));
    await db.delete(goals).where(eq(goals.ownerId, userId));
    await db.delete(milestones).where(eq(milestones.userId, userId));
    await db.delete(tags).where(eq(tags.userId, userId));
  }

  function pushItem(
    entity: ImportItem["entity"],
    backupId: string,
    title: string,
    status: ImportItem["status"],
    targetId: string,
    reason?: string,
  ) {
    items.push({ entity, id: backupId, title, status, reason, targetId });
  }

  /** 计算目标 id：本人保留原 id，跨账号生成新 id。 */
  function resolveTargetId(backupId: string): string {
    return isOwnBackup ? backupId : crypto.randomUUID();
  }

  // ---- 标签 ----
  for (const r of backupTags) {
    if (!isRecord(r) || typeof r.id !== "string" || typeof r.name !== "string") {
      pushItem("tags", "", "", "skip", "", "invalid_record");
      continue;
    }
    const conflict = isOwnBackup
      ? existingTagIds.has(r.id)
      : existingTagNames.has(r.name);
    if (mode !== "overwrite" && conflict) {
      pushItem("tags", r.id, r.name, "conflict", r.id, isOwnBackup ? "id_exists" : "name_exists");
      continue;
    }
    pushItem("tags", r.id, r.name, "insert", resolveTargetId(r.id));
  }

  // ---- 里程碑 ----
  for (const r of backupMilestones) {
    if (!isRecord(r) || typeof r.id !== "string" || typeof r.title !== "string" || typeof r.date !== "string") {
      pushItem("milestones", "", "", "skip", "", "invalid_record");
      continue;
    }
    if (mode !== "overwrite" && isOwnBackup && existingMsIds.has(r.id)) {
      pushItem("milestones", r.id, r.title, "conflict", r.id, "id_exists");
      continue;
    }
    pushItem("milestones", r.id, r.title, "insert", resolveTargetId(r.id));
  }

  // ---- 目标 ----
  for (const r of backupGoals) {
    if (!isRecord(r) || typeof r.id !== "string" || typeof r.title !== "string") {
      pushItem("goals", "", "", "skip", "", "invalid_record");
      continue;
    }
    if (mode !== "overwrite" && isOwnBackup && existingGoalIds.has(r.id)) {
      pushItem("goals", r.id, r.title, "conflict", r.id, "id_exists");
      continue;
    }
    pushItem("goals", r.id, r.title, "insert", resolveTargetId(r.id));
  }

  // ---- 记忆（校验媒体归属与日期）----
  for (const r of backupMemories) {
    if (!isRecord(r) || typeof r.id !== "string" || typeof r.mediaId !== "string" || typeof r.title !== "string") {
      pushItem("memories", "", "", "skip", "", "invalid_record");
      continue;
    }
    if (!ownedMedia.has(r.mediaId)) {
      pushItem("memories", r.id, r.title, "skip", r.id, "media_missing");
      continue;
    }
    if (r.capturedAt !== undefined && Number.isNaN(new Date(String(r.capturedAt)).getTime())) {
      pushItem("memories", r.id, r.title, "skip", r.id, "bad_date");
      continue;
    }
    if (mode !== "overwrite" && isOwnBackup && existingMemIds.has(r.id)) {
      pushItem("memories", r.id, r.title, "conflict", r.id, "id_exists");
      continue;
    }
    pushItem("memories", r.id, r.title, "insert", resolveTargetId(r.id));
  }

  // ---- 执行写入（preview 不写）----
  if (mode !== "preview") {
    const toInsert = items.filter((i) => i.status === "insert");
    try {
      // 建立备份 id -> 备份记录的索引，便于取字段
      const recordByBackupId = (list: unknown[]) => {
        const map = new Map<string, Record<string, unknown>>();
        for (const r of list) {
          if (isRecord(r) && typeof r.id === "string") map.set(r.id, r);
        }
        return map;
      };
      const tagMap = recordByBackupId(backupTags);
      const msMap = recordByBackupId(backupMilestones);
      const goalMap = recordByBackupId(backupGoals);
      const memMap = recordByBackupId(backupMemories);

      for (const item of toInsert) {
        if (item.entity === "tags") {
          const r = tagMap.get(item.id);
          if (!r) continue;
          await db.insert(tags).values({
            id: item.targetId,
            userId,
            name: String(r.name),
            color: typeof r.color === "string" ? r.color : null,
          });
        } else if (item.entity === "milestones") {
          const r = msMap.get(item.id);
          if (!r) continue;
          await db.insert(milestones).values({
            id: item.targetId,
            userId,
            title: String(r.title),
            date: String(r.date),
            memoryId: typeof r.memoryId === "string" ? r.memoryId : null,
            kind: typeof r.kind === "string" ? r.kind : "milestone",
          });
        } else if (item.entity === "goals") {
          const r = goalMap.get(item.id);
          if (!r) continue;
          await db.insert(goals).values({
            id: item.targetId,
            ownerId: userId,
            title: String(r.title),
            category: typeof r.category === "string" ? r.category : "成长",
            deadline: typeof r.deadline === "string" ? r.deadline : null,
            progress: typeof r.progress === "number" ? r.progress : 0,
            next: typeof r.next === "string" ? r.next : null,
            color: typeof r.color === "string" ? r.color : null,
          });
        } else if (item.entity === "memories") {
          const r = memMap.get(item.id);
          if (!r) continue;
          await db.insert(memories).values({
            id: item.targetId,
            ownerId: userId,
            mediaId: String(r.mediaId),
            capturedAt: new Date(String(r.capturedAt)),
            title: String(r.title),
            note: typeof r.note === "string" ? r.note : null,
            location: typeof r.location === "string" ? r.location : null,
            mood: typeof r.mood === "string" ? r.mood : null,
            tag: typeof r.tag === "string" ? r.tag : null,
          });
        }
      }
    } catch (e) {
      const raw =
        e && typeof e === "object" && "cause" in e
          ? (e as { cause?: { message?: string; code?: string } }).cause
          : (e as { message?: string; code?: string });
      throw err.validation(`导入写入失败：${raw?.message ?? (e instanceof Error ? e.message : String(e))}`, {
        code: "IMPORT_WRITE_FAILED",
        upstream: raw?.code,
      });
    }
  }

  const summary = items.reduce(
    (acc, i) => {
      acc[i.status] += 1;
      return acc;
    },
    { insert: 0, conflict: 0, skip: 0 },
  );

  return { mode, schemaVersion, isOwnBackup, summary, items };
}
