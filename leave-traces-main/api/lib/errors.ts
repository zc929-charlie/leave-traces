/** 统一错误 envelope：{"error":{"code","message","details"}} */

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public details: Record<string, unknown> = {},
  ) {
    super(message);
    this.name = "ApiError";
  }
}

export const err = {
  validation: (message: string, details: Record<string, unknown> = {}, status = 422) =>
    new ApiError(status, "VALIDATION_ERROR", message, details),
  unauthorized: (code = "AUTH_REQUIRED", message = "请先登录") =>
    new ApiError(401, code, message),
  forbidden: (code = "FORBIDDEN", message = "没有权限执行此操作") =>
    new ApiError(403, code, message),
  badRequest: (code = "BAD_REQUEST", message = "请求参数有误") =>
    new ApiError(400, code, message),
  notFound: (message = "资源不存在") => new ApiError(404, "NOT_FOUND", message),
  conflict: (code = "VERSION_CONFLICT", message = "版本冲突", details = {}) =>
    new ApiError(409, code, message, details),
  rateLimited: (message = "请求过于频繁，请稍后再试") =>
    new ApiError(429, "RATE_LIMITED", message),
  unavailable: (code: string, message: string) => new ApiError(503, code, message),
  badGateway: (code: string, message: string) => new ApiError(502, code, message),
};

export function errorBody(e: ApiError) {
  return { error: { code: e.code, message: e.message, details: e.details } };
}

export function isApiError(e: unknown): e is ApiError {
  return e instanceof ApiError;
}
