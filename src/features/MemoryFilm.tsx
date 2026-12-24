/**
 * 【新增文件 · 2026-12-22 · 回忆短片】
 *
 * 把相册里的照片按时间顺序渲染成一段可播放、可下载的短片：
 * Canvas 逐帧绘制（淡入淡出 + 缓慢推近 + 标题字幕），MediaRecorder 录成 WebM。
 * 浏览器不支持录制时明确提示，不会假装生成成功。
 * 只使用本地照片：上传照片是 data URL，演示样图会先 fetch 成 data URL，避免画布被污染。
 */
import { useRef, useState } from 'react'
import { Film, Loader2 } from 'lucide-react'
import type { Memory, Notify } from './shared'

const W = 1280
const H = 720
const PHOTO_MS = 2300
const FADE_MS = 420

function pickMime(): string {
  const candidates = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm']
  return candidates.find((item) => typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported?.(item)) || ''
}

async function toDataUrl(src: string): Promise<string | null> {
  if (src.startsWith('data:')) return src
  try {
    const res = await fetch(src)
    if (!res.ok) return null
    const blob = await res.blob()
    return await new Promise<string>((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = () => resolve(String(reader.result))
      reader.onerror = reject
      reader.readAsDataURL(blob)
    })
  } catch {
    return null
  }
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image()
    image.onload = () => resolve(image)
    image.onerror = reject
    image.src = src
  })
}

function drawCover(ctx: CanvasRenderingContext2D, image: HTMLImageElement, scale: number) {
  const ratio = Math.max(W / image.width, H / image.height) * scale
  const w = image.width * ratio
  const h = image.height * ratio
  ctx.drawImage(image, (W - w) / 2, (H - h) / 2, w, h)
}

