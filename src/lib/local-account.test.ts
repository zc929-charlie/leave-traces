// @vitest-environment jsdom
// 【新增文件 · 2026-12-22 · 注册功能】本机账号：注册、登录、查重与数据隔离。
import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  LocalAccountError,
  loginLocalAccount,
  registerLocalAccount,
  readLocalSession,
  clearLocalSession,
} from './local-account'
import { readScoped, setStorageScope, writeScoped } from './storage-scope'

const base = { phone: '13800000001', password: 'abc12345', displayName: '小迹' }

beforeEach(() => {
  localStorage.clear()
  setStorageScope('guest')
})

describe('本机账号注册与登录', () => {
  it('注册后进入本机作用域，密码不落明文', async () => {
    const account = await registerLocalAccount(base)
    expect(account.phone).toBe(base.phone)
    expect(account.hash).not.toContain(base.password)
    expect(readLocalSession()?.id).toBe(account.id)
    const stored = localStorage.getItem('liuji.local-accounts.v1')!
    expect(stored).not.toContain(base.password)
  })

  it('同一手机号不能重复注册', async () => {
    await registerLocalAccount(base)
    await expect(registerLocalAccount({ ...base, displayName: '另一个' })).rejects.toBeInstanceOf(LocalAccountError)
  })

  it('密码错误与未注册都返回同一条失败信息', async () => {
    await registerLocalAccount(base)
    await expect(loginLocalAccount(base.phone, 'wrong123')).rejects.toThrow('手机号或密码不正确')
    await expect(loginLocalAccount('13900000009', base.password)).rejects.toThrow('手机号或密码不正确')
  })

  it('非安全上下文（无 randomUUID、无 crypto.subtle）也能注册并登录', async () => {
    // file:// 或局域网 http 打开时，浏览器可能不提供 randomUUID 与 subtle
    const real = globalThis.crypto
    vi.stubGlobal('crypto', { getRandomValues: real.getRandomValues.bind(real) })
    try {
      const account = await registerLocalAccount({ ...base, phone: '13700000002' })
      expect(account.id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/)
      expect(account.hash.startsWith('weak-')).toBe(true)
      const again = await loginLocalAccount('13700000002', base.password)
      expect(again.id).toBe(account.id)
    } finally {
      vi.unstubAllGlobals()
    }
  })
})

describe('账号间数据隔离', () => {
  it('两个本机账号的本地记录互不可见，访客数据也不受影响', async () => {
    const a = await registerLocalAccount(base)
    writeScoped('memories', JSON.stringify([{ id: 'a-1' }]))
    expect(readScoped('memories')).toContain('a-1')

    clearLocalSession()
    const b = await registerLocalAccount({ ...base, phone: '13800000002', displayName: '另一位' })
    expect(readScoped('memories')).toBeNull()

    setStorageScope(`acct-${a.id}`)
    expect(readScoped('memories')).toContain('a-1')

    // 访客作用域读不到账号数据
    setStorageScope('guest')
    expect(readScoped('memories')).toBeNull()
    expect(b.id).not.toBe(a.id)
  })
})
