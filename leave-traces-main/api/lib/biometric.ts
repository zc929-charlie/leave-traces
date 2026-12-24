import { createCipheriv, createDecipheriv, randomBytes, createHash } from "node:crypto";

/** AES-256-GCM 加密生物模板。BIOMETRIC_ENCRYPTION_KEY 缺失时不可加密，直接报配置错误。 */
function key(): Buffer {
  const k = process.env.BIOMETRIC_ENCRYPTION_KEY;
  if (!k) {
    throw new Error("BIOMETRIC_ENCRYPTION_KEY 未配置");
  }
  return createHash("sha256").update(k).digest();
}

export function encryptEmbedding(vec: number[]): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(), iv);
  const data = Buffer.from(JSON.stringify(vec));
  const enc = Buffer.concat([cipher.update(data), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([iv, tag, enc]).toString("base64");
}

export function decryptEmbedding(payload: string): number[] {
  const buf = Buffer.from(payload, "base64");
  const iv = buf.subarray(0, 12);
  const tag = buf.subarray(12, 28);
  const enc = buf.subarray(28);
  const decipher = createDecipheriv("aes-256-gcm", key(), iv);
  decipher.setAuthTag(tag);
  const dec = Buffer.concat([decipher.update(enc), decipher.final()]);
  return JSON.parse(dec.toString()) as number[];
}

/** 余弦相似度，用于真实向量匹配。 */
export function cosineSimilarity(a: number[], b: number[]): number {
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  if (na === 0 || nb === 0) return 0;
  return dot / (Math.sqrt(na) * Math.sqrt(nb));
}
