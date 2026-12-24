/**
 * device-signing.ts — 校园设备密钥与 HMAC 签名。
 *
 * 注册：生成随机对称密钥，明文仅在注册响应中返回一次；服务端只存其加密形式与哈希。
 * 事件：设备用密钥对 canonical 字符串做 HMAC-SHA256，服务端解密后常量时间校验；
 * nonce 由数据库唯一约束兜底防重放。
 */
import { createHmac, createHash, randomBytes } from "node:crypto";
import { safeEqualHex } from "./crypto-vault";

export function generateDeviceSecret(): string {
  return randomBytes(32).toString("base64url");
}

export function hashSecret(secret: string): string {
  return createHash("sha256").update(secret).digest("hex");
}

/** 构造待签名的 canonical 字符串：字段以换行连接，顺序固定。 */
export function canonicalString(input: {
  deviceId: string;
  nonce: string;
  timestamp: string;
  body: string;
}): string {
  return [input.deviceId, input.nonce, input.timestamp, input.body].join("\n");
}

export function hmacSign(secret: string, canonical: string): string {
  return createHmac("sha256", secret).update(canonical).digest("hex");
}

export function verifyHmac(secret: string, canonical: string, signature: string): boolean {
  const expected = hmacSign(secret, canonical);
  return safeEqualHex(expected, signature);
}
