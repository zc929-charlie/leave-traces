/**
 * 「留迹」后端验收测试 —— 覆盖 api-contract.md「最低验收用例」。
 * 真实数据库（平台 provisioned MySQL）+ 真实对象存储 + 平台 AI 网关。
 * 每轮测试使用唯一手机号，避免跨轮冲突。
 */
import { describe, it, expect, beforeAll } from "vitest";
import app from "../boot";
import { getDb } from "../queries/connection";
import { users, classes, classPermissions } from "@db/schema";
import { eq } from "drizzle-orm";
import { capabilities } from "../lib/capabilities";

// 本地未配置文本模型/平台网关时，依赖真实 provider 的用例跳过（503 行为仍有独立用例验证）
const aiProviderReady = capabilities().ai;

const BASE = "http://localhost";
const RUN = Date.now().toString().slice(-8);
const phoneA = `139${RUN}01`.slice(0, 11).padEnd(11, "0");
const phoneB = `138${RUN}02`.slice(0, 11).padEnd(11, "0");
const phoneAdmin = `137${RUN}03`.slice(0, 11).padEnd(11, "0");

interface ApiResp {
  status: number;
  body: any;
  headers: Headers;
}

async function req(
  path: string,
  opts: {
    method?: string;
    token?: string;
    body?: unknown;
    headers?: Record<string, string>;
    rawBody?: unknown;
  } = {},
): Promise<ApiResp> {
  const headers: Record<string, string> = { ...(opts.headers ?? {}) };
  if (opts.token) headers["Authorization"] = `Bearer ${opts.token}`;
  let body: RequestInit["body"] = undefined;
  if (opts.body !== undefined) {
    headers["Content-Type"] = "application/json";
    body = JSON.stringify(opts.body);
  } else if (opts.rawBody !== undefined) {
    body = opts.rawBody as RequestInit["body"];
  }
  const res = await app.fetch(
    new Request(`${BASE}${path}`, { method: opts.method ?? "GET", headers, body }),
  );
  let parsed: any = null;
  const text = await res.text();
  try {
    parsed = text ? JSON.parse(text) : null;
  } catch {
    parsed = text;
  }
  return { status: res.status, body: parsed, headers: res.headers };
}

async function register(phone: string, displayName: string) {
  const r = await req("/api/auth/register", {
    method: "POST",
    body: { phone, password: "Passw0rd123", displayName },
  });
  expect(r.status).toBe(201);
  return r.body as { accessToken: string; refreshToken: string; user: { id: string } };
}

// 128x128 有效 PNG（1x1 会被存储内容审核以分辨率过低拒绝）
const PNG_1X1 = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAIAAAACACAIAAABMXPacAAABMElEQVR4nO3RMQ0AIADAMEAXwpCILGT0YFWwZPOePeIsHfC7BmANwBqANQBrANYArAFYA7AGYA3AGoA1AGsA1gCsAVgDsAZgDcAagDUAawDWAKwBWAOwBmANwBqANQBrANYArAFYA7AGYA3AGoA1AGsA1gCsAVgDsAZgDcAagDUAawDWAKwBWAOwBmANwBqANQBrANYArAFYA7AGYA3AGoA1AGsA1gCsAVgDsAZgDcAagDUAawDWAKwBWAOwBmANwBqANQBrANYArAFYA7AGYA3AGoA1AGsA1gCsAVgDsAZgDcAagDUAawDWAKwBWAOwBmANwBqANQBrANYArAFYA7AGYA3AGoA1AGsA1gCsAVgDsAZgDcAagDUAawDWAKwBWAOwBmANwBqANQBrANYA7AHSdgJ8G2h2NgAAAABJRU5ErkJggg==",
  "base64",
);

let a: ReturnType<typeof register> extends Promise<infer T> ? T : never;
let b: { accessToken: string; refreshToken: string; user: { id: string } };
let aGoalId: string;
let aMemoryId: string;
let aMediaId: string;

beforeAll(async () => {
  a = await register(phoneA, "甲同学");
  b = await register(phoneB, "乙同学");
});

