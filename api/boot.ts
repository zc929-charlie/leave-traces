import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import type { HttpBindings } from "@hono/node-server";
import { fetchRequestHandler } from "@trpc/server/adapters/fetch";
import { appRouter } from "./router";
import { createContext } from "./context";
import { env } from "./lib/env";
import { log } from "./lib/logger";
import { handleClientLog } from "./lib/clientlog";
import { REQUEST_ID_HEADER, runWithRequestId } from "./lib/requestcontext";
import { apiCors } from "./lib/cors";
import { isApiError, errorBody } from "./lib/errors";
import { healthRoutes } from "./routes/health";
import { authRoutes } from "./routes/auth";
import { meRoutes } from "./routes/me";
import { mediaRoutes } from "./routes/media";
import { memoriesRoutes } from "./routes/memories";
import { goalsRoutes } from "./routes/goals";
import { faceRoutes } from "./routes/face";
import { analysisRoutes } from "./routes/analysis";
import { assistantRoutes } from "./routes/assistant";
import { pushRoutes, dispatchRoutes } from "./routes/push";
import { syncRoutes } from "./routes/sync";
import { classesRoutes } from "./routes/classes";
import { ordersRoutes, wechatNotifyRoutes } from "./routes/orders";
import { adminRoutes } from "./routes/admin";
import { deviceIngestRoutes } from "./routes/device-ingest";
import { candidateRoutes } from "./routes/candidates";
import { peopleRoutes } from "./routes/people";
import { milestoneRoutes } from "./routes/milestones";
import { tagsRoutes } from "./routes/tags";
import { notificationRoutes } from "./routes/notifications";
import { letterRoutes } from "./routes/letters";
import { exportRoutes } from "./routes/exports";
import { auditRoutes } from "./routes/audit";
import { internalRoutes } from "./routes/internal";

const app = new Hono<{ Bindings: HttpBindings }>();

// 契约固定 CORS allowlist（含 OPTIONS 预检），作用于全部 /api/* 路径。
app.use("/api/*", apiCors);

// One middleware for both halves of request observability, because they need the
// same scope and the same id:
//   - G3 correlation: mint a request id, echo it on the response header (what the
//     browser logger reads), and run the rest of the request inside it so every
//     server log line carries it.
//   - G4 access log: one line per request with method/path/status/duration, so
//     "who called what and how long did it take" is answerable. Until now only
//     failures were logged at all, and success left no trace.
// /api/log is skipped: it is the browser's log sink, and an access line per
// POSTed batch would be self-amplifying noise in the very file it writes.
app.use("*", async (c, next) => {
  const requestId = crypto.randomUUID();
  if (c.req.path === "/api/log") {
    await next();
    return;
  }
  const start = Date.now();
  await runWithRequestId(requestId, async () => {
    await next();
    // Set the header AFTER next(): the tRPC route hands Hono a raw Response
    // built by fetchRequestHandler, which carries its own headers, so a
    // c.header() called before dispatch is dropped on that path. Setting it on
    // the resolved c.res covers every route, including the tRPC one.
    c.res.headers.set(REQUEST_ID_HEADER, requestId);
    // Only /api/* is logged. In production serveStaticFiles() registers a
    // catch-all AFTER this middleware, so a page load pulls in every asset as
    // its own request — logging those would bury the API calls the agent reads
    // this file for, and inflate the log for no diagnostic gain.
    if (!c.req.path.startsWith("/api/")) return;
    log.info("request", {
      method: c.req.method,
      path: c.req.path,
      status: c.res.status,
      durationMs: Date.now() - start,
    });
  });
});

// Scoped to the tRPC route, NOT global: on the dev server (@hono/vite-dev-server)
// a global bodyLimit breaks bodyless requests. Hono's bodyLimit reads any truthy
// request stream to the end and then rebuilds the Request with `new Request(raw,
// { body, duplex: "half" })`; the dev server's Response/Request class makes that
// rebuild throw `TypeError: Cannot read private member #state ...`, so every
// bodyless request (DELETE/PATCH on the app's own REST routes) 500s at dispatch.
// /api/log keeps its own 64KB caps in lib/clientlog.ts, so it needs no middleware.
app.use("/api/trpc/*", bodyLimit({ maxSize: 50 * 1024 * 1024 }));
app.use("/api/trpc/*", async (c) => {
  return fetchRequestHandler({
    endpoint: "/api/trpc",
    req: c.req.raw,
    router: appRouter,
    createContext,
  });
});
// Browser-side log sink (see lib/clientlog.ts). Must be registered before the
// /api/* 404 catch-all below. bodyLimit guards it too: lib/clientlog.ts caps the
// body itself, but only AFTER Hono has read it into memory, and this route sits
// on the public preview URL — the cap has to bite before the read.
app.post(
  "/api/log",
  bodyLimit({ maxSize: 64 * 1024, onError: (c) => c.body(null, 413) }),
  handleClientLog,
);

// 「留迹」REST API —— 注册在 /api/* 404 catch-all 之前（见 backend-building 文档）。
app.route("/api/health", healthRoutes);
app.route("/api/auth", authRoutes);
app.route("/api/me", meRoutes);
app.route("/api/media", mediaRoutes);
app.route("/api/memories", memoriesRoutes);
app.route("/api/goals", goalsRoutes);
app.route("/api/face", faceRoutes);
app.route("/api/analysis", analysisRoutes);
app.route("/api/assistant", assistantRoutes);
app.route("/api/push", pushRoutes);
app.route("/api/internal/push", dispatchRoutes);
app.route("/api/sync", syncRoutes);
app.route("/api/classes", classesRoutes);
app.route("/api/orders", ordersRoutes);
app.route("/api/payments", wechatNotifyRoutes);

// 扩展功能：校方管理、设备事件、候选、同框、里程碑、标签、通知、未来信、导出、审计
app.route("/api/admin", adminRoutes);
app.route("/api", deviceIngestRoutes);
app.route("/api", candidateRoutes);
app.route("/api", peopleRoutes);
app.route("/api/milestones", milestoneRoutes);
app.route("/api/tags", tagsRoutes);
app.route("/api", notificationRoutes);
app.route("/api", letterRoutes);
app.route("/api", exportRoutes);
app.route("/api", auditRoutes);
app.route("/api", internalRoutes);

app.all("/api/*", (c) =>
  c.json({ error: { code: "NOT_FOUND", message: "接口不存在", details: {} } }, 404),
);

// Unhandled request errors must reach /tmp/kimi-logs/app.log, not just stdout:
// that file is what the building agent reads when a preview 500s, and without
// this the log looks clean while the request actually failed. Response stays a
// generic 500 (no stack leaked to the caller); the detail goes to the log only.
app.onError((e, c) => {
  // 业务错误（含认证/权限/校验/限流/供应商不可用）按契约 envelope 返回，不作为崩溃记录。
  if (isApiError(e)) {
    return c.json(errorBody(e), e.status as never);
  }
  log.error("unhandled request error", {
    method: c.req.method,
    path: c.req.path,
    error: e instanceof Error ? e.message : String(e),
    stack: e instanceof Error ? e.stack : undefined,
  });
  return c.json(
    { error: { code: "INTERNAL_ERROR", message: "服务器内部错误", details: {} } },
    500,
  );
});

export default app;

if (env.isProduction) {
  const { serve } = await import("@hono/node-server");
  const { serveStaticFiles } = await import("./lib/vite");
  serveStaticFiles(app);

  const port = parseInt(process.env.PORT || "3000");
  serve({ fetch: app.fetch, port }, () => {
    log.info(`Server running on http://localhost:${port}/`);
  });
}
