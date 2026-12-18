import { useEffect, useState } from 'react'
import { BookOpen, Dumbbell, FlaskConical, Moon } from 'lucide-react'
import './features.css'
import './review.css'

type CheckKey = 'study' | 'exp' | 'sport' | 'sleep'
type DayState = Record<CheckKey, boolean>
type CheckStore = Record<string, DayState>

const STORAGE_KEY = 'liuji.checkin.v1'

const ITEMS: { key: CheckKey; label: string; icon: typeof BookOpen }[] = [
  { key: 'study', label: '学习打卡', icon: BookOpen },
  { key: 'exp', label: '实验打卡', icon: FlaskConical },
  { key: 'sport', label: '运动打卡', icon: Dumbbell },
  { key: 'sleep', label: '早睡打卡', icon: Moon },
]

function emptyDay(): DayState {
  return { study: false, exp: false, sport: false, sleep: false }
}

function dateKey(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}

export default function TodayCheckIn() {
  const [store, setStore] = useState<CheckStore>({})

  useEffect(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY)
      setStore(raw ? (JSON.parse(raw) as CheckStore) : {})
    } catch {
      setStore({})
    }
  }, [])

  const key = dateKey(new Date())
  const today = store[key] || emptyDay()

  function toggle(target: CheckKey) {
    const next: CheckStore = { ...store, [key]: { ...today, [target]: !today[target] } }
    setStore(next)
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next))
    } catch {
      // 本地存储不可用时仅保留当前会话状态
    }
  }

  // 连续打卡天数：从今天往前，四项全部完成才算一天
  let streak = 0
  const cursor = new Date()
  for (let guard = 0; guard < 3650; guard += 1) {
    const day = store[dateKey(cursor)]
    if (day && day.study && day.exp && day.sport && day.sleep) {
      streak += 1
      cursor.setDate(cursor.getDate() - 1)
    } else {
      break
    }
  }

  const doneCount = ITEMS.filter((item) => today[item.key]).length

  return (
    <div className="x-checkin-card x-paper">
      <div className="x-card-heading">
        <div><span className="section-kicker">DAILY CHECK-IN</span><h3>今日打卡</h3></div>
        <span className="x-demo-tag">连续 {streak} 天 · 今日 {doneCount}/4</span>
      </div>
      <div className="x-checkin-grid">
        {ITEMS.map((item) => {
          const Icon = item.icon
          const active = today[item.key]
          return (
            <button key={item.key} type="button" className={`x-checkin-btn ${active ? 'on' : ''}`} onClick={() => toggle(item.key)} aria-pressed={active}>
              <Icon size={20} />
              <span>{item.label}</span>
              <em>{active ? '已完成' : '点击打卡'}</em>
            </button>
          )
        })}
      </div>
    </div>
  )
}
