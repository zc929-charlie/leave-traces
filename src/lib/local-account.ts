/**
 * 【新增文件 · 2026-12-22 · 注册功能】本机账号。
 *
 * 后端源码尚未恢复（npm run build:server 解析不到 @db/schema），因此注册提供两条路径：
 * 1) 服务端可用时走 /auth/register，数据进数据库；
 * 2) 明确选择「本机账号」时，账号只存在当前浏览器，数据按账号隔离，界面标注「本机账号」。
 * 本机账号的密码做加盐 PBKDF2 哈希，仅用于离线演示，不等同生产环境的安全方案。
 */
import { newId } from './id'
import { setStorageScope } from './storage-scope'

const ACCOUNTS_KEY = 'liuji.local-accounts.v1'
const SESSION_KEY = 'liuji.local-session.v1'
export const LOCAL_SCOPE_PREFIX = 'acct-'

export interface LocalAccount {
  id: string
  phone: string
  displayName: string
  salt: string
  hash: string
  createdAt: string
}

export class LocalAccountError extends Error {
  code: 'PHONE_TAKEN' | 'BAD_CREDENTIALS' | 'STORAGE_UNAVAILABLE'

  constructor(code: LocalAccountError['code'], message: string) {
    super(message)
    this.name = 'LocalAccountError'
    this.code = code
  }
}

function readAccounts(): LocalAccount[] {
  try {
    const raw = localStorage.getItem(ACCOUNTS_KEY)
    const parsed = raw ? JSON.parse(raw) : []
    return Array.isArray(parsed) ? (parsed as LocalAccount[]) : []
  } catch {
    return []
  }
}

function writeAccounts(list: LocalAccount[]): boolean {
  try {
    localStorage.setItem(ACCOUNTS_KEY, JSON.stringify(list))
    return true
  } catch {
    return false
  }
}

function randomBytes(length: number): Uint8Array {
  const bytes = new Uint8Array(length)
  try {
    crypto.getRandomValues(bytes)
    return bytes
  } catch {
    // 极少数环境（如被策略限制的 file://）取不到安全随机数：退化为时间+随机数，仅用于离线演示
    for (let i = 0; i < length; i += 1) bytes[i] = Math.floor(Math.random() * 256)
    return bytes
  }
}

function randomSalt(): string {
  return Array.from(randomBytes(16), (b) => b.toString(16).padStart(2, '0')).join('')
}


function weakHash(input: string): string {
  let hash = 0x811c9dc5
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i)
    hash = Math.imul(hash, 0x01000193) >>> 0
  }
  return `weak-${hash.toString(16)}`
}

async function hashPassword(password: string, salt: string): Promise<string> {
  const subtle = globalThis.crypto?.subtle
  if (!subtle) return weakHash(`${salt}:${password}`)
  try {
    const data = new TextEncoder().encode(`${salt}:${password}`)
    const key = await subtle.importKey('raw', data, 'PBKDF2', false, ['deriveBits'])
    const bits = await subtle.deriveBits(
      { name: 'PBKDF2', salt: new TextEncoder().encode(salt), iterations: 120_000, hash: 'SHA-256' },
      key,
      256,
    )
    return Array.from(new Uint8Array(bits), (b) => b.toString(16).padStart(2, '0')).join('')
  } catch {
    // 某些浏览器会限制非安全上下文的 PBKDF2：降级到弱哈希，保证注册可用
    return weakHash(`${salt}:${password}`)
  }
}

export async function registerLocalAccount(input: { phone: string; password: string; displayName: string }): Promise<LocalAccount> {
  const accounts = readAccounts()
  if (accounts.some((item) => item.phone === input.phone)) {
    throw new LocalAccountError('PHONE_TAKEN', '这个手机号已经注册过本机账号，请直接登录')
  }
  const salt = randomSalt()
  const account: LocalAccount = {
    id: newId(),
    phone: input.phone,
    displayName: input.displayName,
    salt,
    hash: await hashPassword(input.password, salt),
    createdAt: new Date().toISOString(),
  }
  if (!writeAccounts([...accounts, account])) {
    throw new LocalAccountError('STORAGE_UNAVAILABLE', '浏览器存储不可用，无法创建本机账号')
  }
  startLocalSession(account)
  return account
}

export async function loginLocalAccount(phone: string, password: string): Promise<LocalAccount> {
  const account = readAccounts().find((item) => item.phone === phone)
  if (!account) throw new LocalAccountError('BAD_CREDENTIALS', '手机号或密码不正确')
  const hash = await hashPassword(password, account.salt)
  if (hash !== account.hash) throw new LocalAccountError('BAD_CREDENTIALS', '手机号或密码不正确')
  startLocalSession(account)
  return account
}

export function startLocalSession(account: LocalAccount) {
  try {
    localStorage.setItem(SESSION_KEY, account.id)
  } catch {
    // 存储不可用时仅当前会话有效
  }
  setStorageScope(`${LOCAL_SCOPE_PREFIX}${account.id}`)
}

export function readLocalSession(): LocalAccount | null {
  try {
    const id = localStorage.getItem(SESSION_KEY)
    if (!id) return null
    return readAccounts().find((item) => item.id === id) ?? null
  } catch {
    return null
  }
}

export function clearLocalSession() {
  try {
    localStorage.removeItem(SESSION_KEY)
  } catch {
    // 忽略存储异常
  }
  setStorageScope('guest')
}

export function localAccountCount(): number {
  return readAccounts().length
}
