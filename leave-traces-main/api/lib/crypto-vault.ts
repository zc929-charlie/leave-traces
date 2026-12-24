/**
 * crypto-vault.ts — 通用 AES-256-GCM 字符串密封/开启。
 * 与 biometric.ts 使用同一主密钥派生方式，用于加密设备对称密钥等非生物数据。
 * 输出格式：base64(iv[12] || authTag[16] || ciphertext)。
 */
import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
  timingSafeEqual,
} from "node:crypto";

function masterKey(): Buffer {
  const k = process.env.BIOMETRIC_ENCRYPTION_KEY;
  if (!k) throw new Error("BIOMETRIC_ENCRYPTION_KEY 未配置");
  return createHash("sha256").update(k).digest();
}

export function sealString(plain: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", masterKey(), iv);
  const ct = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([iv, tag, ct]).toString("base64");
}

export function openString(sealed: string): string {
  const buf = Buffer.from(sealed, "base64");
  const iv = buf.subarray(0, 12);
  const tag = buf.subarray(12, 28);
  const ct = buf.subarray(28);
  const decipher = createDecipheriv("aes-256-gcm", masterKey(), iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ct), decipher.final()]).toString("utf8");
}

/** 常量时间比较两个 hex 签名，避免计时侧信道。 */
export function safeEqualHex(a: string, b: string): boolean {
  const ba = Buffer.from(a, "hex");
  const bb = Buffer.from(b, "hex");
  if (ba.length !== bb.length) return false;
  return timingSafeEqual(ba, bb);
}
