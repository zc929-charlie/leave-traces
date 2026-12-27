// 【新增文件 · 2026-12-22 · 本轮开发】活动计次的单元测试：周区间、跨年、去重、超额与手动目标。
import { describe, expect, it } from 'vitest'
import { photoInThisWeek, confirmedTraining, goalView, startOfWeek, weeklyProgress } from './activities'
import type { ActivityEvent, Goal } from './types'

function activity(patch: Partial<ActivityEvent> = {}): ActivityEvent {
  return {
    id: 'e1',
    activityId: 'a1',
    goalId: 'g1',
    kind: 'training',
    label: '体育馆 · 羽毛球',
    occurredAt: new Date(2026, 11, 16, 18, 0).toISOString(),
    state: 'confirmed',
    source: 'checkin',
    ...patch,
  }
}

describe('本周区间', () => {
  it('历史照片按拍摄日期计入对应周，而非确认当天',()=>{
    const today=new Date(2026,11,28,10)
    expect(photoInThisWeek('2026-12-27',today)).toBe(false)
    expect(photoInThisWeek('2026-12-28',today)).toBe(true)
  })
  it('按本地周一 00:00 起算，周日 23:59 仍属本周', () => {
    const wednesday = new Date(2026, 11, 16, 12, 0)
    expect(startOfWeek(wednesday).getDay()).toBe(1)
    const sunday = new Date(2026, 11, 20, 23, 59)
    expect(confirmedTraining([activity({ occurredAt: sunday.toISOString() })], 'g1', wednesday)).toHaveLength(1)
  })

  it('下周一 00:00 起不再计入上一周', () => {
    const wednesday = new Date(2026, 11, 16, 12, 0)
    const nextMonday = new Date(2026, 11, 21, 0, 0)
    expect(confirmedTraining([activity({ occurredAt: nextMonday.toISOString() })], 'g1', wednesday)).toHaveLength(0)
  })

  it('跨年时仍以周一为界', () => {
    const friday = new Date(2027, 0, 1, 12, 0)
    expect(startOfWeek(friday).getMonth()).toBe(11)
    expect(startOfWeek(friday).getDate()).toBe(28)
    expect(confirmedTraining([activity({ occurredAt: new Date(2026, 11, 28, 9, 0).toISOString() })], 'g1', friday)).toHaveLength(1)
  })
})

describe('计次去重与进度', () => {
  it('同一次活动关联三张照片也只计一次', () => {
    const items = [
      activity({ id: 'e1', activityId: 'training-1' }),
      activity({ id: 'e2', activityId: 'training-1' }),
      activity({ id: 'e3', activityId: 'training-1' }),
    ]
    expect(confirmedTraining(items, 'g1', new Date(2026, 11, 16, 20, 0))).toHaveLength(1)
  })

  it('同一天两练按活动分别计次', () => {
    const items = [
      activity({ id: 'e1', activityId: 'training-1' }),
      activity({ id: 'e2', activityId: 'training-2', occurredAt: new Date(2026, 11, 16, 21, 0).toISOString() }),
    ]
    expect(confirmedTraining(items, 'g1', new Date(2026, 11, 16, 22, 0))).toHaveLength(2)
  })

  it('进度封顶 100%，超额仍返回实际次数', () => {
    expect(weeklyProgress(0, 2)).toBe(0)
    expect(weeklyProgress(1, 2)).toBe(50)
    expect(weeklyProgress(2, 2)).toBe(100)
    expect(weeklyProgress(3, 2)).toBe(100)
    const goal: Goal = { id: 'g1', title: '每周两次运动', category: '运动健康', deadline: '本周日', progress: 0, next: '', color: '', kind: 'weekly_count', target: 2 }
    const view = goalView(goal, [
      activity({ id: 'e1', activityId: 'a1' }),
      activity({ id: 'e2', activityId: 'a2' }),
      activity({ id: 'e3', activityId: 'a3' }),
    ], new Date(2026, 11, 16, 22, 0))
    expect(view.count).toBe(3)
    expect(view.progress).toBe(100)
  })

  it('手动目标的百分比不被折算成次数', () => {
    const goal: Goal = { id: 'g2', title: '整理知识框架', category: '学习成长', deadline: '', progress: 65, next: '', color: '', kind: 'manual' }
    const view = goalView(goal, [activity({ goalId: 'g2' })], new Date(2026, 11, 16, 22, 0))
    expect(view.counted).toBe(false)
    expect(view.count).toBeNull()
    expect(view.progress).toBe(65)
  })
})
