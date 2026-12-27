import { useState, useRef, useEffect } from 'react'
import { CalendarDays, ChevronLeft, ChevronRight, MapPin, X, Plus, SlidersHorizontal } from 'lucide-react'
import { localDay } from '../lib/demo-tools'
import type { Memory } from '../lib/types'
import { campusPlaces } from './campus'
import campus from './jimei-map.svg'

function monthOf(d: string) {
  return d.slice(0, 7)
}
function monthLabel(month: string) {
  return month.slice(0, 4) + ' 年 ' + Number(month.slice(5)) + ' 月'
}
function DatePicker({
  dates,
  value,
  change,
}: {
  dates: Set<string>
  value: string
  change: (date: string) => void
}) {
  const [open, toggle] = useState(false)
  const [month, setMonth] = useState(() => monthOf(value || [...dates][0] || localDay()))
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    function outside(e: PointerEvent) {
      if (!box.current?.contains(e.target as Node)) toggle(false)
    }
    function key(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        toggle(false)
        box.current?.querySelector('button')?.focus()
      }
    }
    document.addEventListener('pointerdown', outside)
    document.addEventListener('keydown', key)
    return () => {
      document.removeEventListener('pointerdown', outside)
      document.removeEventListener('keydown', key)
    }
  }, [open])
  const first = new Date(month + '-01T12:00:00')
  const pad = (first.getDay() + 6) % 7
  const days = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate()
  function move(n: number) {
    const d = new Date(first.getFullYear(), first.getMonth() + n, 1, 12)
    setMonth(monthOf(localDay(0, d)))
  }
  function select(day: string) {
    change(day)
    toggle(false)
  }
  return (
    <div className="trail-picker" ref={box}>
      <button
        aria-label="按日期查看"
        aria-expanded={open}
        className="date-trigger"
        onClick={() => {
          setMonth(monthOf(value || [...dates][0] || localDay()))
          toggle(!open)
        }}
      >
        <CalendarDays />
        {!value ? '全部日期' : value.length === 7 ? monthLabel(value) : value.replaceAll('-', '.')}
      </button>
      {open && (
        <div className="trail-month" role="group" aria-label="选择日期">
          <header>
            <button aria-label="上个月" onClick={() => move(-1)}>
              <ChevronLeft />
            </button>
            <button title="查看整月" onClick={() => select(month)}>
              {monthLabel(month)}
            </button>
            <button aria-label="下个月" onClick={() => move(1)}>
              <ChevronRight />
            </button>
          </header>
          <div className="month-grid">
            {[...'一二三四五六日'].map((d) => (
              <span key={d}>{d}</span>
            ))}
            {Array.from({ length: days }, (_, i) => {
              const d = localDay(i, first)
              return (
                <button
                  key={d}
                  style={i === 0 ? { gridColumnStart: pad + 1 } : undefined}
                  aria-label={d}
                  data-has={dates.has(d)}
                  aria-pressed={value === d}
                  onClick={() => select(d)}
                >
                  {i + 1}
                </button>
              )
            })}
          </div>
          <footer>
            <button onClick={() => select('')}>全部日期</button>
            <button onClick={() => select(month)}>查看整月</button>
          </footer>
        </div>
      )}
    </div>
  )
}
type Props = {
  jump?: Memory
  memories: Memory[]
  guest: boolean
  show: (m: Memory) => void
  record: (place?: string, date?: string) => void
  manage: () => void
}
export default function Trail({ jump, memories, show, guest, record, manage }: Props) {
  const [date, setDate] = useState(jump?.date || '')
  const [place, setPlace] = useState(jump ? campusPlaces().locate(jump.location)?.id || '' : '')
  const [hover, highlight] = useState('')
  const { places, background, locate } = campusPlaces()
  const chosen = places.find((p) => p.id === place)
  const matches = memories.filter((m) => m.date.startsWith(date))
  const list = matches.filter((m) => !chosen || locate(m.location)?.id === place)
  const dates = new Set(
    memories.filter((m) => !chosen || locate(m.location)?.id === place).map((m) => m.date),
  )
  const entries = new Map<string, Memory[]>()
  for (const m of matches) {
    const p = locate(m.location)
    if (!p) continue
    const arr = entries.get(p.id) || []
    arr.push(m)
    entries.set(p.id, arr)
  }
  const byDay = new Map<string, Memory[]>()
  for (const m of list) {
    const arr = byDay.get(m.date) || []
    arr.push(m)
    byDay.set(m.date, arr)
  }
  function selectPlace(id: string) {
    setPlace(place === id ? '' : id)
    highlight('')
  }
  function reset() {
    setDate('')
    setPlace('')
    highlight('')
  }
  return (
    <div className="trail">
      <section className="trail-time" aria-label="按时间查看">
        <div className="trail-head">
          <h1>时间轴</h1>
          <DatePicker value={date} dates={dates} change={setDate} />
        </div>
        {(chosen || date) && (
          <div className="trail-filter">
            {chosen && (
              <button onClick={() => setPlace('')}>
                <MapPin />
                {chosen.name}
                <X />
              </button>
            )}
            <button onClick={reset}>查看全部</button>
          </div>
        )}
        <div className="trail-list" key={date + place}>
          {[...byDay].map(([day, items]) => (
            <div className="trail-day" key={day}>
              <button
                className="day-label"
                aria-label={'筛选 ' + day}
                title={day}
                aria-pressed={date === day}
                onClick={() => setDate(date === day ? '' : day)}
              >
                <strong>{day.slice(8)}</strong>
                <span>
                  {day.slice(0, 4) === localDay().slice(0, 4) ? '' : day.slice(0, 4) + '年'}
                  {Number(day.slice(5, 7))}月
                </span>
              </button>
              <div className="trail-moments">
                {items.map((m) => {
                  const site = locate(m.location)
                  return (
                    <button
                      key={m.id}
                      className="moment"
                      onMouseEnter={() => highlight(site?.id || '')}
                      onMouseLeave={() => highlight('')}
                      onFocus={() => highlight(site?.id || '')}
                      onBlur={() => highlight('')}
                      onClick={() => show(m)}
                    >
                      <img loading="lazy" src={m.src} alt="" />
                      <span>
                        <strong>{m.title}</strong>
                        {m.location && (
                          <small>
                            <MapPin />
                            {m.location}
                          </small>
                        )}
                      </span>
                    </button>
                  )
                })}
              </div>
            </div>
          ))}
          {!list.length && (
            <div className="no-traces">
              <p>{date ? '这段时间没有记录' : chosen ? '这里还没有照片' : '相册里还没有照片'}</p>
              <button
                onClick={() =>
                  record(chosen?.name, date.length === 10 && date <= localDay() ? date : undefined)
                }
              >
                <Plus />
                添加照片
              </button>
            </div>
          )}
        </div>
      </section>
      <section className="trail-space" aria-label="按地点查看">
        <div className="trail-head">
          <h2>
            {background ? '我的地图' : '厦门理工学院'}
            {!background && <small>集美校区</small>}
          </h2>
          <button className="map-settings" title="地图设置" aria-label="地图设置" onClick={manage}>
            <SlidersHorizontal />
          </button>
        </div>
        <div className="campus-sheet">
          <img
            className="campus-base"
            src={background || campus}
            alt={background ? '自定义底图' : '厦门理工学院集美校区示意图'}
          />
          {places.map((p) => {
            const shots = entries.get(p.id) || []
            if (background && !p.custom && !shots.length) return null
            const active = hover ? hover === p.id : place === p.id
            return (
              <button
                key={p.id}
                style={{ left: p.x + '%', top: p.y + '%' }}
                title={p.name + ' · ' + shots.length + ' 张'}
                aria-label={p.name + ' ' + shots.length + ' 张'}
                aria-pressed={place === p.id}
                className={
                  'trail-pin' +
                  (active ? ' highlight' : '') +
                  (shots.length ? ' has-pics' : '') +
                  (p.id === 'lake' ? ' swan' : '')
                }
                onClick={() => selectPlace(p.id)}
              >
                {!!shots.length && (
                  <span className="tiny-print">
                    <img src={shots[0].src} alt="" />
                    {shots.length > 1 && <i>{shots.length}</i>}
                  </span>
                )}
                <b>{p.name}</b>
              </button>
            )
          })}
        </div>
        <div className="map-note">
          {guest && <span>示例档案 · 合成照片</span>}
          <span>{background ? '自定义底图' : '校园示意图'}</span>
        </div>
      </section>
    </div>
  )
}
