import { Hono } from "hono";
import { z } from "zod";
import { eq } from "drizzle-orm";
import { getDb } from "../queries/connection";
import { users } from "@db/schema";
import {
  hashPassword,
  verifyPassword,
  rotateRefreshToken,
  revokeRefreshToken,
  buildAuthResponse,
  requireAuth,
  authUser,
  loadUser,
  publicUser,
  signAccessToken,
} from "../lib/authn";
import { err } from "../lib/errors";
import { parseBody } from "../lib/validate";
import { rateLimit } from "../lib/ratelimit";

const phoneSchema = z.string().regex(/^1\d{10}$/, "手机号格式不正确");
const passwordSchema = z
  .string()
  .min(8, "密码至少 8 位")
  .max(72, "密码过长")
  .regex(/[A-Za-z]/, "密码需包含字母")
  .regex(/\d/, "密码需包含数字");

const registerSchema = z.object({
  phone: phoneSchema,
  password: passwordSchema,
  displayName: z.string().min(1).max(40),
});

const loginSchema = z.object({ phone: phoneSchema, password: z.string().min(1) });

export const authRoutes = new Hono();

// POST /api/auth/register（公开，限流）
authRoutes.post("/register", rateLimit({ key: "register", max: 20, windowMs: 10 * 60_000 }), async (c) => {
  const body = await parseBody(c, registerSchema);
  const db = getDb();
  const existing = await db.query.users.findFirst({ where: eq(users.phone, body.phone) });
  if (existing) {
    throw err.conflict("PHONE_TAKEN", "该手机号已注册");
  }
  const id = crypto.randomUUID();
  await db.insert(users).values({
    id,
    phone: body.phone,
    passwordHash: await hashPassword(body.password),
    displayName: body.displayName,
  });
  return c.json(await buildAuthResponse(id), 201);
});

// POST /api/auth/login（公开，限流；错误凭据统一 401）
authRoutes.post("/login", rateLimit({ key: "login", max: 30, windowMs: 10 * 60_000 }), async (c) => {
  const body = await parseBody(c, loginSchema);
  const db = getDb();
  const row = await db.query.users.findFirst({ where: eq(users.phone, body.phone) });
  if (!row || !(await verifyPassword(body.password, row.passwordHash))) {
    throw err.unauthorized("INVALID_CREDENTIALS", "手机号或密码错误");
  }
  return c.json(await buildAuthResponse(row.id));
});

// POST /api/auth/refresh（公开但需有效 refreshToken；旧 token 立即撤销）
authRoutes.post("/refresh", async (c) => {
  const body = await parseBody(c, z.object({ refreshToken: z.string().min(1) }));
  const { userId, newToken } = await rotateRefreshToken(body.refreshToken);
  const user = await loadUser(userId);
  return c.json({
    accessToken: signAccessToken(user.id, user.role),
    refreshToken: newToken,
    expiresIn: 7200,
    user: publicUser(user),
  });
});

// POST /api/auth/logout（认证；撤销该 token）
authRoutes.post("/logout", requireAuth, async (c) => {
  const body = await parseBody(c, z.object({ refreshToken: z.string().min(1) }));
  await revokeRefreshToken(body.refreshToken);
  return c.body(null, 204);
});

// GET /api/auth/me（认证）
authRoutes.get("/me", requireAuth, async (c) => {
  return c.json(publicUser(authUser(c)));
});
