import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { createHash, randomBytes } from "node:crypto";
import { eq } from "drizzle-orm";
import type { MiddlewareHandler } from "hono";
import { getDb } from "../queries/connection";
import { users, refreshTokens, userSettings } from "@db/schema";
import { err } from "./errors";

/** TOKEN_SECRET 优先；未配置时回落到平台注入的 APP_SECRET（不落库、不泄露）。 */
function tokenSecret(): string {
  const s = process.env.TOKEN_SECRET || process.env.APP_SECRET;
  if (!s) throw err.unavailable("TOKEN_NOT_CONFIGURED", "令牌密钥未配置");
  return s;
}

const ACCESS_TTL_SECONDS = 7200; // 与契约 expiresIn 一致
const REFRESH_TTL_MS = 30 * 24 * 3600 * 1000;

export async function hashPassword(plain: string): Promise<string> {
  return bcrypt.hash(plain, 10);
}

export async function verifyPassword(plain: string, hash: string): Promise<boolean> {
  return bcrypt.compare(plain, hash);
}

export interface AccessPayload {
  sub: string; // user id
  role: string;
}

export function signAccessToken(userId: string, role: string): string {
  return jwt.sign({ sub: userId, role } satisfies AccessPayload, tokenSecret(), {
    expiresIn: ACCESS_TTL_SECONDS,
  });
}

export function verifyAccessToken(token: string): AccessPayload {
  try {
    const p = jwt.verify(token, tokenSecret()) as jwt.JwtPayload;
    if (typeof p.sub !== "string") throw new Error("bad sub");
    return { sub: p.sub, role: String(p.role ?? "member") };
  } catch {
    throw err.unauthorized("INVALID_TOKEN", "登录状态无效或已过期");
  }
}

function sha256(s: string): string {
  return createHash("sha256").update(s).digest("hex");
}

/** 只存哈希的 refresh token。返回明文 token 仅此一次。 */
export async function issueRefreshToken(userId: string): Promise<string> {
  const token = randomBytes(48).toString("base64url");
  await getDb().insert(refreshTokens).values({
    id: crypto.randomUUID(),
    userId,
    tokenHash: sha256(token),
    expiresAt: new Date(Date.now() + REFRESH_TTL_MS),
  });
  return token;
}

/** 轮换：校验旧 token → 撤销 → 发新。旧 token 已撤销却再次使用 = 重放，撤销该用户全部 token。 */
export async function rotateRefreshToken(token: string): Promise<{ userId: string; newToken: string }> {
  const db = getDb();
  const hash = sha256(token);
  const row = await db.query.refreshTokens.findFirst({
    where: eq(refreshTokens.tokenHash, hash),
  });
  if (!row) throw err.unauthorized("INVALID_TOKEN", "refresh token 无效");
  if (row.revokedAt) {
    // 重放攻击检测：撤销该用户所有 refresh token
    await db
      .update(refreshTokens)
      .set({ revokedAt: new Date() })
      .where(eq(refreshTokens.userId, row.userId));
    throw err.unauthorized("INVALID_TOKEN", "refresh token 已被使用，请重新登录");
  }
  if (row.expiresAt.getTime() < Date.now()) {
    throw err.unauthorized("INVALID_TOKEN", "refresh token 已过期，请重新登录");
  }
  await db.update(refreshTokens).set({ revokedAt: new Date() }).where(eq(refreshTokens.id, row.id));
  const newToken = await issueRefreshToken(row.userId);
  return { userId: row.userId, newToken };
}

export async function revokeRefreshToken(token: string): Promise<void> {
  const db = getDb();
  const hash = sha256(token);
  await db
    .update(refreshTokens)
    .set({ revokedAt: new Date() })
    .where(eq(refreshTokens.tokenHash, hash));
}

export interface AuthUser {
  id: string;
  phone: string;
  displayName: string;
  major: string;
  bio: string;
  role: "member" | "class_admin" | "school_admin";
  classId: string | null;
  version: number;
}

export async function loadUser(userId: string): Promise<AuthUser> {
  const row = await getDb().query.users.findFirst({ where: eq(users.id, userId) });
  if (!row) throw err.unauthorized("INVALID_TOKEN", "账号不存在或已删除");
  return {
    id: row.id,
    phone: row.phone,
    displayName: row.displayName,
    major: row.major,
    bio: row.bio,
    role: row.role,
    classId: row.classId,
    version: row.version,
  };
}

export function publicUser(u: AuthUser) {
  return {
    id: u.id,
    phone: u.phone,
    displayName: u.displayName,
    major: u.major,
    bio: u.bio,
    role: u.role,
    classId: u.classId,
  };
}

declare module "hono" {
  interface ContextVariableMap {
    authUser: AuthUser;
  }
}

/** Bearer 认证中间件：解析失败统一 401 envelope。 */
export const requireAuth: MiddlewareHandler = async (c, next) => {
  const header = c.req.header("Authorization");
  if (!header || !header.startsWith("Bearer ")) {
    throw err.unauthorized("AUTH_REQUIRED", "缺少登录凭证");
  }
  const payload = verifyAccessToken(header.slice(7).trim());
  c.set("authUser", await loadUser(payload.sub));
  await next();
};

export function authUser(c: { get: (k: "authUser") => AuthUser }): AuthUser {
  return c.get("authUser");
}

export async function buildAuthResponse(userId: string) {
  const user = await loadUser(userId);
  const accessToken = signAccessToken(user.id, user.role);
  const refreshToken = await issueRefreshToken(user.id);
  return {
    accessToken,
    refreshToken,
    expiresIn: ACCESS_TTL_SECONDS,
    user: publicUser(user),
  };
}

export async function ensureSettings(userId: string) {
  const db = getDb();
  const existing = await db.query.userSettings.findFirst({
    where: eq(userSettings.userId, userId),
  });
  if (existing) return existing;
  await db.insert(userSettings).values({ userId });
  return (await db.query.userSettings.findFirst({
    where: eq(userSettings.userId, userId),
  }))!;
}
