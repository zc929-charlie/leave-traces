import { demoImage } from '@/lib/demo-tools'
import { useState } from 'react'
import { Check, Download, HeartHandshake, LockKeyhole, MapPin, ShieldCheck, UserRound, Users } from 'lucide-react'
import { DemoTag, downloadText } from './shared'
import type { Notify } from './shared'

type Person = { id: number; name: string; relation: string; src: string; authorized: boolean; count: number; place: string; nodes: { date: string; text: string }[] }

const initialPeople: Person[] = [
  { id: 1, name: '陈同学', relation: '项目队友', src: demoImage('/images/friends.jpg'), authorized: true, count: 4, place: '创新实验室', nodes: [{ date: '2026.09', text: '第一次在同一个小组讨论' }, { date: '2026.11', text: '一起完成课程展示' }, { date: '2026.12', text: '把留迹做成第一版 Demo' }] },
  { id: 2, name: '周同学', relation: '学习搭子', src: demoImage('/images/study.jpg'), authorized: true, count: 3, place: '图书馆', nodes: [{ date: '2026.10', text: '第一次约好去图书馆' }, { date: '2026.11', text: '一起整理复习框架' }, { date: '2026.12', text: '完成本阶段学习计划' }] },
  { id: 3, name: '许同学', relation: '班级同学', src: demoImage('/images/library.jpg'), authorized: false, count: 2, place: '中心广场', nodes: [{ date: '2026.11', text: '第一次共同参加活动' }, { date: '2026.12', text: '留下班级共创影像' }] },
]

export default function PeopleStories({ notify }: { notify: Notify }) {
  const [people, setPeople] = useState(initialPeople)
  const [selectedId, setSelectedId] = useState(1)
  const [pendingId, setPendingId] = useState<number | null>(null)
  const selected = people.find((person) => person.id === selectedId) || people[0]

  function request(id: number) {
    setPendingId(id)
    window.setTimeout(() => {
      setPeople((items) => items.map((person) => person.id === id ? { ...person, authorized: true } : person))
      setPendingId(null)
      notify('演示授权已通过，共同经历已解锁')
    }, 700)
  }

  function exportStory(person: Person) {
    downloadText(`留迹-与${person.name}的共同经历.txt`, `留迹 · 与${person.name}的共同经历\n关系：${person.relation}\n共同地点：${person.place}\n\n${person.nodes.map((node) => `${node.date}｜${node.text}`).join('\n')}`, 'text/plain;charset=utf-8')
    notify('共同经历时间轴已导出')
  }

  return (
    <section className="x-paper x-people-stories">
      <div className="x-card-heading"><div><HeartHandshake size={20} /><h3>共同经历人物卡</h3></div><DemoTag>授权后展示共同回忆</DemoTag></div>
      <div className="x-people-layout">
        <div className="x-people-list">{people.map((person) => <button key={person.id} className={selected.id === person.id ? 'active' : ''} onClick={() => setSelectedId(person.id)}><img src={person.src} alt="" className={!person.authorized ? 'locked' : ''} /><span><strong>{person.name}</strong><small>{person.relation} · {person.count} 次共同留迹</small></span>{person.authorized ? <Check size={15} /> : <LockKeyhole size={15} />}</button>)}</div>
        <article className="x-person-story">
          <div className={`x-person-story-cover ${selected.authorized ? '' : 'locked'}`}><img src={selected.src} alt={`与${selected.name}的共同经历`} /><span><Users size={14} />我与{selected.name} · {selected.relation}</span></div>
          {selected.authorized ? <div className="x-person-story-content"><p><MapPin size={14} />我们的共同地点：{selected.place}</p><div>{selected.nodes.map((node) => <article key={node.date}><small>{node.date}</small><strong>{node.text}</strong></article>)}</div><button className="secondary-button" onClick={() => exportStory(selected)}><Download size={15} />导出我们的共同时间轴</button></div> : <div className="x-person-locked"><LockKeyhole size={23} /><strong>共同回忆仍保持模糊</strong><p>对方授权前，只显示共同次数，不展示清晰合影与时间轴。</p><button className="primary-button" disabled={pendingId === selected.id} onClick={() => request(selected.id)}><ShieldCheck size={15} />{pendingId === selected.id ? '等待对方确认…' : '请求共同回忆授权'}</button></div>}
        </article>
      </div>
      <p className="x-setting-caption"><UserRound size={12} />人物关系只整理双方授权共享的内容，不从单人影像推断私人关系。</p>
    </section>
  )
}
