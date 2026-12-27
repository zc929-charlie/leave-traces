import CoCreate from './CoCreate'
import type { Memory, Notify } from './shared'
import './features.css'

type ClassCoCreatePageProps = {
  draft?: { id?: string; text: string }
  dismiss: () => void
  memories: Memory[]
  onExport: () => void
  notify: Notify
}

// 班级共创独立页面：复用原有的共创相册、权限与导出中心
export default function ClassCoCreatePage({
  draft,
  dismiss,
  memories,
  onExport,
  notify,
}: ClassCoCreatePageProps) {
  return (
    <div className="x-explore page-enter">
      <CoCreate draft={draft} dismiss={dismiss} memories={memories} onExport={onExport} notify={notify} />
    </div>
  )
}
