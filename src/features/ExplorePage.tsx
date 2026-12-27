import type { DataMode } from '../hooks/use-memories'
import { useState } from 'react'
import { Archive, Clapperboard, Dice5 } from 'lucide-react'
import GrowthArchive from './GrowthArchive'
import CreationStudio from './CreationStudio'
import MemoryLab from './MemoryLab'
import PeopleStories from './PeopleStories'
import type { Memory, Notify } from './shared'
import './features.css'

type ExploreTab = 'growth' | 'create' | 'wonder'

const tabs = [
  { id: 'growth' as const, label: '成长档案', icon: Archive },
  { id: 'create' as const, label: '创作导出', icon: Clapperboard },
  { id: 'wonder' as const, label: '回忆巧思', icon: Dice5 },
]

type ExploreProps = {
  mode: DataMode
  memories: Memory[]
  notify: Notify
}

export default function ExplorePage({ mode, memories, notify }: ExploreProps) {
  const [tab, setTab] = useState<ExploreTab>('growth')
  return (
    <div className="x-explore page-enter">
      <nav className="x-explore-tabs" aria-label="记忆探索功能分组">{tabs.map((item) => { const Icon = item.icon; return <button key={item.id} className={tab === item.id ? 'active' : ''} onClick={() => setTab(item.id)}><Icon size={17} /><span>{item.label}</span></button> })}</nav>
      {tab === 'growth' && <GrowthArchive mode={mode} memories={memories} notify={notify} />}
      {tab === 'create' && <CreationStudio memories={memories} notify={notify} />}
      {tab === 'wonder' && <MemoryLab memories={memories} notify={notify} />}
      {tab==='wonder'&&<PeopleStories notify={notify}/>}
    </div>
  )
}
