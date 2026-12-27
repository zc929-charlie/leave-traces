import { useEffect, useRef, useState } from 'react'
import { BookOpen, ChevronLeft, Trash2, X, Send, MapPin, Square } from 'lucide-react'
import type { Memory } from '../lib/types'
import { describe, labels, lookup } from '../lib/guide'
import type { Answer, Line, Plan, Proposal } from '../lib/guide'
import { readScoped, writeScoped } from '../lib/storage-scope'
import { localDay } from '../lib/demo-tools'
import { askGuide } from '../lib/guide-request'
import type { AiStatus } from '../lib/ai-client'
import './guide.css'

export type GuideProps = {
  open: boolean
  onOpenChange: (v: boolean) => void
  records: Memory[]
  plans: Plan[]
  focus: string
  clearFocus: () => void
  ai: AiStatus | null
  fallback: (history: Line[], question: string) => Promise<string>
  onPhoto: (m: Memory, map: boolean) => void
  onDraft: (action: Proposal) => void
  settings: () => void
}
const factKey = 'guide-facts-v1'
function readFacts(): string[] {
  try {
    const list = JSON.parse(readScoped(factKey) || '[]')
    return Array.isArray(list)
      ? list.filter((f) => typeof f === 'string' && f.length <= 160).slice(0, 30)
      : []
  } catch {
    return []
  }
}

