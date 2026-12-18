import { setVapidDetails, sendNotification } from "web-push";
import { err } from "./errors";

/** VAPID 未配置时，发送不可用（capability false）。密钥只从环境读取。 */
export function vapidPublicKey(): string {
  const k = process.env.VAPID_PUBLIC_KEY;
  if (!k) throw err.unavailable("PUSH_NOT_CONFIGURED", "推送未配置");
  return k;
}

export function isPushConfigured(): boolean {
  return !!(process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY);
}

function configure() {
  const pub = process.env.VAPID_PUBLIC_KEY;
  const priv = process.env.VAPID_PRIVATE_KEY;
  if (!pub || !priv) throw err.unavailable("PUSH_NOT_CONFIGURED", "推送未配置");
  setVapidDetails(process.env.VAPID_SUBJECT || "mailto:admin@example.com", pub, priv);
}

export interface PushSendResult {
  status: "sent" | "expired" | "failed";
}

/** 真实 Web Push 发送。404/410 = 订阅失效（调用方清理）。其余错误 = failed，不伪造成功。 */
export async function sendPush(subscription: {
  endpoint: string;
  keys: { p256dh: string; auth: string };
}, payload: Record<string, unknown>): Promise<PushSendResult> {
  configure();
  try {
    await sendNotification(subscription as never, JSON.stringify(payload));
    return { status: "sent" };
  } catch (e) {
    const status = (e as { statusCode?: number }).statusCode;
    if (status === 404 || status === 410) return { status: "expired" };
    return { status: "failed" };
  }
}
