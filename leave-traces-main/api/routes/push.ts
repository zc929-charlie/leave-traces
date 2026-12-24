import { Hono } from "hono";
import { z } from "zod";
import { eq } from "drizzle-orm";
import { getDb } from "../queries/connection";
import { pushSubscriptions, pushDispatchRuns, pushDispatchItems, userSettings } from "@db/schema";
import { requireAuth, authUser } from "../lib/authn";
import { err } from "../lib/errors";
import { parseBody } from "../lib/validate";
import { vapidPublicKey, isPushConfigured, sendPush } from "../lib/push";

export const pushRoutes = new Hono();

// GET /api/push/vapid-public-key（公开）
pushRoutes.get("/vapid-public-key", async (c) => {
  return c.json({ publicKey: vapidPublicKey() });
});

const authed = new Hono();
authed.use("*", requireAuth);

// POST /api/push/subscriptions（认证；按 endpoint 唯一并绑定当前用户）
authed.post("/subscriptions", async (c) => {
  const me = authUser(c);
  const body = await parseBody(
    c,
    z.object({
      endpoint: z.string().url().max(768),
      keys: z.object({ p256dh: z.string().min(1), auth: z.string().min(1) }),
    }),
  );
  const db = getDb();
  const existing = await db.query.pushSubscriptions.findFirst({
    where: eq(pushSubscriptions.endpoint, body.endpoint),
  });
  if (existing) {
    // 同一 endpoint：重新绑定到当前用户并更新密钥
    await db
      .update(pushSubscriptions)
      .set({ userId: me.id, p256dh: body.keys.p256dh, auth: body.keys.auth })
      .where(eq(pushSubscriptions.id, existing.id));
    return c.json({ id: existing.id }, 201);
  }
  const id = crypto.randomUUID();
  await db.insert(pushSubscriptions).values({
    id,
    userId: me.id,
    endpoint: body.endpoint,
    p256dh: body.keys.p256dh,
    auth: body.keys.auth,
  });
  return c.json({ id }, 201);
});

// DELETE /api/push/subscriptions（认证）
authed.delete("/subscriptions", async (c) => {
  const me = authUser(c);
  const body = await parseBody(c, z.object({ endpoint: z.string().url() }));
  const db = getDb();
  const row = await db.query.pushSubscriptions.findFirst({
    where: eq(pushSubscriptions.endpoint, body.endpoint),
  });
  if (!row || row.userId !== me.id) throw err.notFound();
  await db.delete(pushSubscriptions).where(eq(pushSubscriptions.id, row.id));
  return c.body(null, 204);
});

pushRoutes.route("/", authed);

const PREF_KEY: Record<string, "pushOnThisDay" | "pushWeekly" | "pushBlindBox"> = {
  daily: "pushWeekly", // daily 沿用每日时间设置；盲盒类型独立开关
  weekly: "pushWeekly",
  on_this_day: "pushOnThisDay",
};

const PAYLOADS: Record<string, { title: string; body: string }> = {
  daily: { title: "留迹 · 每日提醒", body: "今天也值得记录。打开留迹，留下此刻。" },
  weekly: { title: "留迹 · 每周回顾", body: "这一周的记忆已经整理好，来看看你的时光曲线。" },
  on_this_day: { title: "留迹 · 那年今日", body: "去年的今天，你留下了这些足迹。" },
};

// POST /api/internal/push/dispatch（内部调度器；X-Dispatch-Secret 保护）
export const dispatchRoutes = new Hono();
dispatchRoutes.post("/dispatch", async (c) => {
  const provided = c.req.header("X-Dispatch-Secret");
  if (!provided) throw err.unauthorized("DISPATCH_SECRET_REQUIRED", "缺少调度密钥");
  const secret = process.env.PUSH_DISPATCH_SECRET;
  if (!secret) throw err.unavailable("PUSH_NOT_CONFIGURED", "调度密钥未配置");
  if (provided !== secret) throw err.forbidden("DISPATCH_SECRET_INVALID", "调度密钥无效");

  const body = await parseBody(
    c,
    z.object({
      type: z.enum(["daily", "weekly", "on_this_day"]),
      scheduledFor: z.string().min(1),
    }),
  );
  if (!isPushConfigured()) {
    throw err.unavailable("PUSH_NOT_CONFIGURED", "推送未配置，无法真实发送");
  }
  const db = getDb();

  // 幂等：同一 type + scheduledFor 复用同一个 run，不重复发送
  const existingRun = await db.query.pushDispatchRuns.findFirst({
    where: (t, { and: a, eq: e }) =>
      a(e(t.type, body.type), e(t.scheduledFor, body.scheduledFor)),
  });
  if (existingRun) {
    return c.json(
      {
        dispatched: existingRun.dispatched,
        expiredRemoved: existingRun.expiredRemoved,
        runId: existingRun.id,
      },
      202,
    );
  }

  const runId = crypto.randomUUID();
  await db.insert(pushDispatchRuns).values({ id: runId, type: body.type, scheduledFor: body.scheduledFor });

  // 选出开启对应偏好的用户的订阅
  const prefKey = PREF_KEY[body.type];
  const subs = await db.select().from(pushSubscriptions);
  const settingsRows = await db.select().from(userSettings);
  const prefMap = new Map(settingsRows.map((s) => [s.userId, s]));
  const targets = subs.filter((s) => {
    const pref = prefMap.get(s.userId);
    if (!pref) return false;
    if (body.type === "daily") return pref.pushWeekly || pref.pushOnThisDay || pref.pushBlindBox;
    return pref[prefKey];
  });

  let dispatched = 0;
  let failed = 0;
  let expiredRemoved = 0;
  for (const sub of targets) {
    const result = await sendPush(
      { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
      { ...PAYLOADS[body.type], type: body.type, scheduledFor: body.scheduledFor },
    );
    if (result.status === "sent") dispatched++;
    else if (result.status === "expired") {
      expiredRemoved++;
      await db.delete(pushSubscriptions).where(eq(pushSubscriptions.id, sub.id));
    } else failed++;
    await db.insert(pushDispatchItems).values({
      id: crypto.randomUUID(),
      runId,
      subscriptionId: sub.id,
      status: result.status,
    });
  }
  await db
    .update(pushDispatchRuns)
    .set({ dispatched, failed, expiredRemoved })
    .where(eq(pushDispatchRuns.id, runId));

  return c.json({ dispatched, expiredRemoved, runId }, 202);
});