export default function GuidePanel(p: GuideProps) {
  const [lines, setLines] = useState<Line[]>([])
  const [input, setInput] = useState('')
  const [facts, setFacts] = useState(readFacts)
  const [manage, setManage] = useState(false)
  const [error, report] = useState('')
  const [preview, update] = useState('')
  const [offline, setOffline] = useState(false)
  const busy = useRef<AbortController | null>(null)
  const list = useRef<HTMLDivElement>(null)
  const field = useRef<HTMLInputElement>(null)
  const photo = (id?: string) => p.records.find((m) => m.id === id)
  const focus = photo(p.focus)
  const model = p.ai?.guideModel || (p.ai?.configured ? p.ai.textModel : '')
  useEffect(
    () => () => {
      busy.current?.abort()
      busy.current = null
    },
    [],
  )
  useEffect(() => {
    if (p.open) {
      setManage(false)
      field.current?.focus()
    }
  }, [p.open, p.focus])
  useEffect(() => {
    if (list.current) list.current.scrollTop = list.current.scrollHeight
  }, [p.open, lines, preview, manage])
  if (!p.open) return null
  function saveFacts(next: string[]) {
    if (next.length > 30) {
      report('记忆已满，请先删除一条。')
      return false
    }
    if (!writeScoped(factKey, JSON.stringify(next))) {
      report('未能保存，请检查浏览器存储。')
      return false
    }
    report('')
    setFacts(next)
    return true
  }
  function stop() {
    busy.current?.abort()
    busy.current = null
    update('')
  }
  async function send(value: string) {
    const question = value.trim()
    if (!question || busy.current) return
    const control = new AbortController()
    busy.current = control
    report('')
    setOffline(false)
    setInput('')
    update('正在查找…')
    setLines((l) => [...l, { role: 'user', text: question }])
    const a = { records: p.records.map(describe), today: localDay(), plans: p.plans, facts, focus: focus?.id }
    let result: Answer
    try {
      if (p.ai?.guideModel) {
        result = await askGuide(question, a, lines, control.signal, (s) => {
          if (busy.current === control) update(s)
        })
      } else if (p.ai?.configured) {
        result = { text: await p.fallback(lines, question) }
      } else result = lookup(question, a)
    } catch {
      if (control.signal.aborted) return
      setOffline(true)
      result = lookup(question, a)
      result.text = '模型未响应，以下为本地结果。\n' + result.text
    }
    if (busy.current !== control) return
    update('')
    busy.current = null
    setLines((l) => [...l, { role: 'assistant', ...result }])
  }
  async function act(index: number, action?: Proposal) {
    report('')
    if (action?.kind === 'remember') {
      if (!saveFacts([...new Set([...facts, action.text])])) return
    } else if (action?.kind === 'invite') {
      try {
        await navigator.clipboard.writeText(action.text)
      } catch {
        report('请选中邀请文字手动复制。')
        return
      }
    } else if (action) {
      p.onDraft(action)
    }
    const status = !action
      ? '已取消'
      : action.kind === 'remember'
        ? '已记住，可在「记忆」中删除。'
        : action.kind === 'invite'
          ? '已复制邀请。'
          : '已打开草稿。'
    setLines((l) => l.map((m, i) => (i === index ? { ...m, text: status, action: undefined } : m)))
  }
  const prompts = focus
    ? ['查看这张随记', '补记', '准备班级投稿']
    : ['最近的记录', '下周计划', '准备班级投稿']
  return (
    <section
      aria-label="留迹智能体对话"
      onKeyDown={(e) => {
        if (e.key === 'Escape') p.onOpenChange(false)
      }}
      className="ai-fab-panel guide"
    >
      <header>
        <strong>{manage ? '我的记忆' : '留迹'}</strong>
        <button className="guide-state" onClick={p.settings} title="模型设置">
          {offline ? '本地检索' : model || '本地检索'}
        </button>
        <button
          aria-label={manage ? '返回对话' : '管理记忆'}
          disabled={!!preview}
          onClick={() => {
            report('')
            setManage(!manage)
          }}
        >
          {manage ? <ChevronLeft size={16} /> : <BookOpen size={16} />}
          {manage ? '返回' : '记忆'}
        </button>
        <button aria-label="收起对话" onClick={() => p.onOpenChange(false)}>
          <X size={18} />
        </button>
      </header>
      {manage ? (
        <div className="guide-facts">
          <p>仅保存你确认的内容。调用模型时会附上这些记忆。</p>
          {facts.map((f, i) => (
            <div key={i}>
              {f}
              <button
                aria-label={'删除记忆 ' + f}
                onClick={() => {
                  if (saveFacts(facts.filter((_, j) => j !== i))) setLines([])
                }}
              >
                <Trash2 size={16} />
              </button>
            </div>
          ))}
          {!facts.length && <p>试着说「记住我每周三打羽毛球」。</p>}
          <button
            onClick={() => {
              setLines([])
              p.clearFocus()
              setManage(false)
            }}
          >
            清空当前对话
          </button>
        </div>
      ) : (
        <>
          {focus && (
            <button className="guide-focus" onClick={p.clearFocus} title="移除当前照片">
              {focus.title}
              <X size={14} />
            </button>
          )}
          <div className="guide-scroll" ref={list} aria-live="polite">
            {!lines.length && (
              <p className="guide-greeting">
                {focus ? '想补充什么，或一起回顾这张照片？' : '想找哪段经历？'}
              </p>
            )}
            {lines.map(({ role, text, ids, action }, i) => (
              <div className={'guide-line ' + role} key={i}>
                <p>{text}</p>
                {ids?.map((id) => {
                  const m = photo(id)
                  return (
                    m && (
                      <div key={id} className="guide-source">
                        <button onClick={() => p.onPhoto(m, false)}>
                          <img src={m.src} alt="" />
                          <span>
                            {m.title}
                            <small>
                              {m.date} · {m.location || '未填写地点'}
                            </small>
                          </span>
                        </button>
                        <button onClick={() => p.onPhoto(m, true)} aria-label={'定位到足迹 ' + m.title}>
                          <MapPin size={17} />
                        </button>
                      </div>
                    )
                  )
                })}
                {action && (
                  <div className="guide-action">
                    {action.text}
                    {action.step && <small>{action.step}</small>}
                    <div>
                      <button onClick={() => void act(i, action)}>{labels[action.kind]}</button>
                      <button onClick={() => void act(i)}>取消</button>
                    </div>
                  </div>
                )}
              </div>
            ))}
            {preview && <p>{preview}</p>}
          </div>
          <div className="guide-presets">
            {prompts.map((t) => (
              <button
                key={t}
                disabled={!!preview}
                onClick={() => {
                  if (t === '补记') {
                    setInput('补记：')
                    field.current?.focus()
                  } else void send(t)
                }}
              >
                {t}
              </button>
            ))}
          </div>
          <form
            onSubmit={(e) => {
              e.preventDefault()
              void send(input)
            }}
          >
            <input
              ref={field}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder={focus ? '聊聊这张照片…' : '问经历、记偏好、定目标…'}
              aria-label="给留迹发消息"
              maxLength={1800}
            />
            {preview ? (
              <button type="button" key="stop" aria-label="停止生成" onClick={stop}>
                <Square size={15} />
              </button>
            ) : (
              <button key="send" type="submit" aria-label="发送" disabled={!input.trim()}>
                <Send size={17} />
              </button>
            )}
          </form>
        </>
      )}
      {error && <p role="alert">{error}</p>}
    </section>
  )
}
