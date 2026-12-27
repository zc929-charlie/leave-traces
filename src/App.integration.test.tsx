// @vitest-environment jsdom
// 【新增文件 · 2026-12-22 · 本轮开发】访客主路径集成测试：待确认计数 → 计次目标 → 回顾页统计。
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import App from './App'
import { AuthProvider } from './lib/auth-context'

beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function () { this.open = true }
  HTMLDialogElement.prototype.close = function () { this.open = false }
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
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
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
  it('同一份相册按地点或日期筛选，打开登录弹窗不丢失筛选', async () => {
    await renderApp()
    const size=document.querySelectorAll('.moment').length
    expect(size).toBeGreaterThan(1)
    act(()=>click('.trail-pin','实验楼'))
    expect(document.querySelectorAll('.moment')).toHaveLength(1)
    act(()=>click('.lj-login','登录'))
    expect(document.querySelector('dialog.lj-auth[open]')).not.toBeNull()
    act(()=>click('.auth-close',''))
    expect(document.querySelectorAll('.moment')).toHaveLength(1)
    act(()=>click('.trail-filter button','查看全部'))
    expect(document.querySelectorAll('.moment')).toHaveLength(size)
    act(()=>click('.day-label',''))
    expect(document.querySelectorAll('.trail-pin.has-pics')).toHaveLength(1)
  })

  it('关闭授权后切换页面依然暂停，重新授权才能接收', async ()=>{
    await renderApp()
    act(()=>click('.trace-inbox',''))
    act(()=>click('[aria-label="接收本人校园影像"]',''))
    act(()=>click('.trace-nav button','足迹'))
    expect(document.querySelector('.trace-inbox b')).toBeNull()
    act(()=>click('.trace-inbox',''))
    expect(text()).toContain('校园影像共享已暂停')
    act(()=>click('[aria-label="接收本人校园影像"]',''))
    expect(document.querySelectorAll('.x-candidate-actions')).toHaveLength(3)
  })

  it('访客上次删除全部打卡后，不会重新生成活动',async()=>{
    localStorage.setItem('liuji:guest:activities','[]')
    await renderApp()
    act(()=>click('.trace-nav button','计划'))
    expect(text()).toContain('0/2 次')
  })

  it('浏览器存储失败时，目标进度保持原值', async () => {
    await renderApp()
    act(() => click('.trace-nav button', '计划'))
    expect(text()).toContain('65%')
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('存储已满') })
    await act(async () => click('.goal-action', '手动推进'))
    expect(text()).toContain('目标未保存')
    expect(text()).toContain('65%')
  })

  it('待确认计数、计次目标与回顾页活动统计保持一致', async () => {
    await renderApp()

    expect(document.querySelector('dialog.lj-auth')).toBeNull()
    expect(document.querySelector('.trace-inbox')?.getAttribute('aria-label')).toContain('3 张待确认')

    // 收藏一张候选后，首页待确认数同步为 2
    act(() => click('.trace-inbox', ''))
    await act(async () => {
      await Promise.resolve()
    })
    act(() => click('button', '收进相册'))
    await act(async () => {
      await Promise.resolve()
    })
    act(() => click('.trace-nav button', '足迹'))
    expect(document.querySelector('.trace-inbox')?.getAttribute('aria-label')).toContain('2 张待确认')

    // 计次目标初始 1/2，确认后 2/2，取消不写入
    act(() => click('.trace-nav button', '计划'))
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

    act(() => click('.trace-nav button', '回顾'))
    expect(text()).toContain('本周已确认活动')
    expect(text()).toContain('本周运动次数')
    expect(text()).not.toContain('近 7 天缺少运动记录')
  })
})

describe('注册与本机账号', () => {
  it('本机注册后进入账号档案，退出后访客试用仍然可用', async () => {
    await renderApp()

    act(() => click('.lj-login', '登录'))
    expect(document.querySelector('.trail')).not.toBeNull()
    act(() => click('.auth-tabs button', '注册'))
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
      for(let i=0; i<100 && !document.querySelector('.trace-user'); i++) await new Promise(resolve=>setTimeout(resolve,20))
    })

    expect(text()).toContain('小迹')
    expect(document.querySelector('.moment')).toBeNull()
    act(()=>click('.menu-trigger',''))
    expect(text()).not.toContain('先以访客身份')

    // 退出本机账号后自动恢复访客视图
    act(() => click('.account-switch', '退出本机账号'))
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 50))
    })
    expect(document.querySelector('dialog.lj-auth')).toBeNull()
    expect(document.querySelector('.trace-inbox')?.getAttribute('aria-label')).toContain('3 张待确认')
  })
})
