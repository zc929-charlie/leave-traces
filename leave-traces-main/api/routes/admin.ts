import { Hono } from "hono";
import { z } from "zod";
import { eq, and, asc } from "drizzle-orm";
import { requireAuth, authUser } from "../lib/authn";
import { requireRole } from "../lib/rbac";
import { parseBody } from "../lib/validate";
import { err } from "../lib/errors";
import { getDb } from "../queries/connection";
import {
  schools,
  campusPlaces,
  campusDevices,
} from "@db/schema";
import {
  generateDeviceSecret,
  hashSecret,
} from "../lib/device-signing";
import { sealString } from "../lib/crypto-vault";
import { writeAudit } from "../lib/audit-log";

export const adminRoutes = new Hono();
adminRoutes.use("*", requireAuth, requireRole("school_admin"));

function schoolJson(s: typeof schools.$inferSelect) {
  return {
    id: s.id,
    name: s.name,
    code: s.code,
    status: s.status,
    createdAt: s.createdAt.toISOString(),
  };
}

function placeJson(p: typeof campusPlaces.$inferSelect) {
  return {
    id: p.id,
    schoolId: p.schoolId,
    code: p.code,
    name: p.name,
    category: p.category,
    sortOrder: p.sortOrder,
    active: p.active,
  };
}

function deviceJson(d: typeof campusDevices.$inferSelect) {
  // 不返回任何密钥材料，只返回元数据
  return {
    id: d.id,
    schoolId: d.schoolId,
    placeId: d.placeId,
    name: d.name,
    deviceType: d.deviceType,
    status: d.status,
    lastSeenAt: d.lastSeenAt ? d.lastSeenAt.toISOString() : null,
    createdAt: d.createdAt.toISOString(),
  };
}

// ---------- 学校 ----------
const schoolCreate = z.object({
  name: z.string().min(1).max(100),
  code: z.string().min(1).max(32),
});

adminRoutes.post("/schools", async (c) => {
  const me = authUser(c);
  const body = await parseBody(c, schoolCreate);
  const db = getDb();
  const dup = await db.query.schools.findFirst({ where: eq(schools.code, body.code) });
  if (dup) throw err.conflict("SCHOOL_CODE_TAKEN", "学校编号已存在");
  const id = crypto.randomUUID();
  await db.insert(schools).values({ id, name: body.name, code: body.code });
  await writeAudit({ userId: me.id, action: "school.create", details: { schoolId: id } });
  const row = (await db.query.schools.findFirst({ where: eq(schools.id, id) }))!;
  return c.json(schoolJson(row), 201);
});

adminRoutes.get("/schools", async (c) => {
  const rows = await getDb().select().from(schools).orderBy(asc(schools.code));
  return c.json({ items: rows.map(schoolJson) });
});

adminRoutes.put("/schools/:id", async (c) => {
  const me = authUser(c);
  const body = await parseBody(
    c,
    z.object({
      name: z.string().min(1).max(100),
      status: z.enum(["active", "disabled"]),
    }),
  );
  const db = getDb();
  const row = await db.query.schools.findFirst({ where: eq(schools.id, c.req.param("id")) });
  if (!row) throw err.notFound();
  await db
    .update(schools)
    .set({ name: body.name, status: body.status, updatedAt: new Date() })
    .where(eq(schools.id, row.id));
  await writeAudit({ userId: me.id, action: "school.update", details: { schoolId: row.id } });
  const updated = (await db.query.schools.findFirst({ where: eq(schools.id, row.id) }))!;
  return c.json(schoolJson(updated));
});

// ---------- 地点 ----------
const placeCreate = z.object({
  code: z.string().min(1).max(32),
  name: z.string().min(1).max(64),
  category: z.string().max(32).optional(),
  sortOrder: z.number().int().min(0).max(9999).optional(),
});

adminRoutes.post("/schools/:schoolId/places", async (c) => {
  const me = authUser(c);
  const schoolId = c.req.param("schoolId");
  const body = await parseBody(c, placeCreate);
  const db = getDb();
  const school = await db.query.schools.findFirst({ where: eq(schools.id, schoolId) });
  if (!school) throw err.notFound();
  const dup = await db.query.campusPlaces.findFirst({
    where: and(eq(campusPlaces.schoolId, schoolId), eq(campusPlaces.code, body.code)),
  });
  if (dup) throw err.conflict("PLACE_CODE_TAKEN", "地点编号已存在");
  const id = crypto.randomUUID();
  await db.insert(campusPlaces).values({
    id,
    schoolId,
    code: body.code,
    name: body.name,
    category: body.category ?? "公共空间",
    sortOrder: body.sortOrder ?? 0,
  });
  await writeAudit({ userId: me.id, action: "place.create", details: { placeId: id } });
  const row = (await db.query.campusPlaces.findFirst({ where: eq(campusPlaces.id, id) }))!;
  return c.json(placeJson(row), 201);
});

