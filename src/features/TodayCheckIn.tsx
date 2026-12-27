import { useState } from 'react'
import { newId } from '../lib/id'
import { BookOpen, Dumbbell, FlaskConical, Moon, Undo2 } from 'lucide-react'
import { ACTIVITY_KIND_LABEL, confirmedTraining, isSameLocalDay } from '@/lib/activities'
import type { ActivityEvent, ActivityKind, Goal } from '@/lib/types'
import './features.css'
import './review.css'

const ITEMS: { key: ActivityKind; label: string; icon: typeof BookOpen }[] = [
  { key: 'study', label: '学习打卡', icon: BookOpen },
  { key: 'experiment', label: '实验打卡', icon: FlaskConical },
  { key: 'training', label: '运动打卡', icon: Dumbbell },
  { key: 'sleep', label: '早睡打卡', icon: Moon },
]

function dateKey(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}

type Props = {
  activities: ActivityEvent[]
  weeklyGoal?: Goal
  onAdd: (input: Omit<ActivityEvent, 'id' | 'state'>) => boolean
  onRemove: (id: string) => boolean
  notify: (text: string) => void
}

/**
 * 今日打卡改成写入活动记录：每点一次就是一次独立活动，
 * 因此同一天两次训练可以分别记录，进度由目标页按活动计数重算。
 */
export default function TodayCheckIn({ activities, weeklyGoal, onAdd, onRemove, notify }: Props) {
  const now = new Date()
  const [place, setPlace] = useState('')
  const [status, setStatus] = useState('专注')
  const todayConfirmed = activities.filter((item) => item.state === 'confirmed' && isSameLocalDay(item.occurredAt, now))

  function countOf(kind: ActivityKind) {
    return todayConfirmed.filter((item) => item.kind === kind).length
  }

  function record(kind: ActivityKind, label: string) {
    const goalId = kind === 'training' && weeklyGoal ? weeklyGoal.id : null
    const ok = onAdd({
      activityId: `${kind}-${dateKey(now)}-${newId()}`,
      goalId,
      kind,
      label: `${label} · ${ACTIVITY_KIND_LABEL[kind]}`,
      occurredAt: new Date().toISOString(),
      source: 'checkin',
      location: place.trim() || undefined,
      status: status || undefined,
    })
    notify(ok ? `已记录一次${ACTIVITY_KIND_LABEL[kind]}${place.trim() ? `（${place.trim()}）` : ''}，可在回顾页核对` : '未能保存，请检查浏览器存储后重试')
  }


  function undo(kind: ActivityKind) {
    const latest = todayConfirmed.filter((item) => item.kind === kind && item.source === 'checkin').at(-1)
    if (!latest) return
    notify(onRemove(latest.id) ? '已撤销最近一次打卡' : '未能保存，请检查浏览器存储后重试')
  }

  // 连续记录天数：当天有任意一条已确认活动即算一天
  let streak = 0
  const cursor = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  if (!activities.some((item) => isSameLocalDay(item.occurredAt, cursor))) cursor.setDate(cursor.getDate() - 1)
  for (let guard = 0; guard < 3650; guard += 1) {
    const hit = activities.some((item) => item.state === 'confirmed' && isSameLocalDay(item.occurredAt, cursor))
    if (!hit) break
    streak += 1
    cursor.setDate(cursor.getDate() - 1)
  }

  const weeklyCount = weeklyGoal?.target ? confirmedTraining(activities, weeklyGoal.id, now).length : null
  const doneKinds = ITEMS.filter((item) => countOf(item.key) > 0).length

  return (
    <div className="x-checkin-card x-paper">
      <div className="x-card-heading">
        <div><span className="section-kicker">DAILY CHECK-IN</span><h3>今日打卡</h3></div>
        <span className="x-demo-tag">连续 {streak} 天 · 今日 {doneKinds}/4 类</span>
      </div>
      <p className="x-checkin-hint">每点一次写入一条活动记录，同一天两次训练请分别点两次；记录可在回顾页撤销。</p>
      <div className="x-checkin-context">
        <label>地点<input value={place} onChange={(event) => setPlace(event.target.value)} placeholder="例如：图书馆 3 楼" /></label>
        <label>当前状态<select value={status} onChange={(event) => setStatus(event.target.value)}><option>专注</option><option>轻松</option><option>兴奋</option><option>疲惫</option><option>平静</option></select></label>
      </div>
      <div className="x-checkin-grid">
        {ITEMS.map((item) => {
          const Icon = item.icon
          const count = countOf(item.key)
          return (
            <div key={item.key} className={`x-checkin-cell ${count ? 'on' : ''}`}>
              <button type="button" className={`x-checkin-btn ${count ? 'on' : ''}`} onClick={() => record(item.key, item.label)} aria-label={`${item.label}，今日已记录 ${count} 次，点击再记一次`}>
                <Icon size={20} />
                <span>{item.label}</span>
                <em>{count ? `今日 ${count} 次` : '点击记录'}</em>
              </button>
              {todayConfirmed.some(a=>a.kind===item.key&&a.source==='checkin') && (
                <button type="button" className="x-checkin-undo" onClick={() => undo(item.key)} aria-label={`撤销一次${item.label}`}>
                  <Undo2 size={12} />撤销
                </button>
              )}
            </div>
          )
        })}
      </div>
      {weeklyGoal?.target && (
        <p className="x-checkin-goal">
          本周{weeklyGoal.activityLabel || '运动'} {weeklyCount}/{weeklyGoal.target} 次（按已确认活动计次，不含照片数量）
        </p>
      )}
    </div>
  )
}
