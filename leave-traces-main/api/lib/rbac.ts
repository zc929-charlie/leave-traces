/**
 * rbac.ts — 角色守卫。
 * 必须在 requireAuth 之后使用：读取当前登录用户角色，不符合统一 403。
 */
import type { MiddlewareHandler } from "hono";
import { authUser } from "./authn";
import { err } from "./errors";

export function requireRole(...roles: Array<"member" | "class_admin" | "school_admin">): MiddlewareHandler {
  return async (c, next) => {
    const me = authUser(c);
    if (!roles.includes(me.role)) {
      throw err.forbidden("ROLE_FORBIDDEN", "当前账号无权执行该操作");
    }
    await next();
  };
}
