// @vitest-environment jsdom
// 【新增文件 · 2026-12-22】回归测试：非安全上下文（file:// 双击打开）下新增照片不能失败。
// Chrome 在 file:// 下不提供 crypto.randomUUID，之前会导致「保存失败，请稍后再试」。
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { useMemories } from './use-memories'

beforeAll(() => {
  ;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true
})

const container = document.createElement('div')
document.body.appendChild(container)
let root: ReturnType<typeof createRoot> | null = null

function Harness({ onReady }: { onReady: (store: ReturnType<typeof useMemories>) => void }) {
  const store = useMemories('guest')
  onReady(store)
  return null
}

beforeEach(() => {
  localStorage.clear()
})

afterEach(() => {
  act(() => root?.unmount())
  root = null
  vi.unstubAllGlobals()
})

function renderStore(): () => ReturnType<typeof useMemories> {
  let latest: ReturnType<typeof useMemories> | null = null
  act(() => {
    root = createRoot(container)
    root.render(<Harness onReady={(store) => { latest = store }} />)
  })
  return () => latest as ReturnType<typeof useMemories>
}

const fields = {
  src: 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7',
  date: '2026-12-22',
  title: '作业',
  note: '作业完成',
  location: '博学',
  mood: '充实',
  tag: '学习记录',
}

describe('新增照片（离线 / 非安全上下文）', () => {
  it('没有 crypto.randomUUID 时仍能保存并出现在相册', async () => {
    const real = globalThis.crypto
    vi.stubGlobal('crypto', { getRandomValues: real.getRandomValues.bind(real) })
    const get = renderStore()
    await act(async () => {
      const item = await get().createMemory({ fields })
      expect(item.title).toBe('作业')
      expect(item.id).toMatch(/^[0-9a-f-]{36}$/)
    })
    expect(get().memories.some((item) => item.title === '作业')).toBe(true)
    expect(localStorage.getItem('liuji:guest:memories')).toContain('作业')
  })
})
