import { Hono } from "hono";
import { z } from "zod";
import { eq } from "drizzle-orm";
import { getDb } from "../queries/connection";
import { orders, payments } from "@db/schema";
import { requireAuth, authUser } from "../lib/authn";
import { err } from "../lib/errors";
import { parseBody } from "../lib/validate";
import { withIdempotency } from "../lib/idempotency";
import { isoReq } from "../services/serialize";
import { rateLimit } from "../lib/ratelimit";
import {
  wechatConfig,
  assertPaymentConfigured,
  createNativeOrder,
  queryOrderByOutTradeNo,
  verifyAndDecryptNotify,
} from "../lib/wechatpay";
import { log } from "../lib/logger";

/** 价格规则（服务端唯一事实源）：硬装 6900 分，软装 4900 分；20 页以上每增加 2 页加 300 分。 */
export function computeAmountFen(spec: "A5_HARD_COVER" | "A5_SOFT_COVER", pages: number): number {
  const base = spec === "A5_HARD_COVER" ? 6900 : 4900;
  const extra = ((pages - 20) / 2) * 300;
  return base + extra;
}

export const ordersRoutes = new Hono();

const authed = new Hono();
authed.use("*", requireAuth);

const createSchema = z.object({
  spec: z.enum(["A5_HARD_COVER", "A5_SOFT_COVER"]),
  pages: z
    .number()
    .int()
    .min(20, "页数最少 20")
    .max(60, "页数最多 60")
    .refine((v) => v % 2 === 0, "页数必须为偶数"),
});

function orderJson(o: typeof orders.$inferSelect) {
  return {
    id: o.id,
    spec: o.spec,
    pages: o.pages,
    amountFen: o.amountFen,
    currency: o.currency,
    status: o.status,
    createdAt: isoReq(o.createdAt),
  };
}

async function paymentStatusOf(orderId: string): Promise<{
  paymentStatus: "unpaid" | "processing" | "paid" | "failed";
  transactionId: string | null;
}> {
  const db = getDb();
  const order = await db.query.orders.findFirst({ where: eq(orders.id, orderId) });
  if (!order) return { paymentStatus: "unpaid", transactionId: null };
  if (order.status === "paid") return { paymentStatus: "paid", transactionId: order.transactionId };
  const pay = await db.query.payments.findFirst({ where: eq(payments.orderId, orderId) });
  if (pay) {
    if (pay.status === "paid") return { paymentStatus: "paid", transactionId: order.transactionId };
    if (pay.status === "failed") return { paymentStatus: "failed", transactionId: null };
    return { paymentStatus: "processing", transactionId: null };
  }
  return { paymentStatus: "unpaid", transactionId: null };
}

// POST /api/orders（认证）—— 客户端不能传金额，价格由服务端计算
authed.post("/", async (c) => {
  const me = authUser(c);
  const body = await parseBody(c, createSchema);
  const result = await withIdempotency(c, me.id, body, async () => {
    const db = getDb();
    const id = crypto.randomUUID();
    await db.insert(orders).values({
      id,
      ownerId: me.id,
      spec: body.spec,
      pages: body.pages,
      amountFen: computeAmountFen(body.spec, body.pages),
      currency: "CNY",
      status: "pending_payment",
    });
    const row = (await db.query.orders.findFirst({ where: eq(orders.id, id) }))!;
    return { status: 201, payload: orderJson(row) };
  });
  return c.json(result.payload, result.status as 201);
});

// GET /api/orders/{id}（认证，owner；配置后可实时查询微信侧状态并幂等更新）
authed.get("/:id", async (c) => {
  const me = authUser(c);
  const db = getDb();
  const order = await db.query.orders.findFirst({ where: eq(orders.id, c.req.param("id")) });
  if (!order || order.ownerId !== me.id) throw err.notFound();

  const cfg = wechatConfig();
  if (cfg && order.status === "pending_payment") {
    const pay = await db.query.payments.findFirst({ where: eq(payments.orderId, order.id) });
    if (pay && pay.status === "processing") {
      try {
        const st = await queryOrderByOutTradeNo(cfg, order.id);
        if (st.tradeState === "SUCCESS") {
          await markOrderPaid(order.id, st.transactionId);
          const fresh = (await db.query.orders.findFirst({ where: eq(orders.id, order.id) }))!;
          return c.json({ ...orderJson(fresh), paymentStatus: "paid", transactionId: st.transactionId });
        }
      } catch (e) {
        log.error("wechat order status query failed", { orderId: order.id, error: String(e) });
      }
    }
  }

  const ps = await paymentStatusOf(order.id);
  return c.json({ ...orderJson(order), ...ps });
});