describe("健康与通用约束", () => {
  it("GET /api/health 公开，报告 capability 布尔值，不泄露密钥", async () => {
    const r = await req("/api/health");
    expect(r.status).toBe(200);
    expect(r.body.ok).toBe(true);
    expect(r.body.database).toBe("up");
    for (const k of ["face", "emotion", "ai", "push", "payment"]) {
      expect(typeof r.body.capabilities[k]).toBe("boolean");
    }
    expect(JSON.stringify(r.body)).not.toMatch(/KIMI_AGENTGW_API_KEY|WECHAT_PAY_PRIVATE_KEY/);
  });

  it("无 token 访问业务接口 → 401 envelope", async () => {
    const r = await req("/api/memories");
    expect(r.status).toBe(401);
    expect(r.body.error.code).toMatch(/AUTH_REQUIRED|INVALID_TOKEN/);
  });

  it("非法输入 → 422 VALIDATION_ERROR", async () => {
    const r = await req("/api/auth/register", {
      method: "POST",
      body: { phone: "abc", password: "123", displayName: "" },
    });
    expect(r.status).toBe(422);
    expect(r.body.error.code).toBe("VALIDATION_ERROR");
  });

  it("CORS 预检：仅 allowlist 内来源允许，方法/头符合契约", async () => {
    const okRes = await app.fetch(
      new Request(`${BASE}/api/health`, {
        method: "OPTIONS",
        headers: {
          Origin: "https://cvswkma7sfcn4.ok.kimi.link",
          "Access-Control-Request-Method": "POST",
        },
      }),
    );
    expect(okRes.status).toBe(204);
    expect(okRes.headers.get("Access-Control-Allow-Origin")).toBe(
      "https://cvswkma7sfcn4.ok.kimi.link",
    );
    expect(okRes.headers.get("Access-Control-Allow-Headers")).toContain("Idempotency-Key");

    const badRes = await app.fetch(
      new Request(`${BASE}/api/health`, {
        method: "OPTIONS",
        headers: { Origin: "https://evil.example.com" },
      }),
    );
    expect(badRes.status).toBe(403);
  });
});

describe("用例 1：注册登录、创建并回读目标与记忆", () => {
  it("登录返回 AuthResponse 形状", async () => {
    const r = await req("/api/auth/login", {
      method: "POST",
      body: { phone: phoneA, password: "Passw0rd123" },
    });
    expect(r.status).toBe(200);
    expect(r.body.expiresIn).toBe(7200);
    expect(r.body.user.phone).toBe(phoneA);
    expect(r.body.user.role).toBe("member");
  });

  it("错误凭据统一 401 INVALID_CREDENTIALS", async () => {
    const r = await req("/api/auth/login", {
      method: "POST",
      body: { phone: phoneA, password: "WrongPass99" },
    });
    expect(r.status).toBe(401);
    expect(r.body.error.code).toBe("INVALID_CREDENTIALS");
  });

  it("重复手机号注册 → 409", async () => {
    const r = await req("/api/auth/register", {
      method: "POST",
      body: { phone: phoneA, password: "Passw0rd123", displayName: "重复" },
    });
    expect(r.status).toBe(409);
  });

  it("上传媒体（真实对象存储）并创建记忆，回读一致", async () => {
    const form = new FormData();
    form.append("file", new Blob([PNG_1X1], { type: "image/png" }), "t.png");
    form.append("purpose", "memory");
    const upRes = await app.fetch(
      new Request(`${BASE}/api/media`, {
        method: "POST",
        headers: { Authorization: `Bearer ${a.accessToken}` },
        body: form,
      }),
    );
    expect(upRes.status).toBe(201);
    const up = (await upRes.json()) as {
      media: { id: string; url: string; mimeType: string; width: number; height: number };
    };
    aMediaId = up.media.id;
    expect(up.media.url).toBe(`/api/media/${aMediaId}/content`);
    expect(up.media.mimeType).toBe("image/png");
    expect(up.media.width).toBe(128);
    expect(up.media.height).toBe(128);

    const mRes = await req("/api/memories", {
      method: "POST",
      token: a.accessToken,
      body: {
        mediaId: aMediaId,
        capturedAt: "2026-12-01T08:00:00Z",
        title: "项目第一版",
        note: "验收测试记忆",
        tag: "项目实践",
      },
    });
    expect(mRes.status).toBe(201);
    aMemoryId = mRes.body.id;
    expect(mRes.body.src).toBe(`/api/media/${aMediaId}/content`);
    expect(mRes.body.version).toBe(1);

    const gRes = await req("/api/goals", {
      method: "POST",
      token: a.accessToken,
      body: { title: "通过软考", category: "学习", progress: 10 },
    });
    expect(gRes.status).toBe(201);
    aGoalId = gRes.body.id;

    // “刷新” = 重新拉取，回读一致（共享数据库是事实源）
    const listM = await req("/api/memories", { token: a.accessToken });
    expect(listM.status).toBe(200);
    expect(listM.body.items.some((m: any) => m.id === aMemoryId)).toBe(true);
    const listG = await req("/api/goals", { token: a.accessToken });
    expect(listG.body.items.some((g: any) => g.id === aGoalId)).toBe(true);
  });

  it("媒体内容需认证且仅本人可读", async () => {
    const noAuth = await app.fetch(new Request(`${BASE}/api/media/${aMediaId}/content`));
    expect(noAuth.status).toBe(401);
    const okRes = await app.fetch(
      new Request(`${BASE}/api/media/${aMediaId}/content`, {
        headers: { Authorization: `Bearer ${a.accessToken}` },
      }),
    );
    expect(okRes.status).toBe(200);
    expect(okRes.headers.get("Content-Type")).toBe("image/png");
    const bytes = Buffer.from(await okRes.arrayBuffer());
    expect(bytes.equals(PNG_1X1)).toBe(true);
  });
});

