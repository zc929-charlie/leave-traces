// @vitest-environment jsdom
// 【新增文件 · 2026-12-22 · 轻量演示后端】服务端账号的本地缓存与整包同步。
import { beforeEach, describe, expect, it, vi } from 'vitest'

const { put, get } = vi.hoisted(() => ({
  put: vi.fn().mockResolvedValue({}),
  get: vi.fn().mockResolvedValue({ data: { memories: '[{"title":"来自服务端"}]' } }),
}))
vi.mock('./api-client', () => ({ client: { put, get } }))

import { applyScopedValues, listScopedValues, setStorageScope, writeScoped } from './storage-scope'
import { pullState, pushState, startStateSync, stopStateSync } from './state-sync'

beforeEach(() => {
  localStorage.clear()
  put.mockClear()
  get.mockClear()
  stopStateSync()
})

describe('服务端账号数据同步', () => {
  it('只收集当前账号作用域的键', () => {
    setStorageScope('remote-u1')
    writeScoped('memories', '[1]')
    setStorageScope('guest')
    writeScoped('memories', '[2]')
    setStorageScope('remote-u1')
    const snapshot = listScopedValues()
    expect(snapshot).toEqual({ memories: '[1]' })
  })

  it('拉取快照会覆盖当前作用域，不影响访客数据', async () => {
    setStorageScope('guest')
    writeScoped('memories', '[guest]')
    setStorageScope('remote-u1')
    await pullState()
    expect(listScopedValues().memories).toContain('来自服务端')
    setStorageScope('guest')
    expect(listScopedValues().memories).toBe('[guest]')
  })

  it('写入后整包推送，未启动同步时不推送', async () => {
    setStorageScope('remote-u1')
    writeScoped('goals', '[]')
    await pushState()
    expect(put).not.toHaveBeenCalled()

    startStateSync()
    writeScoped('goals', '[{"id":"g1"}]')
    await pushState()
    expect(put).toHaveBeenCalledTimes(1)
    expect(put.mock.calls[0][1]).toEqual({ data: { goals: '[{"id":"g1"}]' } })
  })

  it('快照写入兼容缺失键', () => {
    setStorageScope('remote-u2')
    applyScopedValues({})
    expect(listScopedValues()).toEqual({})
  })
})