// POST /api/orders/{id}/payments/wechat-native（认证，owner；仅 pending_payment）
authed.post(
  "/:id/payments/wechat-native",
  rateLimit({ key: "wechat-native", max: 30, windowMs: 10 * 60_000 }),
  async (c) => {
    const me = authUser(c);
    const cfg = assertPaymentConfigured(); // 未配置 → 503 PAYMENT_NOT_CONFIGURED，不伪造 codeUrl
    const db = getDb();
    const order = await db.query.orders.findFirst({ where: eq(orders.id, c.req.param("id")) });
    if (!order || order.ownerId !== me.id) throw err.notFound();
    if (order.status !== "pending_payment") {
      throw err.conflict("ORDER_NOT_PAYABLE", "订单当前不可发起支付");
    }
    const existing = await db.query.payments.findFirst({
      where: eq(payments.orderId, order.id),
    });
    if (existing && existing.status === "processing" && existing.prepayId) {
      // 幂等：已有进行中的支付单，复用（code_url 不持久化，重新下单取新的由微信幂等）
      throw err.conflict("PAYMENT_IN_PROGRESS", "已有进行中的支付，请查询支付状态");
    }
    const { codeUrl, prepayId } = await createNativeOrder(cfg, {
      outTradeNo: order.id,
      description: `留迹纪念册 ${order.spec === "A5_HARD_COVER" ? "A5 硬装" : "A5 软装"} ${order.pages} 页`,
      amountFen: order.amountFen,
    });
    await db.insert(payments).values({
      id: crypto.randomUUID(),
      orderId: order.id,
      provider: "wechat_native",
      prepayId,
      status: "processing",
    });
    return c.json({
      orderId: order.id,
      codeUrl,
      prepayId,
      amountFen: order.amountFen,
      status: "processing",
    });
  },
);

async function markOrderPaid(orderId: string, transactionId: string | null) {
  const db = getDb();
  const order = await db.query.orders.findFirst({ where: eq(orders.id, orderId) });
  if (!order) return;
  if (order.status === "paid") return; // 幂等：已支付不重复更新
  await db
    .update(orders)
    .set({ status: "paid", transactionId, updatedAt: new Date() })
    .where(eq(orders.id, orderId));
  await db
    .update(payments)
    .set({ status: "paid", updatedAt: new Date() })
    .where(eq(payments.orderId, orderId));
}

// POST /api/payments/wechat/notify（微信回调，无用户 Bearer）
const notify = new Hono();
notify.post("/wechat/notify", async (c) => {
  const cfg = wechatConfig();
  if (!cfg) {
    // 未配置商户资料：明确 503，绝不仅凭请求体改状态
    throw err.unavailable("PAYMENT_NOT_CONFIGURED", "微信支付商户资料未配置");
  }
  const rawBody = await c.req.text();
  const resource = await verifyAndDecryptNotify(
    cfg,
    {
      timestamp: c.req.header("Wechatpay-Timestamp"),
      nonce: c.req.header("Wechatpay-Nonce"),
      signature: c.req.header("Wechatpay-Signature"),
      serial: c.req.header("Wechatpay-Serial"),
    },
    rawBody,
  );
  const outTradeNo = String(resource.out_trade_no ?? "");
  const tradeState = String(resource.trade_state ?? "");
  const transactionId = (resource.transaction_id as string | undefined) ?? null;
  const amountTotal = (resource.amount as { total?: number } | undefined)?.total;

  const db = getDb();
  const order = await db.query.orders.findFirst({ where: eq(orders.id, outTradeNo) });
  if (!order) {
    return c.json({ code: "ORDER_NOT_FOUND", message: "订单不存在" }, 404);
  }
  // 金额校验：不一致拒绝入账
  if (tradeState === "SUCCESS" && amountTotal !== order.amountFen) {
    return c.json({ code: "AMOUNT_MISMATCH", message: "金额不一致" }, 400);
  }
  if (tradeState === "SUCCESS") {
    await markOrderPaid(order.id, transactionId);
  }
  return c.json({ code: "SUCCESS", message: "成功" });
});

ordersRoutes.route("/", authed);
export const wechatNotifyRoutes = notify;