describe("用例 2：用户 B 不能访问 A 的资源", () => {
  it("B 读 A 的记忆/目标/媒体/订单 → 404", async () => {
    for (const path of [
      `/api/memories/${aMemoryId}`,
      `/api/goals/${aGoalId}`,
      `/api/media/${aMediaId}/content`,
    ]) {
      const r = await req(path, { token: b.accessToken });
      expect([403, 404]).toContain(r.status);
    }
  });

  it("B 改 A 的目标 → 404", async () => {
    const r = await req(`/api/goals/${aGoalId}`, {
      method: "PUT",
      token: b.accessToken,
      body: { title: "篡改", version: 1 },
    });
    expect([403, 404]).toContain(r.status);
  });

  it("B 拉取列表不包含 A 的数据", async () => {
    const r = await req("/api/memories", { token: b.accessToken });
    expect(r.body.items.every((m: any) => m.id !== aMemoryId)).toBe(true);
  });
});

describe("用例 3：幂等与乐观锁", () => {
  it("重复 Idempotency-Key 不重复创建", async () => {
    const key = `idem-${RUN}`;
    const body = { title: "幂等目标", category: "测试" };
    const r1 = await req("/api/goals", {
      method: "POST",
      token: a.accessToken,
      body,
      headers: { "Idempotency-Key": key },
    });
    const r2 = await req("/api/goals", {
      method: "POST",
      token: a.accessToken,
      body,
      headers: { "Idempotency-Key": key },
    });
    expect(r1.status).toBe(201);
    expect(r2.status).toBe(201);
    expect(r2.body.id).toBe(r1.body.id);
    const list = await req("/api/goals", { token: a.accessToken });
    expect(list.body.items.filter((g: any) => g.title === "幂等目标").length).toBe(1);
  });

  it("同 key 不同请求 → 409 IDEMPOTENCY_CONFLICT", async () => {
    const key = `idem-${RUN}`;
    const r = await req("/api/goals", {
      method: "POST",
      token: a.accessToken,
      body: { title: "另一个目标" },
      headers: { "Idempotency-Key": key },
    });
    expect(r.status).toBe(409);
    expect(r.body.error.code).toBe("IDEMPOTENCY_CONFLICT");
  });

  it("旧 version 更新 → 409 并返回当前 version", async () => {
    const ok = await req(`/api/goals/${aGoalId}`, {
      method: "PUT",
      token: a.accessToken,
      body: { title: "通过软考 v2", version: 1 },
    });
    expect(ok.status).toBe(200);
    expect(ok.body.version).toBe(2);
    const stale = await req(`/api/goals/${aGoalId}`, {
      method: "PUT",
      token: a.accessToken,
      body: { title: "通过软考 v3", version: 1 },
    });
    expect(stale.status).toBe(409);
    expect(stale.body.error.details.version).toBe(2);
  });
});

