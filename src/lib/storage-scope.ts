/**
 * 【新增文件 · 2026-12-22 · 注册功能】本地数据作用域。
 *
 * 访客与每个本机账号使用不同的 localStorage 前缀，避免多个账号互相看到记录；
 * 访客仍兼容改造前的无前缀旧键，已有演示数据不会丢。
 */
const PREFIX = 'liuji'

const LEGACY_KEYS: Record<string, string> = {
  memories: 'liuji-memories',
  goals: 'liuji-goals',
  activities: 'liuji-activities.v1',
  'demo-ignored': 'liuji-demo-ignored',
}

let scope = 'guest'
let remoteWriteListener: (() => void) | null = null

export function setStorageScope(next: string) {
  scope = next
}

/** 服务端账号写入本地缓存后，通知同步模块把数据推到演示后端 */
export function setRemoteWriteListener(fn: (() => void) | null) {
  remoteWriteListener = fn
}

/** 当前作用域下的全部键值（用于整包同步）。 */
export function listScopedValues(): Record<string, string> {
  const prefix = `${PREFIX}:${scope}:`
  const out: Record<string, string> = {}
  try {
    for (let i = 0; i < localStorage.length; i += 1) {
      const key = localStorage.key(i)
      if (key && key.startsWith(prefix)) out[key.slice(prefix.length)] = localStorage.getItem(key) ?? ''
    }
  } catch {
    // 存储不可用则返回空
  }
  return out
}

/** 用服务端返回的快照覆盖当前作用域。 */
export function applyScopedValues(data: Record<string, string>) {
  const prefix = `${PREFIX}:${scope}:`
  try {
    for (const [base, value] of Object.entries(data)) {
      if (typeof value === 'string') localStorage.setItem(`${prefix}${base}`, value)
    }
  } catch {
    // 忽略存储异常
  }
}

export function getStorageScope() {
  return scope
}

export function scopeKey(base: string) {
  return `${PREFIX}:${scope}:${base}`
}

export function readScoped(base: string): string | null {
  try {
    const value = localStorage.getItem(scopeKey(base))
    if (value !== null) return value
    if (scope === 'guest') return localStorage.getItem(LEGACY_KEYS[base] ?? `${PREFIX}-${base}`)
    return null
  } catch {
    return null
  }
}

/** 返回是否写入成功；存储被禁用时调用方不能提示保存成功。 */
export function writeScoped(base: string, value: string): boolean {
  try {
    localStorage.setItem(scopeKey(base), value)
    if (scope.startsWith('remote-')) remoteWriteListener?.()
    return true
  } catch {
    return false
  }
}
