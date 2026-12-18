import { useEffect, useRef, useState } from 'react'
import { Send, Sparkles, X } from 'lucide-react'
import './assistant-fab.css'

export type ChatMessage = { role: 'assistant' | 'user'; text: string }

type AssistantFabProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  messages: ChatMessage[]
  thinking: boolean
  input: string
  onInput: (value: string) => void
  onSend: (text: string) => void
  aiConfigured: boolean
  aiLabel: string
}

const FAB_SIZE = 58

export default function AssistantFab({ open, onOpenChange, messages, thinking, input, onInput, onSend, aiConfigured, aiLabel }: AssistantFabProps) {
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null)
  const drag = useRef({ active: false, moved: false, startX: 0, startY: 0, originX: 0, originY: 0 })
  const listRef = useRef<HTMLDivElement | null>(null)

  // 新消息或思考态变化时，对话自动滚到底部
  useEffect(() => {
    if (!open || !listRef.current) return
    listRef.current.scrollTop = listRef.current.scrollHeight
  }, [open, messages, thinking])

  function handlePointerDown(event: React.PointerEvent<HTMLButtonElement>) {
    const rect = event.currentTarget.getBoundingClientRect()
    drag.current = { active: true, moved: false, startX: event.clientX, startY: event.clientY, originX: rect.left, originY: rect.top }
    event.currentTarget.setPointerCapture(event.pointerId)
  }

  function handlePointerMove(event: React.PointerEvent<HTMLButtonElement>) {
    if (!drag.current.active) return
    const dx = event.clientX - drag.current.startX
    const dy = event.clientY - drag.current.startY
    if (!drag.current.moved && Math.abs(dx) + Math.abs(dy) > 6) drag.current.moved = true
    if (!drag.current.moved) return
    const maxX = Math.max(10, window.innerWidth - FAB_SIZE - 10)
    const maxY = Math.max(10, window.innerHeight - FAB_SIZE - 10)
    setPos({
      x: Math.min(Math.max(10, drag.current.originX + dx), maxX),
      y: Math.min(Math.max(10, drag.current.originY + dy), maxY),
    })
  }

  function handlePointerUp() {
    const moved = drag.current.moved
    drag.current.active = false
    // 位移很小视为点击，切换对话面板
    if (!moved) onOpenChange(!open)
  }

  return (
    <>
      {open && (
        <section className="ai-fab-panel" aria-label="留迹智能体对话">
          <header className="ai-fab-head">
            <div>
              <span className="section-kicker">TALK WITH LIUJI</span>
              <strong>和留迹聊聊这段时光</strong>
            </div>
            <div className="ai-fab-head-right">
              <span className={`ai-fab-state ${aiConfigured ? 'live' : ''}`}>{aiLabel}</span>
              <button type="button" aria-label="收起对话" onClick={() => onOpenChange(false)}><X size={17} /></button>
            </div>
          </header>
          <div className="ai-fab-messages" ref={listRef}>
            {messages.map((message, index) => <div key={index} className={`chat-message ${message.role}`}><span>{message.role === 'assistant' ? '迹' : '我'}</span><p>{message.text}</p></div>)}
            {thinking && <div className="chat-message assistant"><span>迹</span><p className="typing">正在整理你的记录…</p></div>}
          </div>
          <div className="prompt-chips">{['帮我回顾最近的记录', '下周应该怎样安排？', '总结一下我最近的状态'].map((prompt) => <button key={prompt} type="button" onClick={() => onSend(prompt)}>{prompt}</button>)}</div>
          <form className="chat-input" onSubmit={(event) => { event.preventDefault(); onSend(input) }}>
            <input value={input} onChange={(event) => onInput(event.target.value)} placeholder="问问你的照片、目标或阶段计划…" />
            <button type="submit" aria-label="发送" disabled={!input.trim() || thinking}><Send size={18} /></button>
          </form>
        </section>
      )}

      <button
        type="button"
        className={`ai-fab ${open ? 'open' : ''}`}
        style={pos ? { left: pos.x, top: pos.y, right: 'auto', bottom: 'auto' } : undefined}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        title="按住可拖动位置，点击与留迹对话"
        aria-label="和留迹智能体对话"
      >
        <Sparkles size={22} />
      </button>
    </>
  )
}