describe("用例 4：班级共创审核权限", () => {
  let classId: string;
  let adminToken: string;
  let submissionId: string;

  beforeAll(async () => {
    const admin = await register(phoneAdmin, "管理员");
    adminToken = admin.accessToken;
    classId = crypto.randomUUID();
    const db = getDb();
    await db.insert(classes).values({ id: classId, name: "软件工程 2401 班" });
    await db.insert(classPermissions).values({ classId, allowSubmit: true });
    // 班级归属与角色由服务端管理（契约未定义班级创建接口）
    await db
      .update(users)
      .set({ classId, role: "class_admin" })
      .where(eq(users.id, admin.user.id));
    await db.update(users).set({ classId }).where(eq(users.id, a.user.id));
    await db.update(users).set({ classId }).where(eq(users.id, b.user.id));
  });

  it("本班成员投稿默认 pending", async () => {
    const r = await req(`/api/classes/${classId}/submissions`, {
      method: "POST",
      token: a.accessToken,
      body: { memoryId: aMemoryId, title: "我们的项目" },
    });
    expect(r.status).toBe(201);
    expect(r.body.status).toBe("pending");
    submissionId = r.body.id;
  });

  it("普通 member 审核 → 403", async () => {
    const r = await req(`/api/classes/${classId}/submissions/${submissionId}/review`, {
      method: "POST",
      token: b.accessToken,
      body: { decision: "approved", version: 1 },
    });
    expect(r.status).toBe(403);
  });

  it("class_admin 审核后另一账号可读 approved；member 列表不含他人 pending", async () => {
    // member 只能看 approved 或本人投稿
    const bList = await req(`/api/classes/${classId}/submissions`, { token: b.accessToken });
    expect(bList.status).toBe(200);
    expect(bList.body.items.some((s: any) => s.id === submissionId)).toBe(false);

    const approve = await req(`/api/classes/${classId}/submissions/${submissionId}/review`, {
      method: "POST",
      token: adminToken,
      body: { decision: "approved", version: 1 },
    });
    expect(approve.status).toBe(200);
    expect(approve.body.status).toBe("approved");

    const bList2 = await req(`/api/classes/${classId}/submissions`, { token: b.accessToken });
    expect(bList2.body.items.some((s: any) => s.id === submissionId && s.status === "approved")).toBe(
      true,
    );
    // admin 能看到全部
    const adminList = await req(`/api/classes/${classId}/submissions`, { token: adminToken });
    expect(adminList.body.items.length).toBeGreaterThan(0);
  });

  it("member 修改班级权限 → 403；admin 可改且带乐观锁", async () => {
    const memberPut = await req(`/api/classes/${classId}/permissions`, {
      method: "PUT",
      token: b.accessToken,
      body: { allowSubmit: false, allowReview: false, allowDownload: false, version: 1 },
    });
    expect(memberPut.status).toBe(403);

    const adminPut = await req(`/api/classes/${classId}/permissions`, {
      method: "PUT",
      token: adminToken,
      body: { allowSubmit: true, allowReview: false, allowDownload: false, version: 1 },
    });
    expect(adminPut.status).toBe(200);
    expect(adminPut.body.version).toBe(2);
  });
});