adminRoutes.get("/schools/:schoolId/places", async (c) => {
  const schoolId = c.req.param("schoolId");
  const db = getDb();
  const school = await db.query.schools.findFirst({ where: eq(schools.id, schoolId) });
  if (!school) throw err.notFound();
  const rows = await db
    .select()
    .from(campusPlaces)
    .where(eq(campusPlaces.schoolId, schoolId))
    .orderBy(asc(campusPlaces.sortOrder), asc(campusPlaces.code));
  return c.json({ items: rows.map(placeJson) });
});

adminRoutes.put("/places/:id", async (c) => {
  const me = authUser(c);
  const body = await parseBody(
    c,
    z.object({
      name: z.string().min(1).max(64),
      category: z.string().max(32),
      sortOrder: z.number().int().min(0).max(9999),
      active: z.boolean(),
    }),
  );
  const db = getDb();
  const row = await db.query.campusPlaces.findFirst({ where: eq(campusPlaces.id, c.req.param("id")) });
  if (!row) throw err.notFound();
  await db
    .update(campusPlaces)
    .set({
      name: body.name,
      category: body.category,
      sortOrder: body.sortOrder,
      active: body.active,
      updatedAt: new Date(),
    })
    .where(eq(campusPlaces.id, row.id));
  await writeAudit({ userId: me.id, action: "place.update", details: { placeId: row.id } });
  const updated = (await db.query.campusPlaces.findFirst({ where: eq(campusPlaces.id, row.id) }))!;
  return c.json(placeJson(updated));
});

// ---------- 设备 ----------
const deviceCreate = z.object({
  name: z.string().min(1).max(64),
  deviceType: z.string().max(32).optional(),
});

adminRoutes.post("/places/:placeId/devices", async (c) => {
  const me = authUser(c);
  const placeId = c.req.param("placeId");
  const body = await parseBody(c, deviceCreate);
  const db = getDb();
  const place = await db.query.campusPlaces.findFirst({ where: eq(campusPlaces.id, placeId) });
  if (!place) throw err.notFound();

  // 生成密钥：明文仅此一次返回，落库只存加密形式与哈希
  const secret = generateDeviceSecret();
  const id = crypto.randomUUID();
  await db.insert(campusDevices).values({
    id,
    schoolId: place.schoolId,
    placeId,
    name: body.name,
    deviceType: body.deviceType ?? "camera",
    secretEnc: sealString(secret),
    secretHash: hashSecret(secret),
  });
  await writeAudit({ userId: me.id, action: "device.register", details: { deviceId: id } });
  // 明确提示：secret 只显示这一次，之后无法再取回
  return c.json(
    {
      device: deviceJson(
        (await db.query.campusDevices.findFirst({ where: eq(campusDevices.id, id) }))!,
      ),
      secret,
      warning: "请立即安全保存设备密钥，它只在本次响应中出现，之后无法再取回。",
    },
    201,
  );
});

adminRoutes.get("/schools/:schoolId/devices", async (c) => {
  const schoolId = c.req.param("schoolId");
  const db = getDb();
  const school = await db.query.schools.findFirst({ where: eq(schools.id, schoolId) });
  if (!school) throw err.notFound();
  const rows = await db
    .select()
    .from(campusDevices)
    .where(eq(campusDevices.schoolId, schoolId))
    .orderBy(asc(campusDevices.createdAt));
  return c.json({ items: rows.map(deviceJson) });
});

adminRoutes.post("/devices/:id/disable", async (c) => {
  const me = authUser(c);
  const db = getDb();
  const row = await db.query.campusDevices.findFirst({ where: eq(campusDevices.id, c.req.param("id")) });
  if (!row) throw err.notFound();
  await db
    .update(campusDevices)
    .set({ status: "disabled", updatedAt: new Date() })
    .where(eq(campusDevices.id, row.id));
  await writeAudit({ userId: me.id, action: "device.disable", details: { deviceId: row.id } });
  const updated = (await db.query.campusDevices.findFirst({ where: eq(campusDevices.id, row.id) }))!;
  return c.json(deviceJson(updated));
});
