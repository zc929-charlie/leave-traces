/**
 * 【新增文件 · 2026-12-22 · 轻量演示后端】服务端账号的数据同步。
 *
 * 前端各功能仍用现有的本地存储读写，这里只在「服务端账号」登录后：
 * - 登录时先从 /state 拉一份快照覆盖本地缓存，换浏览器也能看到自己的相册与目标；
 * - 本地写入后做 800ms 防抖，把当前作用域整包 PUT 回 /state。
 * 图片以压缩后的 data URL 存在同一份快照里，因此不依赖对象存储也能跨设备恢复。
 */
import { client } from './api-client'
import { applyScopedValues, listScopedValues, setRemoteWriteListener } from './storage-scope'

let active = false
let timer: ReturnType<typeof setTimeout> | null = null

export function startStateSync() {
  active = true
  setRemoteWriteListener(() => scheduleStateSync())
}

export function stopStateSync() {
  active = false
  setRemoteWriteListener(null)
  if (timer) {
    clearTimeout(timer)
    timer = null
  }
}

export function scheduleStateSync() {
  if (!active) return
  if (timer) clearTimeout(timer)
  timer = setTimeout(() => {
    timer = null
    void pushState()
  }, 800)
}

export async function pushState(): Promise<boolean> {
  if (!active) return false
  try {
    await client.put('/state', { data: listScopedValues() })
    return true
  } catch {
    return false
  }
}

export async function pullState(): Promise<boolean> {
  try {
    const res = await client.get<{ data: Record<string, string> }>('/state')
    if (res?.data && typeof res.data === 'object') applyScopedValues(res.data)
    return true
  } catch {
    return false
  }
}