describe("用例 5：人脸/表情授权与模型可用性", () => {
  it("未开启授权 → 403；开启后无真实模型 → 503，不返回模拟结果", async () => {
    // faceConsent 默认 false
    const enrollNoConsent = await req("/api/face/enrollment", {
      method: "POST",
      token: a.accessToken,
      body: { mediaId: aMediaId },
    });
    expect(enrollNoConsent.status).toBe(403);
    expect(enrollNoConsent.body.error.code).toBe("FACE_CONSENT_REQUIRED");

    const emoNoConsent = await req("/api/analysis/emotion", {
      method: "POST",
      token: a.accessToken,
      body: { mediaId: aMediaId },
    });
    expect(emoNoConsent.status).toBe(403);
    expect(emoNoConsent.body.error.code).toBe("EMOTION_CONSENT_REQUIRED");

    // 开启授权
    const s = await req("/api/me/settings", { token: a.accessToken });
    expect(s.status).toBe(200);
    const upd = await req("/api/me/settings", {
      method: "PUT",
      token: a.accessToken,
      body: { ...s.body, faceConsent: true, emotionConsent: true },
    });
    expect(upd.status).toBe(200);

    const enroll = await req("/api/face/enrollment", {
      method: "POST",
      token: a.accessToken,
      body: { mediaId: aMediaId },
    });
    expect(enroll.status).toBe(503);
    expect(enroll.body.error.code).toBe("FACE_MODEL_UNAVAILABLE");

    const match = await req("/api/face/match", {
      method: "POST",
      token: a.accessToken,
      body: { mediaId: aMediaId },
    });
    // 无模板时 409 FACE_NOT_ENROLLED 在模型检查之前
    expect([409, 503]).toContain(match.status);

    const emo = await req("/api/analysis/emotion", {
      method: "POST",
      token: a.accessToken,
      body: { mediaId: aMediaId },
    });
    expect(emo.status).toBe(503);
    expect(emo.body.error.code).toBe("EMOTION_MODEL_UNAVAILABLE");

    // 删除生物模板不依赖模型可用性
    const del = await req("/api/face/enrollment", {
      method: "DELETE",
      token: a.accessToken,
    });
    expect(del.status).toBe(204);
  });

  it("情绪曲线无数据时返回空数组和 sampleSize=0", async () => {
    const r = await req("/api/analysis/emotion/weekly?week=2026-W50", {
      token: a.accessToken,
    });
    expect(r.status).toBe(200);
    expect(r.body.items).toEqual([]);
    expect(r.body.sampleSize).toBe(0);
    expect(r.body.associations).toEqual({ scenes: [], sleep: [] });
  });
});

describe("用例 6/7：AI 对话（真实 provider）", () => {
  let conversationId: string;

  it.skipIf(!aiProviderReady)("配置后回复含真实 provider/model 且持久化可回读", async () => {
    const r = await req("/api/assistant/chat", {
      method: "POST",
      token: a.accessToken,
      body: { message: "我最近在做什么？请结合我的记忆简短回答。", conversationId: null },
    });
    expect(r.status).toBe(200);
    expect(typeof r.body.provider).toBe("string");
    expect(typeof r.body.model).toBe("string");
    expect(r.body.message.role).toBe("assistant");
    expect(r.body.message.content.length).toBeGreaterThan(0);
    conversationId = r.body.conversationId;

    const conv = await req(`/api/assistant/conversations/${conversationId}`, {
      token: a.accessToken,
    });
    expect(conv.status).toBe(200);
    expect(conv.body.messages.length).toBeGreaterThanOrEqual(2);
  }, 90_000);

  it.skipIf(!aiProviderReady)("B 不能读 A 的对话 → 404", async () => {
    const r = await req(`/api/assistant/conversations/${conversationId}`, {
      token: b.accessToken,
    });
    expect([403, 404]).toContain(r.status);
  });

  it("未配置时 → 503 AI_PROVIDER_UNAVAILABLE（临时移除网关环境变量）", async () => {
    const key = process.env.KIMI_AGENTGW_API_KEY;
    const url = process.env.KIMI_AGENTGW_BASE_URL;
    delete process.env.KIMI_AGENTGW_API_KEY;
    delete process.env.KIMI_AGENTGW_BASE_URL;
    try {
      const r = await req("/api/assistant/chat", {
        method: "POST",
        token: a.accessToken,
        body: { message: "测试", conversationId: null },
      });
      expect(r.status).toBe(503);
      expect(r.body.error.code).toBe("AI_PROVIDER_UNAVAILABLE");
    } finally {
      process.env.KIMI_AGENTGW_API_KEY = key;
      process.env.KIMI_AGENTGW_BASE_URL = url;
    }
  });
});

