/** 能力探测：只报告 configured true/false，不泄露任何值。 */

export function capabilities() {
  const face = !!process.env.FACE_MODEL_URL; // 人脸检测/向量化模型端点（未供给 → false）
  const emotion = !!process.env.EMOTION_MODEL_URL; // 表情线索模型端点（未供给 → false）
  const ai =
    !!(process.env.AI_API_KEY && process.env.AI_BASE_URL && process.env.AI_TEXT_MODEL) ||
    !!(process.env.KIMI_AGENTGW_API_KEY && process.env.KIMI_AGENTGW_BASE_URL);
  const push = !!(process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY);
  const payment = !!(
    process.env.WECHAT_PAY_APPID &&
    process.env.WECHAT_PAY_MCHID &&
    process.env.WECHAT_PAY_PRIVATE_KEY &&
    process.env.WECHAT_PAY_SERIAL_NO &&
    process.env.WECHAT_PAY_APIV3_KEY &&
    process.env.WECHAT_PAY_NOTIFY_URL
  );
  return { face, emotion, ai, push, payment };
}

export const SERVER_VERSION = "liuji-backend-1.0.0";
