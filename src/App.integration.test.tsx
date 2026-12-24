// @vitest-environment jsdom
// 【新增文件 · 2026-12-22 · 本轮开发】访客主路径集成测试：待确认计数 → 计次目标 → 回顾页统计。
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import App from './App'
import { AuthProvider } from './lib/auth-context'

beforeAll(() => {
  ;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  // recharts 的 ResponsiveContainer 依赖 ResizeObserver，jsdom 没有实现
  class ResizeObserverStub {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  globalThis.ResizeObserver = ResizeObserverStub as unknown as typeof ResizeObserver
  globalThis.matchMedia = ((query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia
})

let container: HTMLDivElement
let root: ReturnType<typeof createRoot>

async function renderApp() {
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  await act(async () => {
    root.render(
      <BrowserRouter>
        <AuthProvider>
          <App />
        </AuthProvider>
      </BrowserRouter>,
    )
  })
  await act(async () => {
    await Promise.resolve()
  })
}

function text() {
  return document.body.textContent || ''
}

function click(selector: string, label: string) {
  const element = [...document.querySelectorAll<HTMLElement>(selector)].find(
    (item) => item.textContent?.includes(label) && !(item as HTMLButtonElement).disabled,
  )
  if (!element) throw new Error(`找不到 ${selector} / ${label}`)
  element.click()
}

beforeEach(() => {
  localStorage.clear()
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('offline'))
})

afterEach(() => {
  act(() => root?.unmount())
  container?.remove()
  vi.restoreAllMocks()
})

function fill(placeholder: string, value: string) {
  const input = document.querySelector<HTMLInputElement>(`input[placeholder="${placeholder}"]`)
  if (!input) throw new Error(`找不到输入框 ${placeholder}`)
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
  setter.call(input, value)
  input.dispatchEvent(new Event('input', { bubbles: true }))
}

describe('访客主路径', () => {
  it('待确认计数、计次目标与回顾页活动统计保持一致', async () => {
    await renderApp()

    act(() => click('button', '先以访客身份'))
    expect(text()).toContain('有 3 张照片等你确认')

    // 收藏一张候选后，首页待确认数同步为 2
    act(() => click('.side-nav button', '收件箱'))
    await act(async () => {
      await Promise.resolve()
    })
    act(() => click('button', '收进相册'))
    await act(async () => {
      await Promise.resolve()
    })
    act(() => click('.side-nav button', '今日留迹'))
    expect(text()).toContain('有 2 张照片等你确认')

    // 计次目标初始 1/2，确认后 2/2，取消不写入
    act(() => click('.side-nav button', '目标计划'))
    expect(text()).toContain('1/2 次')
    act(() => click('.goal-action', '记录一次'))
    expect(text()).toContain('1/2 → 2/2')
    expect(text()).toContain('50% → 100%')
    act(() => click('.modal-card button', '取消'))
    expect(text()).toContain('1/2 次')

    act(() => click('.goal-action', '记录一次'))
    act(() => click('.modal-card button', '确认记录'))
    expect(text()).toContain('2/2 次')
    expect(text()).toContain('100%')

    act(() => click('.side-nav button', '回顾过去'))
    expect(text()).toContain('本周已确认活动')
    expect(text()).toContain('本周运动次数')
    expect(text()).not.toContain('近 7 天缺少运动记录')
  })
})

describe('注册与本机账号', () => {
  it('本机注册后进入账号档案，退出后访客试用仍然可用', async () => {
    await renderApp()

    act(() => click('.auth-tabs button', '注册新账号'))
    act(() => {
      fill('请输入 11 位手机号', '13800000001')
      fill('至少 8 位，含字母和数字', 'abc12345')
      fill('再次输入密码', 'abc12345')
      fill('在留迹中如何称呼你', '小迹')
    })
    act(() => {
      const checkbox = document.querySelector<HTMLInputElement>('.auth-local-toggle input')
      checkbox?.click()
    })
    act(() => click('button', '本机注册并进入'))
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 250))
    })

    expect(text()).toContain('小迹')
    expect(text()).toContain('本机账号数据')
    expect(text()).not.toContain('先以访客身份')

    // 退出本机账号回到入口，访客试用不受影响
    act(() => click('.account-switch', '退出本机账号'))
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 50))
    })
    act(() => click('button', '先以访客身份'))
    expect(text()).toContain('有 3 张照片等你确认')
  })
})
