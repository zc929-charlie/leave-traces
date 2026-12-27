import { demoImage } from '@/lib/demo-tools'
import { useState, useRef } from 'react'
import { readScoped, writeScoped } from '@/lib/storage-scope'
import {
  Check,
  Download,
  FileImage,
  FolderOutput,
  Images,
  LockKeyhole,
  Share2,
  ShieldCheck,
  UserPlus,
  Users,
  X,
} from 'lucide-react'
import { DemoTag, Toggle, downloadGrid, downloadText, sharePage } from './shared'
import type { Memory, Notify } from './shared'

type Submission = {
  memoryId?: string
  id: number
  author: string
  title: string
  src: string
  status: '待审核' | '已通过' | '已驳回'
}

const key = 'class-review-v1'
type Draft = { id?: string; text: string }
function previous() {
  try {
    return JSON.parse(readScoped(key) || 'null')
  } catch {
    return null
  }
}
export default function CoCreate({
  draft,
  dismiss,
  memories,
  onExport,
  notify,
}: {
  draft?: Draft
  dismiss?: () => void
  memories: Memory[]
  onExport: () => void
  notify: Notify
}) {
  const [initial] = useState(previous)
  const [manual, select] = useState<Draft>()
  const preview = draft || manual
  const caption = useRef<HTMLInputElement>(null)
  const chosen = memories.find((m) => m.id === preview?.id)
  function cancel() {
    select(undefined)
    dismiss?.()
  }
  const [saved, setSubmissions] = useState<Submission[]>(
    initial?.items ?? [
      {
        id: 1,
        author: '陈同学',
        title: '项目完成后的合影',
        src: demoImage('/images/friends.jpg'),
        status: '待审核',
      },
      {
        id: 2,
        author: '周同学',
        title: '图书馆小组讨论',
        src: demoImage('/images/study.jpg'),
        status: '待审核',
      },
      {
        id: 3,
        author: '许同学',
        title: '班级毕业展望',
        src: demoImage('/images/library.jpg'),
        status: '待审核',
      },
    ],
  )
  const submissions = saved
    .map((s) => ({ ...s, src: s.memoryId ? memories.find((m) => m.id === s.memoryId)?.src || '' : s.src }))
    .filter((s) => s.src)
  const [permissions, change] = useState<{ submit: boolean; review: boolean; download: boolean }>(
    initial?.permissions ?? { submit: true, review: false, download: false },
  )
  function store(items: Submission[], options = permissions) {
    const next = items.map((s) => (s.memoryId ? { ...s, src: '' } : s))
    if (!writeScoped(key, JSON.stringify({ items: next, permissions: options }))) {
      notify('保存失败，请检查浏览器存储')
      return false
    }
    setSubmissions(next)
    change(options)
    return true
  }
  function setPermissions(fn: (s: typeof permissions) => typeof permissions) {
    store(submissions, fn(permissions))
  }
  function submit() {
    if (!chosen || !permissions.submit || !preview) return
    const title = (caption.current?.value ?? preview.text).trim().slice(0, 80)
    if (!title) {
      notify('请填写投稿标题')
      return
    }
    if (submissions.some((s) => s.memoryId === chosen.id && s.status !== '已驳回')) {
      notify('这张照片已在队列里')
      return
    }
    if (
      store([
        {
          id: Date.now(),
          memoryId: chosen.id,
          title,
          src: '',
          author: '我',
          status: '待审核',
        },
        ...submissions,
      ])
    ) {
      cancel()
      notify('已加入本地待审队列')
    }
  }
  const pending = submissions.filter((item) => item.status === '待审核')
  const approved = submissions.filter((item) => item.status === '已通过')

  function review(id: number, status: '已通过' | '已驳回') {
    if (!store(submissions.map((item) => (item.id === id ? { ...item, status } : item)))) return
    notify(status === '已通过' ? '照片已进入班级共创相册' : '这张照片已驳回，不会公开')
  }

  return (
    <div className="x-stack">
      <div>
        <DemoTag>本地演示队列</DemoTag>
      </div>
      {preview && (
        <section className="x-paper guide-draft">
          {chosen ? (
            <>
              <img src={chosen.src} alt="投稿预览" />
              <div>
                <input
                  key={chosen.id + preview.text}
                  aria-label="投稿标题"
                  maxLength={80}
                  defaultValue={preview.text.slice(0, 80)}
                  ref={caption}
                />
                <p>
                  {permissions.submit ? '只提交此照片与标题，确认同框人已同意后再投稿。' : '投稿已关闭。'}
                </p>
                <button className="primary-button" disabled={!permissions.submit} onClick={submit}>
                  确认加入本地待审
                </button>
              </div>
            </>
          ) : (
            <p>照片已不存在</p>
          )}
          <button className="secondary-button" onClick={cancel}>
            取消
          </button>
        </section>
      )}
      <div className="x-cocreate-layout">
        <section className="x-paper x-review-section">
          <div className="x-card-heading">
            <div>
              <Users size={20} />
              <h3>班级共创相册</h3>
            </div>
            <span className="x-count-badge">{pending.length} 张待审</span>
          </div>
          <div className="x-review-list">
            {submissions.map((item) => (
              <article key={item.id} className={item.status !== '待审核' ? 'reviewed' : ''}>
                <img src={item.src} alt={item.title} />
                <div>
                  <strong>{item.title}</strong>
                  <span>{item.author} · 2025 软一</span>
                </div>
                {item.status === '待审核' ? (
                  <div className="x-review-actions">
                    <button onClick={() => review(item.id, '已通过')}>
                      <Check size={16} />
                      通过
                    </button>
                    <button onClick={() => review(item.id, '已驳回')}>
                      <X size={16} />
                      驳回
                    </button>
                  </div>
                ) : (
                  <span className={`x-review-status ${item.status === '已通过' ? 'pass' : ''}`}>
                    {item.status}
                  </span>
                )}
              </article>
            ))}
          </div>
          <button
            className="secondary-button"
            disabled={!memories.length || !permissions.submit || !!preview}
            onClick={() => select({ id: memories[0].id, text: memories[0].title })}
          >
            <UserPlus size={16} />
            投稿一张照片
          </button>
        </section>

        <aside className="x-paper x-permission-card">
          <div className="x-card-heading">
            <div>
              <ShieldCheck size={20} />
              <h3>共创权限</h3>
            </div>
            <LockKeyhole size={17} />
          </div>
          <div className="x-permission-row">
            <div>
              <strong>允许同学投稿</strong>
              <span>新照片先进入待审队列</span>
            </div>
            <Toggle
              checked={permissions.submit}
              onChange={() => setPermissions((value) => ({ ...value, submit: !value.submit }))}
              label="允许同学投稿"
            />
          </div>
          <div className="x-permission-row">
            <div>
              <strong>开放共同审核</strong>
              <span>班委可处理待审照片</span>
            </div>
            <Toggle
              checked={permissions.review}
              onChange={() => setPermissions((value) => ({ ...value, review: !value.review }))}
              label="开放共同审核"
            />
          </div>
          <div className="x-permission-row">
            <div>
              <strong>允许批量下载</strong>
              <span>仅审核通过的照片可下载</span>
            </div>
            <Toggle
              checked={permissions.download}
              onChange={() => setPermissions((value) => ({ ...value, download: !value.download }))}
              label="允许批量下载"
            />
          </div>
          <p className="x-setting-caption">当前已有 {approved.length} 张审核通过的共创照片。</p>
        </aside>
      </div>

      <section className="x-paper x-export-center">
        <div className="x-card-heading">
          <div>
            <FolderOutput size={20} />
            <h3>统一分享导出中心</h3>
          </div>
          <DemoTag>统一入口</DemoTag>
        </div>
        <div className="x-export-grid">
          <button onClick={onExport}>
            <FileImage size={23} />
            <strong>个人成长档案</strong>
            <span>照片、随记与目标 · HTML</span>
            <Download size={17} />
          </button>
          <button
            onClick={async () => {
              await downloadGrid(memories, '胶片', '我们的班级共创')
              notify('共创分享卡已导出')
            }}
          >
            <Images size={23} />
            <strong>四宫格分享卡</strong>
            <span>三种主题 · PNG 图片</span>
            <Download size={17} />
          </button>
          <button
            onClick={() => {
              const rows = [
                '标题,日期,地点,分类',
                ...memories.map(
                  (memory) => `"${memory.title}",${memory.date},"${memory.location}",${memory.tag}`,
                ),
              ]
              downloadText('留迹-影像索引.csv', `\ufeff${rows.join('\n')}`, 'text/csv;charset=utf-8')
              notify('影像索引 CSV 已导出')
            }}
          >
            <FolderOutput size={23} />
            <strong>影像索引</strong>
            <span>便于整理材料 · CSV 表格</span>
            <Download size={17} />
          </button>
          <button onClick={() => sharePage('留迹校园成长档案', notify)}>
            <Share2 size={23} />
            <strong>统一分享</strong>
            <span>系统分享或复制链接</span>
            <Share2 size={17} />
          </button>
        </div>
      </section>
    </div>
  )
}
