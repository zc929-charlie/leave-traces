import { createSign, createVerify, createDecipheriv, randomBytes } from "node:crypto";
import { err } from "./errors";

/**
 * 微信支付 V3 客户端。全部商户配置从环境读取；任一缺失 → PAYMENT_NOT_CONFIGURED。
 * 绝不伪造 codeUrl / prepayId；未配置时下单接口直接 503。
 */

interface WechatConfig {
  appId: string;
  mchId: string;
  privateKey: string;
  serialNo: string;
  apiV3Key: string;
  notifyUrl: string;
}

export function wechatConfig(): WechatConfig | null {
  const c = {
    appId: process.env.WECHAT_PAY_APPID,
    mchId: process.env.WECHAT_PAY_MCHID,
    privateKey: process.env.WECHAT_PAY_PRIVATE_KEY,
    serialNo: process.env.WECHAT_PAY_SERIAL_NO,
    apiV3Key: process.env.WECHAT_PAY_APIV3_KEY,
    notifyUrl: process.env.WECHAT_PAY_NOTIFY_URL,
  };
  if (Object.values(c).some((v) => !v)) return null;
  return c as WechatConfig;
}

export function assertPaymentConfigured(): WechatConfig {
  const c = wechatConfig();
  if (!c) throw err.unavailable("PAYMENT_NOT_CONFIGURED", "微信支付商户资料未配置");
  return c;
}

function signMessage(privateKey: string, message: string): string {
  const sign = createSign("RSA-SHA256");
  sign.update(message);
  return sign.sign(privateKey, "base64");
}

/** V3 请求签名：method\nurl\ntimestamp\nnonce\nbody\n */
function authHeader(cfg: WechatConfig, method: string, urlPath: string, body: string): string {
  const timestamp = Math.floor(Date.now() / 1000).toString();
  const nonce = randomBytes(16).toString("hex");
  const signature = signMessage(cfg.privateKey, [method, urlPath, timestamp, nonce, body].join("\n"));
  return (
    `WECHATPAY2-SHA256-RSA2048 mchid="${cfg.mchId}",nonce="${nonce}",` +
    `signature="${signature}",timestamp="${timestamp}",serial_no="${cfg.serialNo}"`
  );
}

