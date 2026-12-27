import { useRef, useState } from 'react'
import { Sparkles } from 'lucide-react'
import './assistant-fab.css'

import GuidePanel, { type GuideProps } from './GuidePanel'

const FAB_SIZE = 58

export default function AssistantFab(props: GuideProps) {
  const { open, onOpenChange } = props
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null)
  const drag = useRef({ active: false, moved: false, startX: 0, startY: 0, originX: 0, originY: 0 })
  function handlePointerDown(event: React.PointerEvent<HTMLButtonElement>) {
    const rect = event.currentTarget.getBoundingClientRect()
    drag.current = {
      active: true,
      moved: false,
      startX: event.clientX,
      startY: event.clientY,
      originX: rect.left,
      originY: rect.top,
    }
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
      <GuidePanel {...props} />
      <button
        type="button"
        onClick={(event) => {
          if (event.detail === 0) onOpenChange(!open)
        }}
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
