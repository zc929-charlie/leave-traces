import { demoImage } from '@/lib/demo-tools'
import { useState } from 'react'
import { Check, Download, FileImage, FolderOutput, Images, LockKeyhole, Share2, ShieldCheck, UserPlus, Users, X } from 'lucide-react'
import { DemoTag, FeatureIntro, Toggle, downloadGrid, downloadText, sharePage } from './shared'
import type { Memory, Notify } from './shared'

type Submission = { id: number; author: string; title: string; src: string; status: '待审核' | '已通过' | '已驳回' }

export default function CoCreate({ memories, onExport, notify }: { memories: Memory[]; onExport: () => void; notify: Notify }) {
  const [submissions, setSubmissions] = useState<Submission[]>([
    { id: 1, author: '陈同学', title: '项目完成后的合影', src: demoImage('/images/friends.jpg'), status: '待审核' },
    { id: 2, author: '周同学', title: '图书馆小组讨论', src: demoImage('/images/study.jpg'), status: '待审核' },
    { id: 3, author: '许同学', title: '班级毕业展望', src: demoImage('/images/library.jpg'), status: '待审核' },
  ])
  const [permissions, setPermissions] = useState({ submit: true, review: false, download: false })
  const pending = submissions.filter((item) => item.status === '待审核')
  const approved = submissions.filter((item) => item.status === '已通过')

  function review(id: number, status: '已通过' | '已驳回') {
    setSubmissions((items) => items.map((item) => item.id === id ? { ...item, status } : item))
    notify(status === '已通过' ? '照片已进入班级共创相册' : '这张照片已驳回，不会公开')
  }

  return (
    <div className="x-stack">
      <FeatureIntro eyebrow="CO-CREATION & EXPORT" title="一个人的记录，也能成为一群人的纪念。" description="班级共创保留审核与权限边界，所有作品统一进入分享导出中心。"><DemoTag>本地演示队列</DemoTag></FeatureIntro>
      <div className="x-cocreate-layout">
        <section className="x-paper x-review-section">
          <div className="x-card-heading"><div><Users size={20} /><h3>班级共创相册</h3></div><span className="x-count-badge">{pending.length} 张待审</span></div>
          <div className="x-review-list">{submissions.map((item) => <article key={item.id} className={item.status !== '待审核' ? 'reviewed' : ''}><img src={item.src} alt={item.title} /><div><strong>{item.title}</strong><span>{item.author} · 2025 软一</span></div>{item.status === '待审核' ? <div className="x-review-actions"><button onClick={() => review(item.id, '已通过')}><Check size={16} />通过</button><button onClick={() => review(item.id, '已驳回')}><X size={16} />驳回</button></div> : <span className={`x-review-status ${item.status === '已通过' ? 'pass' : ''}`}>{item.status}</span>}</article>)}</div>
          <button className="secondary-button" onClick={() => { if (!memories[0]) return; setSubmissions((items) => [{ id: Date.now(), author: '林同学', title: memories[0].title, src: memories[0].src, status: '待审核' }, ...items]); notify('已提交一张自己的照片，等待审核') }}><UserPlus size={16} />投稿一张照片</button>
        </section>

        <aside className="x-paper x-permission-card">
          <div className="x-card-heading"><div><ShieldCheck size={20} /><h3>共创权限</h3></div><LockKeyhole size={17} /></div>
          <div className="x-permission-row"><div><strong>允许同学投稿</strong><span>新照片先进入待审队列</span></div><Toggle checked={permissions.submit} onChange={() => setPermissions((value) => ({ ...value, submit: !value.submit }))} label="允许同学投稿" /></div>
          <div className="x-permission-row"><div><strong>开放共同审核</strong><span>班委可处理待审照片</span></div><Toggle checked={permissions.review} onChange={() => setPermissions((value) => ({ ...value, review: !value.review }))} label="开放共同审核" /></div>
          <div className="x-permission-row"><div><strong>允许批量下载</strong><span>仅审核通过的照片可下载</span></div><Toggle checked={permissions.download} onChange={() => setPermissions((value) => ({ ...value, download: !value.download }))} label="允许批量下载" /></div>
          <p className="x-setting-caption">当前已有 {approved.length} 张审核通过的共创照片。</p>
        </aside>
      </div>

      <section className="x-paper x-export-center">
        <div className="x-card-heading"><div><FolderOutput size={20} /><h3>统一分享导出中心</h3></div><DemoTag>统一入口</DemoTag></div>
        <div className="x-export-grid">
          <button onClick={onExport}><FileImage size={23} /><strong>个人成长档案</strong><span>照片、随记与目标 · HTML</span><Download size={17} /></button>
          <button onClick={async () => { await downloadGrid(memories, '胶片', '我们的班级共创'); notify('共创分享卡已导出') }}><Images size={23} /><strong>四宫格分享卡</strong><span>三种主题 · PNG 图片</span><Download size={17} /></button>
          <button onClick={() => { const rows = ['标题,日期,地点,分类', ...memories.map((memory) => `"${memory.title}",${memory.date},"${memory.location}",${memory.tag}`)]; downloadText('留迹-影像索引.csv', `\ufeff${rows.join('\n')}`, 'text/csv;charset=utf-8'); notify('影像索引 CSV 已导出') }}><FolderOutput size={23} /><strong>影像索引</strong><span>便于整理材料 · CSV 表格</span><Download size={17} /></button>
          <button onClick={() => sharePage('留迹校园成长档案', notify)}><Share2 size={23} /><strong>统一分享</strong><span>系统分享或复制链接</span><Share2 size={17} /></button>
        </div>
      </section>
    </div>
  )
}