describe("用例 8：推送", () => {
  const endpoint = "https://push.example.test/sub/abc123";

  it("VAPID 未配置 → vapid-public-key 503 PUSH_NOT_CONFIGURED", async () => {
    const r = await req("/api/push/vapid-public-key");
    expect(r.status).toBe(503);
    expect(r.body.error.code).toBe("PUSH_NOT_CONFIGURED");
  });

  it("订阅保存与删除", async () => {
    const sub = await req("/api/push/subscriptions", {
      method: "POST",
      token: a.accessToken,
      body: { endpoint, keys: { p256dh: "testp256dh", auth: "testauth" } },
    });
    expect(sub.status).toBe(201);
    const del = await req("/api/push/subscriptions", {
      method: "DELETE",
      token: a.accessToken,
      body: { endpoint },
    });
    expect(del.status).toBe(204);
  });

  it("dispatch 无密钥 → 401；错误密钥被拒（403，或未配置时 503），均不得通过", async () => {
    const noSecret = await req("/api/internal/push/dispatch", {
      method: "POST",
      body: { type: "weekly", scheduledFor: "2026-W50" },
    });
    expect(noSecret.status).toBe(401);
    const wrong = await req("/api/internal/push/dispatch", {
      method: "POST",
      headers: { "X-Dispatch-Secret": "wrong-secret" },
      body: { type: "weekly", scheduledFor: "2026-W50" },
    });
    expect([403, 503]).toContain(wrong.status); // 403=密钥无效；503=密钥未配置（无法校验，明确拒绝）
  });

  it("VAPID 未配置时 dispatch（密钥正确）→ 503，不伪造成功", async () => {
    const secret = process.env.PUSH_DISPATCH_SECRET;
    if (!secret) {
      // 平台未注入 PUSH_DISPATCH_SECRET：401/503 均属明确拒绝，不伪造成功
      const r = await req("/api/internal/push/dispatch", {
        method: "POST",
        headers: { "X-Dispatch-Secret": "any" },
        body: { type: "weekly", scheduledFor: "2026-W50" },
      });
      expect([401, 403, 503]).toContain(r.status);
      return;
    }
    const r = await req("/api/internal/push/dispatch", {
      method: "POST",
      headers: { "X-Dispatch-Secret": secret },
      body: { type: "weekly", scheduledFor: "2026-W50" },
    });
    expect(r.status).toBe(503);
    expect(r.body.error.code).toBe("PUSH_NOT_CONFIGURED");
  });
});

