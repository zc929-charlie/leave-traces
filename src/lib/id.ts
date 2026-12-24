/**
 * 【新增文件 · 2026-12-22】通用 ID 生成。
 *
 * crypto.randomUUID 只在安全上下文提供：用 file:// 双击打开、或用局域网 http 访问时，
 * Chrome 会把它设为 undefined，直接调用会抛 TypeError（表现为「保存失败，请稍后再试」）。
 * 这里统一走带回退的实现，保证离线版也能新增记录。
 */
export function newId(): string {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID()
  } catch {
    // 继续走回退实现
  }
  const bytes = new Uint8Array(16)
  try {
    crypto.getRandomValues(bytes)
  } catch {
    for (let i = 0; i < bytes.length; i += 1) bytes[i] = Math.floor(Math.random() * 256)
  }
  bytes[6] = (bytes[6] & 0x0f) | 0x40
  bytes[8] = (bytes[8] & 0x3f) | 0x80
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}
