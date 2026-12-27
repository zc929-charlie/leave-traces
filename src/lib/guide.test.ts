import { it, expect } from 'vitest'
import { describe as asText, findRecords, lookup, type Archive } from './guide'
const sample = {
  id: 'old',
  src: 'private.webp',
  device: 'private',
  tag: '项目实践',
  date: '2024-02-10',
  title: '小车',
  location: '实验楼',
  mood: '',
  note: '直行偏左',
}
const records = [
  ...Array.from({ length: 25 }, (_, i) => ({
    ...asText(sample),
    id: String(i),
    date: '2026-11-30',
    title: '自习',
    location: '图文信息中心',
    note: '',
  })),
  asText(sample),
]
const a: Archive = {
  today: '2026-12-27',
  records,
  plans: [{ id: 'g', title: '写报告', progress: 40, deadline: '期末', next: '编辑图片' }],
  facts: [],
}
it('排除图片和设备信息', () => {
  expect(JSON.stringify(asText(sample))).not.toContain('private')
})
it('可追溯到第26条记录并做起止日期筛选', () => {
  expect(lookup('上次在实验楼调小车卡在哪里？', a).ids).toEqual(['old'])
  expect(findRecords(records, '实验室', '2025-01-01')).toHaveLength(0)
  expect(findRecords(records, '图书馆', '2026-11-30', '2026-11-30')).toHaveLength(25)
})
it('不产生不存在的照片', () => expect(lookup('月球探测', a).ids).toBeUndefined())
it('目标与记忆只生成草稿', () => {
  expect(lookup('新建目标：测量轮速', a).action?.text).toBe('测量轮速')
  expect(lookup('记住我每周三打球', a).action?.kind).toBe('remember')
  expect(lookup('写报告的下一步改为查文献', a).action?.id).toBe('g')
  expect(a.plans[0].next).toBe('编辑图片')
  expect(a.facts).toEqual([])
})
it('班级投稿和补记绑定选择的记录', () => {
  expect(lookup('准备班级投稿', { ...a, focus: 'old' }).action).toEqual({
    kind: 'share',
    id: 'old',
    text: '小车',
  })
  expect(lookup('补记：完成测试', { ...a, focus: 'old' }).action).toEqual({
    kind: 'note',
    text: '完成测试',
    id: 'old',
  })
  expect(lookup('补记：完成测试', a).action).toBeUndefined()
})