describe("用例 9：订单与支付", () => {
  let orderId: string;

  it("价格由服务端计算：硬装 24 页 = 7500 分，软装 20 页 = 4900 分", async () => {
    const hard = await req("/api/orders", {
      method: "POST",
      token: a.accessToken,
      body: { spec: "A5_HARD_COVER", pages: 24 },
    });
    expect(hard.status).toBe(201);
    expect(hard.body.amountFen).toBe(7500);
    expect(hard.body.currency).toBe("CNY");
    expect(hard.body.status).toBe("pending_payment");
    orderId = hard.body.id;

    const soft = await req("/api/orders", {
      method: "POST",
      token: a.accessToken,
      body: { spec: "A5_SOFT_COVER", pages: 20 },
    });
    expect(soft.body.amountFen).toBe(4900);
  });

  it("奇数页/超范围 → 422", async () => {
    const r = await req("/api/orders", {
      method: "POST",
      token: a.accessToken,
      body: { spec: "A5_HARD_COVER", pages: 21 },
    });
    expect(r.status).toBe(422);
  });

  it("未配置支付 → wechat-native 503 PAYMENT_NOT_CONFIGURED，不伪造 codeUrl", async () => {
    const r = await req(`/api/orders/${orderId}/payments/wechat-native`, {
      method: "POST",
      token: a.accessToken,
    });
    expect(r.status).toBe(503);
    expect(r.body.error.code).toBe("PAYMENT_NOT_CONFIGURED");
  });

  it("伪造回调不能改 paid", async () => {
    const fake = await req("/api/payments/wechat/notify", {
      method: "POST",
      body: { out_trade_no: orderId, trade_state: "SUCCESS" },
      headers: {
        "Wechatpay-Signature": "fake",
        "Wechatpay-Timestamp": "1700000000",
        "Wechatpay-Nonce": "fake",
        "Wechatpay-Serial": "fake",
      },
    });
    expect([400, 401, 503]).toContain(fake.status);
    const o = await req(`/api/orders/${orderId}`, { token: a.accessToken });
    expect(o.body.status).toBe("pending_payment");
    expect(o.body.paymentStatus).toBe("unpaid");
  });

  it("B 不能读 A 的订单 → 404", async () => {
    const r = await req(`/api/orders/${orderId}`, { token: b.accessToken });
    expect([403, 404]).toContain(r.status);
  });
});

describe("增量同步", () => {
  it("changes 只含当前用户数据；mutations 幂等", async () => {
    const changes = await req("/api/sync/changes?cursor=0", { token: a.accessToken });
    expect(changes.status).toBe(200);
    expect(Array.isArray(changes.body.changes)).toBe(true);

    const mutId = `mut-${RUN}`;
    const m1 = await req("/api/sync/mutations", {
      method: "POST",
      token: a.accessToken,
      body: {
        clientMutationId: mutId,
        entityType: "goal",
        operation: "upsert",
        entityId: null,
        data: { title: "同步目标", category: "同步" },
        baseVersion: null,
      },
    });
    expect(m1.status).toBe(200);
    expect(m1.body.duplicate).toBe(false);
    const m2 = await req("/api/sync/mutations", {
      method: "POST",
      token: a.accessToken,
      body: {
        clientMutationId: mutId,
        entityType: "goal",
        operation: "upsert",
        entityId: null,
        data: { title: "同步目标", category: "同步" },
        baseVersion: null,
      },
    });
    expect(m2.status).toBe(200);
    expect(m2.body.duplicate).toBe(true);
    expect(m2.body.entity.id).toBe(m1.body.entity.id);
  });

  it("SSE events 返回 text/event-stream 并含心跳", async () => {
    const res = await app.fetch(
      new Request(`${BASE}/api/sync/events?cursor=0`, {
        headers: { Authorization: `Bearer ${a.accessToken}` },
      }),
    );
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toContain("text/event-stream");
    const reader = res.body!.getReader();
    const decoder = new TextDecoder();
    let text = "";
    const { value } = await reader.read();
    text += decoder.decode(value);
    expect(text).toMatch(/event: (change|heartbeat)/);
    await reader.cancel();
  }, 30_000);
});

describe("登出与令牌", () => {
  it("logout 撤销 refresh token；refresh 轮换后旧 token 立即失效", async () => {
    const reg = await register(`136${RUN}04`.slice(0, 11).padEnd(11, "0"), "丙同学");
    const r1 = await req("/api/auth/refresh", {
      method: "POST",
      body: { refreshToken: reg.refreshToken },
    });
    expect(r1.status).toBe(200);
    // 旧 token 已撤销，再使用 → 401
    const r2 = await req("/api/auth/refresh", {
      method: "POST",
      body: { refreshToken: reg.refreshToken },
    });
    expect(r2.status).toBe(401);
    // logout 撤销新 token
    const out = await req("/api/auth/logout", {
      method: "POST",
      token: r1.body.accessToken,
      body: { refreshToken: r1.body.refreshToken },
    });
    expect(out.status).toBe(204);
    const r3 = await req("/api/auth/refresh", {
      method: "POST",
      body: { refreshToken: r1.body.refreshToken },
    });
    expect(r3.status).toBe(401);
  });
});
