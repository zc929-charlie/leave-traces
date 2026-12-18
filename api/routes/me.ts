import { Hono } from "hono";
import { z } from "zod";
import { eq } from "drizzle-orm";
import { getDb } from "../queries/connection";
import { users, userSettings, consentGrants } from "@db/schema";
import { requireAuth, authUser, ensureSettings, verifyPassword } from "../lib/authn";
import { err } from "../lib/errors";
import { parseBody } from "../lib/validate";
import { recordChange } from "../lib/changes";
import { syncConsents } from "../lib/consent";
import { currentRequestId } from "../lib/requestcontext";
import { buildDeletionPlan, deleteAccount } from "../services/account-deletion";
import { runImport, type ImportMode } from "../services/data-import";

export const meRoutes = new Hono();
meRoutes.use("*", requireAuth);

// PUT /api/me/profile
const profileSchema = z.object({
  displayName: z.string().min(1).max(40),
  major: z.string().max(100),
  bio: z.string().max(300),
  version: z.number().int().min(1),
});

meRoutes.put("/profile", async (c) => {
  const body = await parseBody(c, profileSchema);
  const me = authUser(c);
  const db = getDb();
  const row = await db.query.users.findFirst({ where: eq(users.id, me.id) });
  if (!row) throw err.notFound();
  if (row.version !== body.version) {
    throw err.conflict("VERSION_CONFLICT", "版本不一致，请刷新后重试", {
      version: row.version,
    });
  }
  const newVersion = row.version + 1;
  await db
    .update(users)
    .set({
      displayName: body.displayName,
      major: body.major,
      bio: body.bio,
      version: newVersion,
      updatedAt: new Date(),
    })
    .where(eq(users.id, me.id));
  await recordChange({
    ownerId: me.id,
    entityType: "profile",
    entityId: me.id,
    operation: "upsert",
    version: newVersion,
  });
  const updated = await db.query.users.findFirst({ where: eq(users.id, me.id) });
  return c.json({
    id: updated!.id,
    phone: updated!.phone,
    displayName: updated!.displayName,
    major: updated!.major,
    bio: updated!.bio,
    role: updated!.role,
    classId: updated!.classId,
    version: updated!.version,
  });
});

function settingsJson(s: NonNullable<Awaited<ReturnType<typeof loadSettings>>>) {
  return {
    faceConsent: s.faceConsent,
    blurOthers: s.blurOthers,
    emotionConsent: s.emotionConsent,
    togetherConsent: s.togetherConsent,
    retentionDays: s.retentionDays,
    push: {
      onThisDay: s.pushOnThisDay,
      weekly: s.pushWeekly,
      blindBox: s.pushBlindBox,
      dailyTime: s.pushDailyTime,
      timezone: s.pushTimezone,
    },
    version: s.version,
  };
}

async function loadSettings(userId: string) {
  return ensureSettings(userId);
}

// GET /api/me/settings
meRoutes.get("/settings", async (c) => {
  const s = await loadSettings(authUser(c).id);
  return c.json(settingsJson(s));
});

// GET /api/me/consents：当前账号的分项授权记录
meRoutes.get("/consents", async (c) => {
  const rows = await getDb()
    .select()
    .from(consentGrants)
    .where(eq(consentGrants.userId, authUser(c).id));
  return c.json({
    items: rows.map((r) => ({
      scope: r.scope,
      granted: r.granted,
      source: r.source,
      version: r.version,
      updatedAt: r.createdAt.toISOString(),
    })),
  });
});

// PUT /api/me/settings（完整 settings + version）
const settingsSchema = z.object({
  faceConsent: z.boolean(),
  blurOthers: z.boolean(),
  emotionConsent: z.boolean(),
  togetherConsent: z.boolean(),
  retentionDays: z.number().int().min(1).max(36500).nullable(),
  push: z.object({
    onThisDay: z.boolean(),
    weekly: z.boolean(),
    blindBox: z.boolean(),
    dailyTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "时间格式 HH:mm"),
    timezone: z.string().min(1).max(64),
  }),
  version: z.number().int().min(1),
});

meRoutes.put("/settings", async (c) => {
  const body = await parseBody(c, settingsSchema);
  const me = authUser(c);
  const db = getDb();
  const s = await loadSettings(me.id);
  if (s.version !== body.version) {
    throw err.conflict("VERSION_CONFLICT", "版本不一致，请刷新后重试", { version: s.version });
  }
  const newVersion = s.version + 1;
  await db
    .update(userSettings)
    .set({
      faceConsent: body.faceConsent,
      blurOthers: body.blurOthers,
      emotionConsent: body.emotionConsent,
      togetherConsent: body.togetherConsent,
      retentionDays: body.retentionDays,
      pushOnThisDay: body.push.onThisDay,
      pushWeekly: body.push.weekly,
      pushBlindBox: body.push.blindBox,
      pushDailyTime: body.push.dailyTime,
      pushTimezone: body.push.timezone,
      version: newVersion,
      updatedAt: new Date(),
    })
    .where(eq(userSettings.userId, me.id));
  await recordChange({
    ownerId: me.id,
    entityType: "settings",
    entityId: me.id,
    operation: "upsert",
    version: newVersion,
  });
  // 把分项授权变更同步为可审计的 consent_grants 记录
  await syncConsents(me.id, [
    { scope: "face", granted: body.faceConsent },
    { scope: "emotion", granted: body.emotionConsent },
    { scope: "together", granted: body.togetherConsent },
    { scope: "blur", granted: body.blurOthers },
  ]);
  const updated = await db.query.userSettings.findFirst({
    where: eq(userSettings.userId, me.id),
  });
  return c.json(settingsJson(updated!));
});

// GET /api/me/account/deletion-plan：账号删除影响清单（不执行删除）
meRoutes.get("/account/deletion-plan", async (c) => {
  const plan = await buildDeletionPlan(authUser(c).id);
  return c.json(plan);
});

// DELETE /api/me/account：重新校验密码后删除账号
const deleteAccountSchema = z.object({ password: z.string().min(1).max(200) });

meRoutes.delete("/account", async (c) => {
  const body = await parseBody(c, deleteAccountSchema);
  const me = authUser(c);
  const db = getDb();
  const row = await db.query.users.findFirst({ where: eq(users.id, me.id) });
  if (!row) throw err.notFound();
  const passwordOk = await verifyPassword(body.password, row.passwordHash);
  if (!passwordOk) {
    // 统一 401，不暴露账号细节
    throw err.unauthorized("BAD_CREDENTIALS", "密码校验失败，无法删除账号");
  }
  const ip = c.req.header("x-forwarded-for")?.split(",")[0]?.trim();
  const result = await deleteAccount(me.id, {
    ip,
    requestId: currentRequestId(),
  });
  return c.json({ ok: true, result });
});

// POST /api/me/import：备份导入（preview | merge | overwrite）
const importSchema = z.object({
  mode: z.enum(["preview", "merge", "overwrite"]),
  backup: z.record(z.string(), z.unknown()),
});

meRoutes.post("/import", async (c) => {
  const body = await parseBody(c, importSchema);
  const report = await runImport(authUser(c).id, body.backup, body.mode as ImportMode);
  return c.json(report);
});
