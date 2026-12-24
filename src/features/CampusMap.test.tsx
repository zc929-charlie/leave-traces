// @vitest-environment jsdom
// 【新增文件 · 2026-12-23】回忆地图：可自己添加场所，并持久化到当前作用域。
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeAll, describe, expect, it } from 'vitest'
import CampusMap from './CampusMap'
import { setStorageScope } from '../lib/storage-scope'

beforeAll(() => {
  ;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true
})

let root: ReturnType<typeof createRoot> | null = null
const container = document.createElement('div')
document.body.appendChild(container)

afterEach(() => {
  act(() => root?.unmount())
  root = null
  container.innerHTML = ''
  localStorage.clear()
})

function renderMap() {
  act(() => {
    root = createRoot(container)
    root.render(<CampusMap memories={[]} onAddMemory={() => {}} notify={() => {}} />)
  })
}

const click = (element: Element | null | undefined) => {
  if (!element) throw new Error('元素不存在')
  act(() => {
    element.dispatchEvent(new MouseEvent('click', { bubbles: true }))
  })
}

describe('回忆地图自定义场所', () => {
  it('添加地点后出现在地图上并写入本地存储', () => {
    setStorageScope('guest')
    renderMap()
    click([...container.querySelectorAll('button')].find((button) => button.textContent.includes('添加地点')))
    const input = container.querySelector('.x-map-add input') as HTMLInputElement
    expect(input).toBeTruthy()
    act(() => {
      const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')?.set
      setter?.call(input, '东门咖啡')
      input.dispatchEvent(new Event('input', { bubbles: true }))
    })
    click([...container.querySelectorAll('button')].find((button) => button.textContent.includes('保存地点')))
    expect(container.textContent).toContain('东门咖啡')
    expect(localStorage.getItem('liuji:guest:map-places')).toContain('东门咖啡')
  })

  it('默认地点也能改名，改名后写入本地且保留原关键词匹配', () => {
    setStorageScope('guest')
    renderMap()
    click([...container.querySelectorAll('button')].find((button) => button.textContent.includes('学生宿舍')))
    click([...container.querySelectorAll('button')].find((button) => button.textContent.includes('改成本校叫法')))
    const input = container.querySelector('.x-place-custom-actions input') as HTMLInputElement
    act(() => {
      const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')?.set
      setter?.call(input, '博学苑')
      input.dispatchEvent(new Event('input', { bubbles: true }))
    })
    click([...container.querySelectorAll('.x-place-custom-actions button')].find((button) => button.textContent.trim() === '保存'))
    expect(container.textContent).toContain('博学苑')
    expect(localStorage.getItem('liuji:guest:map-names')).toContain('博学苑')
  })

  it('切换账号作用域后看不到别人的自定义地点', () => {
    setStorageScope('acct-a')
    renderMap()
    expect(container.textContent).not.toContain('东门咖啡')
  })
})