export default function MemoryFilm({ memories, notify }: { memories: Memory[]; notify: Notify }) {
  const [range, setRange] = useState<'all' | 'month' | 'week'>('all')
  const [busy, setBusy] = useState(false)
  const [progress, setProgress] = useState(0)
  const [videoUrl, setVideoUrl] = useState('')
  const [error, setError] = useState('')
  const cancelRef = useRef(false)

  const supported = typeof MediaRecorder !== 'undefined' && Boolean(pickMime()) && typeof HTMLCanvasElement !== 'undefined' && 'captureStream' in HTMLCanvasElement.prototype

  function selected(): Memory[] {
    const now = Date.now()
    const limits = { all: Infinity, month: 30, week: 7 } as const
    return memories
      .filter((item) => Boolean(item.src))
      .filter((item) => (limits[range] === Infinity ? true : now - new Date(item.date).getTime() <= limits[range] * 86400000))
      .sort((a, b) => a.date.localeCompare(b.date))
      .slice(0, 12)
  }

  async function generate() {
    if (!supported) {
      setError('当前浏览器不支持画布录制（需要 Chrome / Edge 等支持 MediaRecorder 的浏览器）')
      return
    }
    const items = selected()
    if (items.length < 2) {
      setError('至少需要 2 张带照片的记录才能生成短片')
      return
    }
    setBusy(true)
    setError('')
    setVideoUrl('')
    setProgress(0)
    cancelRef.current = false
    try {
      const loaded: { image: HTMLImageElement; title: string; date: string }[] = []
      for (const item of items) {
        const dataUrl = await toDataUrl(item.src)
        if (!dataUrl) continue
        loaded.push({ image: await loadImage(dataUrl), title: item.title, date: item.date })
      }
      if (loaded.length < 2) {
        setError('照片读取失败：演示样图在 file:// 下可能被浏览器限制，请先生成或上传自己的照片')
        return
      }

      const canvas = document.createElement('canvas')
      canvas.width = W
      canvas.height = H
      const ctx = canvas.getContext('2d')
      if (!ctx) throw new Error('无法创建画布')
      const stream = canvas.captureStream(30)
      const mime = pickMime()
      const recorder = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 4_000_000 })
      const chunks: Blob[] = []
      recorder.ondataavailable = (event) => { if (event.data.size) chunks.push(event.data) }

      const total = loaded.length * PHOTO_MS
      const started = performance.now()
      recorder.start(200)

      await new Promise<void>((resolve) => {
        const frame = () => {
          if (cancelRef.current) return resolve()
          const elapsed = performance.now() - started
          const index = Math.min(loaded.length - 1, Math.floor(elapsed / PHOTO_MS))
          const local = elapsed - index * PHOTO_MS
          const current = loaded[index]
          ctx.fillStyle = '#16211b'
          ctx.fillRect(0, 0, W, H)
          const scale = 1.04 + 0.06 * Math.min(1, local / PHOTO_MS)
          ctx.globalAlpha = Math.min(1, local / FADE_MS) * (index === loaded.length - 1 ? Math.min(1, (PHOTO_MS - local) / FADE_MS) : 1)
          drawCover(ctx, current.image, scale)
          ctx.globalAlpha = 1
          const gradient = ctx.createLinearGradient(0, H - 220, 0, H)
          gradient.addColorStop(0, 'rgba(10,18,14,0)')
          gradient.addColorStop(1, 'rgba(10,18,14,0.82)')
          ctx.fillStyle = gradient
          ctx.fillRect(0, H - 220, W, 220)
          ctx.fillStyle = '#f7f4e9'
          ctx.font = '600 34px "Noto Serif SC", serif'
          ctx.fillText(current.title.slice(0, 22), 64, H - 96)
          ctx.fillStyle = 'rgba(247,244,233,0.72)'
          ctx.font = '20px "Noto Sans SC", sans-serif'
          ctx.fillText(current.date, 64, H - 56)
          ctx.fillStyle = 'rgba(247,244,233,0.5)'
          ctx.font = '16px "Noto Sans SC", sans-serif'
          ctx.textAlign = 'right'
          ctx.fillText('留迹 · 回忆短片', W - 64, H - 56)
          ctx.textAlign = 'left'
          setProgress(Math.min(1, elapsed / total))
          if (elapsed >= total) return resolve()
          requestAnimationFrame(frame)
        }
        requestAnimationFrame(frame)
      })

      recorder.stop()
      const blob = await new Promise<Blob>((resolve) => {
        recorder.onstop = () => resolve(new Blob(chunks, { type: mime || 'video/webm' }))
      })
      setVideoUrl(URL.createObjectURL(blob))
      setProgress(1)
      notify(`已生成 ${loaded.length} 张照片的回忆短片，可播放或下载`)
    } catch (e) {
      setError(e instanceof Error ? `生成失败：${e.message}` : '生成失败')
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="x-paper x-film-section">
      <div className="x-card-heading"><div><Film size={20} /><h3>回忆短片</h3></div><span className="x-demo-tag">本地生成 · 不上传</span></div>
      <p className="x-film-intro">选一段时间，把照片按时间顺序拼成一段带字幕的短片。全部在本机浏览器完成，照片不会上传；生成后可下载 WebM 文件。</p>
      <div className="x-film-controls">
        <select value={range} onChange={(event) => setRange(event.target.value as typeof range)}>
          <option value="all">全部照片</option>
          <option value="month">近 30 天</option>
          <option value="week">近 7 天</option>
        </select>
        <button className="primary-button" onClick={generate} disabled={busy}>
          {busy ? <Loader2 size={16} className="spin" /> : <Film size={16} />}
          {busy ? `生成中 ${Math.round(progress * 100)}%` : '生成回忆短片'}
        </button>
        {busy && <button className="secondary-button" onClick={() => { cancelRef.current = true }}>取消</button>}
      </div>
      {error && <p className="x-film-error">{error}</p>}
      {!supported && <p className="x-film-error">当前浏览器不支持录制，请用 Chrome / Edge 打开；也可以先播放照片预览。</p>}
      {videoUrl && (
        <div className="x-film-result">
          <video src={videoUrl} controls playsInline />
          <a className="primary-button" href={videoUrl} download={`留迹-回忆短片-${new Date().toISOString().slice(0, 10)}.webm`}>下载短片</a>
        </div>
      )}
    </section>
  )
}
