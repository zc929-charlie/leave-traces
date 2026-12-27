import { useEffect, useRef, useState } from 'react'
import { ChevronDown, Inbox, Plus, Sun, Moon, Menu } from 'lucide-react'
import type { Page } from '../App'

export const labels: Record<Page, string> = {
  today: '足迹',
  album: '相册',
  goals: '计划',
  review: '回顾',
  inbox: '收件箱',
  cocreate: '班级共创',
  profile: '我的设置',
  explore: '探索',
  map: '地图设置',
}
type Props = {
  page: Page
  go: (p: Page) => void
  count: number
  guest: boolean
  local: boolean
  name?: string
  account: () => void
  record: () => void
  dark: boolean
  toggle: () => void
}
export function Header({ page, go, count, guest, local, name, account, record, dark, toggle }: Props) {
  const [open, menu] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const outside = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) menu(false)
    }
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        menu(false)
        ref.current?.querySelector('button')?.focus()
      }
    }
    if (open) {
      document.addEventListener('pointerdown', outside)
      document.addEventListener('keydown', key)
    }
    return () => {
      document.removeEventListener('pointerdown', outside)
      document.removeEventListener('keydown', key)
    }
  }, [open])
  function link(to: Page, extra = false) {
    return (
      <button
        className={extra ? 'sub-nav-item' : 'nav-item'}
        key={to}
        aria-current={page === to ? 'page' : undefined}
        onClick={() => {
          menu(false)
          go(to)
        }}
      >
        {labels[to]}
      </button>
    )
  }
  return (
    <header className="trace-header">
      <div className="trace-bar">
        <button className="trace-logo" aria-label="留迹首页" onClick={() => go('today')}>
          留迹
          <span>
            厦<br />理
          </span>
        </button>
        <nav className="trace-nav" aria-label="主导航">
          {link('today')}
          {link('album')}
          {link('goals')}
          {link('review')}
          <div className="trace-more" ref={ref}>
            <button
              className="menu-trigger"
              aria-label="更多功能"
              aria-expanded={open}
              onClick={() => menu(!open)}
            >
              <span>
                更多
                <ChevronDown />
              </span>
              <Menu />
            </button>
            {open && (
              <div className="trace-popup">
                <div className="compact-links">
                  {link('today', true)}
                  {link('album', true)}
                  {link('goals', true)}
                  {link('review', true)}
                </div>
                {link('cocreate', true)}
                {link('explore', true)}
                {link('profile', true)}
                <button
                  onClick={() => {
                    toggle()
                    menu(false)
                  }}
                >
                  {dark ? <Sun /> : <Moon />}
                  {dark ? '浅色模式' : '深色模式'}
                </button>
                {!guest && (
                  <button
                    className="account-switch"
                    onClick={() => {
                      menu(false)
                      account()
                    }}
                  >
                    {local ? '退出本机账号' : '退出登录'}
                  </button>
                )}
              </div>
            )}
          </div>
        </nav>
        <div className="trace-actions">
          <button
            className="trace-inbox"
            aria-label={count ? '收件箱，' + count + ' 张待确认' : '收件箱'}
            title="收件箱"
            onClick={() => go('inbox')}
          >
            <Inbox />
            {count > 0 && <b>{count}</b>}
          </button>
          <button className="trace-record" aria-label="添加记录" onClick={record}>
            <Plus />
            <span>记录</span>
          </button>
          {guest ? (
            <button className="lj-login" onClick={account}>
              登录 / 注册
            </button>
          ) : (
            <button className="trace-user" onClick={() => go('profile')}>
              {name || '我的'}
            </button>
          )}
        </div>
      </div>
    </header>
  )
}
