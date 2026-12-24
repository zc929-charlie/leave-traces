import { Hono } from "hono";
import { z } from "zod";
import { eq, and, gte, lt } from "drizzle-orm";
import { getDb } from "../queries/connection";
import { emotionAnalyses, media, memories } from "@db/schema";
import { requireAuth, authUser, ensureSettings } from "../lib/authn";
import { err } from "../lib/errors";
import { parseBody } from "../lib/validate";
import { assertEmotionModelAvailable } from "../lib/face";
import { rateLimit } from "../lib/ratelimit";

export const analysisRoutes = new Hono();
analysisRoutes.use("*", requireAuth);

// POST /api/analysis/emotion（认证 + emotionConsent）
analysisRoutes.post(
  "/emotion",
  rateLimit({ key: "emotion", max: 60, windowMs: 10 * 60_000 }),
  async (c) => {
    const me = authUser(c);
    const body = await parseBody(
      c,
      z
        .object({
          memoryId: z.string().min(1).optional(),
          mediaId: z.string().min(1).optional(),
        })
        .refine((v) => (v.memoryId ? !v.mediaId : !!v.mediaId), {
          message: "memoryId 与 mediaId 必须二选一",
        }),
    );
    const s = await ensureSettings(me.id);
    if (!s.emotionConsent) {
      throw err.forbidden("EMOTION_CONSENT_REQUIRED", "请先在设置中开启表情线索授权");
    }
    const db = getDb();
    let mediaId = body.mediaId ?? null;
    let memoryId = body.memoryId ?? null;
    if (memoryId) {
      const mem = await db.query.memories.findFirst({ where: eq(memories.id, memoryId) });
      if (!mem || mem.ownerId !== me.id) throw err.notFound();
      mediaId = mem.mediaId;
    } else if (mediaId) {
      const m = await db.query.media.findFirst({ where: eq(media.id, mediaId) });
      if (!m || m.ownerId !== me.id) throw err.notFound();
    }
    void memoryId;
    void mediaId;
    // 无真实模型：明确 503，不返回任何模拟标签或置信度
    assertEmotionModelAvailable();
    throw err.unavailable("EMOTION_MODEL_UNAVAILABLE", "表情线索模型未配置或不可用");
  },
);

/**
 * GET /api/analysis/emotion/weekly?week=2026-W50（认证）
 * 从已保存的真实分析结果按日聚合；无数据时返回空数组和 sampleSize=0；
 * 没有睡眠等外部数据时 associations 返回空数组，不生成虚假关联。
 */
function parseWeek(week: string): { start: Date; end: Date } {
  const m = /^(\d{4})-W(\d{1,2})$/.exec(week);
  if (!m) throw err.validation("week 需为 ISO 周格式，例如 2026-W50");
  const year = Number(m[1]);
  const wn = Number(m[2]);
  if (wn < 1 || wn > 53) throw err.validation("week 周数超出范围");
  // ISO 周：周四落在该年的第一个周为第 1 周
  const jan4 = new Date(Date.UTC(year, 0, 4));
  const jan4Day = jan4.getUTCDay() || 7;
  const week1Monday = new Date(jan4.getTime() - (jan4Day - 1) * 86400_000);
  const start = new Date(week1Monday.getTime() + (wn - 1) * 7 * 86400_000);
  const end = new Date(start.getTime() + 7 * 86400_000);
  return { start, end };
}

analysisRoutes.get("/emotion/weekly", async (c) => {
  const me = authUser(c);
  const week = c.req.query("week");
  if (!week) throw err.validation("缺少 week 参数");
  const { start, end } = parseWeek(week);
  const db = getDb();
  const rows = await db
    .select()
    .from(emotionAnalyses)
    .where(
      and(
        eq(emotionAnalyses.ownerId, me.id),
        gte(emotionAnalyses.analyzedAt, start),
        lt(emotionAnalyses.analyzedAt, end),
      ),
    );

  // 按日聚合：label 取当日最高置信度标签，score 为当日该标签平均分
  const byDay = new Map<string, { label: string; scoreSum: number; n: number }>();
  for (const r of rows) {
    const day = r.analyzedAt.toISOString().slice(0, 10);
    const agg = byDay.get(day) ?? { label: r.label, scoreSum: 0, n: 0 };
    const conf =
      typeof (r.scores as Record<string, number>)[r.label] === "number"
        ? (r.scores as Record<string, number>)[r.label]
        : 0;
    agg.scoreSum += conf;
    agg.n += 1;
    byDay.set(day, agg);
  }
  const items = Array.from(byDay.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([day, agg]) => ({
      day,
      label: agg.label,
      score: agg.n ? Number((agg.scoreSum / agg.n).toFixed(4)) : 0,
      sampleSize: agg.n,
    }));

  return c.json({
    items,
    sampleSize: rows.length,
    associations: { scenes: [], sleep: [] }, // 无睡眠/场景数据源，不生成虚假关联
  });
});