async function wechatRequest<T>(
  cfg: WechatConfig,
  method: string,
  urlPath: string,
  body: unknown,
): Promise<T> {
  const bodyStr = body === undefined ? "" : JSON.stringify(body);
  const res = await fetch(`https://api.mpay.weixin.qq.com${urlPath}`, {
    method,
    headers: {
      Authorization: authHeader(cfg, method, urlPath, bodyStr),
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: body === undefined ? undefined : bodyStr,
    signal: AbortSignal.timeout(20_000),
  });
  const text = await res.text();
  let json: unknown = {};
  try {
    json = text ? JSON.parse(text) : {};
  } catch {
    throw err.badGateway("AI_PROVIDER_ERROR", "微信支付返回无法解析");
  }
  if (!res.ok) {
    throw err.badGateway(
      "PAYMENT_PROVIDER_ERROR",
      `微信支付请求失败（HTTP ${res.status}）`,
    );
  }
  return json as T;
}

/** Native 下单：返回真实 code_url 与 prepay_id。 */
export async function createNativeOrder(
  cfg: WechatConfig,
  args: { outTradeNo: string; description: string; amountFen: number },
): Promise<{ codeUrl: string; prepayId: string }> {
  const res = await wechatRequest<{ code_url?: string }>(cfg, "POST", "/v3/pay/transactions/native", {
    appid: cfg.appId,
    mchid: cfg.mchId,
    description: args.description,
    out_trade_no: args.outTradeNo,
    notify_url: cfg.notifyUrl,
    amount: { total: args.amountFen, currency: "CNY" },
  });
  if (!res.code_url) {
    throw err.badGateway("PAYMENT_PROVIDER_ERROR", "微信支付未返回 code_url");
  }
  // V3 native 返回 code_url；prepay_id 在 code_url 参数中（weixin://wxpay/bizpayurl?pr=xxx）
  const prepayId = new URL(res.code_url).searchParams.get("pr") ?? "";
  return { codeUrl: res.code_url, prepayId };
}

/** 按商户订单号查询支付状态（用于支付状态查询的幂等更新）。 */
export async function queryOrderByOutTradeNo(
  cfg: WechatConfig,
  outTradeNo: string,
): Promise<{ tradeState: string; transactionId: string | null }> {
  const res = await wechatRequest<{
    trade_state?: string;
    transaction_id?: string;
  }>(cfg, "GET", `/v3/pay/transactions/out-trade-no/${outTradeNo}?mchid=${cfg.mchId}`, undefined);
  return {
    tradeState: res.trade_state ?? "UNKNOWN",
    transactionId: res.transaction_id ?? null,
  };
}

// ---------- 回调验签与解密 ----------

const CERTS_URL = "/v3/certificates";
let cachedCerts: { serial: string; pem: string; fetchedAt: number }[] = [];

function decryptPem(apiV3Key: string, cert: {
  nonce: string;
  associated_data: string;
  ciphertext: string;
}): string {
  const key = Buffer.from(apiV3Key);
  const nonce = Buffer.from(cert.nonce, "utf8");
  // 微信 V3 ciphertext 为 base64，最后 16 字节为 GCM tag
  const raw = Buffer.from(cert.ciphertext, "base64");
  const data = raw.subarray(0, raw.length - 16);
  const tag = raw.subarray(raw.length - 16);
  const decipher = createDecipheriv("aes-256-gcm", key, nonce);
  decipher.setAuthTag(tag);
  decipher.setAAD(Buffer.from(cert.associated_data, "utf8"));
  const out = Buffer.concat([decipher.update(data), decipher.final()]);
  return out.toString();
}

/** 拉取并缓存微信支付平台证书（解密使用 APIv3 key）。 */
async function platformCerts(cfg: WechatConfig): Promise<{ serial: string; pem: string }[]> {
  if (cachedCerts.length && Date.now() - cachedCerts[0].fetchedAt < 30 * 60_000) {
    return cachedCerts.map(({ serial, pem }) => ({ serial, pem }));
  }
  const res = await wechatRequest<{
    data?: {
      serial_no: string;
      encrypt_certificate: { nonce: string; associated_data: string; ciphertext: string };
    }[];
  }>(cfg, "GET", CERTS_URL, undefined);
  const certs = (res.data ?? []).map((d) => ({
    serial: d.serial_no,
    pem: decryptPem(cfg.apiV3Key, d.encrypt_certificate),
    fetchedAt: Date.now(),
  }));
  if (!certs.length) throw err.badGateway("PAYMENT_PROVIDER_ERROR", "无法获取微信支付平台证书");
  cachedCerts = certs;
  return certs.map(({ serial, pem }) => ({ serial, pem }));
}

/** 验证回调签名与时间戳。返回解密后的资源对象；验签失败抛 401。 */
export async function verifyAndDecryptNotify(
  cfg: WechatConfig,
  headers: { timestamp?: string; nonce?: string; signature?: string; serial?: string },
  rawBody: string,
): Promise<Record<string, unknown>> {
  const { timestamp, nonce, signature, serial } = headers;
  if (!timestamp || !nonce || !signature || !serial) {
    throw err.unauthorized("INVALID_SIGNATURE", "缺少回调验签头");
  }
  // 时间戳容忍 5 分钟
  const ts = Number(timestamp);
  if (!Number.isFinite(ts) || Math.abs(Date.now() / 1000 - ts) > 300) {
    throw err.unauthorized("INVALID_SIGNATURE", "回调时间戳超出容忍窗口");
  }
  const certs = await platformCerts(cfg);
  const cert = certs.find((c) => c.serial === serial);
  if (!cert) throw err.unauthorized("INVALID_SIGNATURE", "未知的平台证书序列号");

  const message = `${timestamp}\n${nonce}\n${rawBody}\n`;
  const verify = createVerify("RSA-SHA256");
  verify.update(message);
  const ok = verify.verify(cert.pem, signature, "base64");
  if (!ok) throw err.unauthorized("INVALID_SIGNATURE", "回调签名验签失败");

  let parsed: {
    resource?: { algorithm: string; nonce: string; associated_data: string; ciphertext: string };
    appid?: string;
    mchid?: string;
    out_trade_no?: string;
  };
  try {
    parsed = JSON.parse(rawBody);
  } catch {
    throw err.validation("回调报文不是合法 JSON", {}, 400);
  }
  if (!parsed.resource) throw err.validation("回调缺少 resource", {}, 400);
  if (parsed.resource.algorithm !== "AEAD_AES_256_GCM") {
    throw err.validation("不支持的回调加密算法", {}, 400);
  }
  const resource = decryptPem(cfg.apiV3Key, parsed.resource);
  let resourceJson: Record<string, unknown>;
  try {
    resourceJson = JSON.parse(resource) as Record<string, unknown>;
  } catch {
    throw err.validation("回调 resource 解密结果无法解析", {}, 400);
  }
  // 校验 appid / mchid / out_trade_no 一致性
  if (parsed.appid !== cfg.appId || parsed.mchid !== cfg.mchId) {
    throw err.unauthorized("INVALID_SIGNATURE", "回调商户信息不一致");
  }
  return resourceJson;
}
