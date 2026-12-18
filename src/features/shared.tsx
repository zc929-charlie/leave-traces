import type { ReactNode } from 'react'
import { Download, Share2 } from 'lucide-react'
import type { Memory } from '../lib/types'

export type { Memory }

export type Notify = (message: string) => void

export function DemoTag({ children = '交互演示' }: { children?: ReactNode }) {
  return <span className="x-demo-tag">{children}</span>
}

export function FeatureIntro({ eyebrow, title, description, children }: { eyebrow: string; title: string; description: string; children?: ReactNode }) {
  return (
    <div className="x-feature-intro">
      <div><span className="section-kicker">{eyebrow}</span><h2>{title}</h2><p>{description}</p></div>
      {children}
    </div>
  )
}

export function Toggle({ checked, onChange, label }: { checked: boolean; onChange: () => void; label: string }) {
  return <button type="button" className={`x-toggle ${checked ? 'on' : ''}`} role="switch" aria-checked={checked} aria-label={label} onClick={onChange}><span /></button>
}

export function downloadText(filename: string, content: string, type = 'text/html;charset=utf-8') {
  const url = URL.createObjectURL(new Blob([content], { type }))
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  link.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export async function sharePage(title: string, notify: Notify) {
  const text = `来看看我的「${title}」`
  try {
    if (navigator.share) {
      await navigator.share({ title, text, url: window.location.href })
      notify('已调起系统分享')
    } else {
      await navigator.clipboard.writeText(`${text}：${window.location.href}`)
      notify('分享文案与链接已复制')
    }
  } catch {
    notify('已取消分享')
  }
}

export function ExportActions({ onExport, onShare }: { onExport: () => void; onShare: () => void }) {
  return <div className="x-inline-actions"><button className="secondary-button" onClick={onExport}><Download size={16} />保存 / 导出</button><button className="secondary-button" onClick={onShare}><Share2 size={16} />分享</button></div>
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image()
    image.onload = () => resolve(image)
    image.onerror = reject
    image.src = src
  })
}

function drawCover(canvas: CanvasRenderingContext2D, image: HTMLImageElement, x: number, y: number, width: number, height: number) {
  const scale = Math.max(width / image.width, height / image.height)
  const sw = width / scale
  const sh = height / scale
  const sx = (image.width - sw) / 2
  const sy = (image.height - sh) / 2
  canvas.drawImage(image, sx, sy, sw, sh, x, y, width, height)
}

function saveCanvas(canvas: HTMLCanvasElement, filename: string) {
  return new Promise<void>((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (!blob) { reject(new Error('图片导出失败')); return }
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = filename
      link.click()
      window.setTimeout(() => URL.revokeObjectURL(url), 1000)
      resolve()
    }, 'image/png')
  })
}

export async function downloadGrid(memories: Memory[], theme: string, title: string) {
  const canvas = document.createElement('canvas')
  canvas.width = 1080
  canvas.height = 1080
  const ctx = canvas.getContext('2d')!
  const palettes: Record<string, { bg: string; ink: string; accent: string }> = {
    胶片: { bg: '#eee9dd', ink: '#31493c', accent: '#c97955' },
    晴空: { bg: '#e6eff1', ink: '#355361', accent: '#6b9aad' },
    夜色: { bg: '#263832', ink: '#f4efe3', accent: '#d4b16f' },
  }
  const palette = palettes[theme] || palettes.胶片
  ctx.fillStyle = palette.bg
  ctx.fillRect(0, 0, 1080, 1080)
  const selected = memories.slice(0, 4)
  for (let index = 0; index < 4; index += 1) {
    const memory = selected[index % Math.max(1, selected.length)]
    if (!memory) continue
    const image = await loadImage(memory.src)
    const x = 60 + (index % 2) * 490
    const y = 155 + Math.floor(index / 2) * 390
    drawCover(ctx, image, x, y, 470, 340)
    ctx.fillStyle = palette.ink
    ctx.font = '24px sans-serif'
    ctx.fillText(memory.title, x, y + 370, 470)
  }
  ctx.fillStyle = palette.ink
  ctx.font = 'bold 54px serif'
  ctx.fillText(title, 60, 92, 900)
  ctx.fillStyle = palette.accent
  ctx.font = '22px sans-serif'
  ctx.fillText('留迹 · 我的校园四宫格', 60, 1020)
  await saveCanvas(canvas, '留迹-四宫格分享卡.png')
}

export async function downloadPoster(memories: Memory[]) {
  const canvas = document.createElement('canvas')
  canvas.width = 1080
  canvas.height = 1440
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = '#f1ecdf'
  ctx.fillRect(0, 0, 1080, 1440)
  ctx.fillStyle = '#304d3f'
  ctx.font = 'bold 82px serif'
  ctx.fillText('我的年度成长回顾', 70, 140)
  ctx.font = '28px sans-serif'
  ctx.fillStyle = '#7d897f'
  ctx.fillText('LIUJI · A YEAR WORTH REMEMBERING', 74, 195)
  const selected = memories.slice(0, 3)
  for (let index = 0; index < selected.length; index += 1) {
    const image = await loadImage(selected[index].src)
    const y = 270 + index * 310
    drawCover(ctx, image, 70, y, 940, 250)
    ctx.fillStyle = '#ffffffdd'
    ctx.fillRect(90, y + 180, 620, 52)
    ctx.fillStyle = '#304d3f'
    ctx.font = '25px sans-serif'
    ctx.fillText(`${selected[index].date} · ${selected[index].title}`, 108, y + 216)
  }
  ctx.fillStyle = '#c97752'
  ctx.font = 'bold 36px serif'
  ctx.fillText(`${memories.length} 个瞬间，拼成独一无二的这一年。`, 70, 1300)
  ctx.fillStyle = '#7d897f'
  ctx.font = '23px sans-serif'
  ctx.fillText('让每一段成长，有迹可循。', 70, 1360)
  await saveCanvas(canvas, '留迹-年度成长回顾海报.png')
}

export async function downloadIdentity(title: string, level: number, evidence: string) {
  const canvas = document.createElement('canvas')
  canvas.width = 1080
  canvas.height = 1350
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = '#ede5d3'
  ctx.fillRect(0, 0, 1080, 1350)
  ctx.strokeStyle = '#365d4b'
  ctx.lineWidth = 6
  ctx.strokeRect(55, 55, 970, 1240)
  ctx.fillStyle = '#365d4b'
  ctx.font = '30px sans-serif'
  ctx.fillText('LIUJI CAMPUS IDENTITY', 100, 145)
  ctx.font = 'bold 72px serif'
  ctx.fillText(title, 100, 300)
  ctx.strokeStyle = '#bd644c'
  ctx.lineWidth = 12
  ctx.beginPath()
  ctx.arc(540, 610, 170, 0, Math.PI * 2)
  ctx.stroke()
  ctx.fillStyle = '#bd644c'
  ctx.font = 'bold 100px serif'
  ctx.textAlign = 'center'
  ctx.fillText('留迹', 540, 590)
  ctx.font = 'bold 62px sans-serif'
  ctx.fillText(`Lv.${level}`, 540, 690)
  ctx.textAlign = 'left'
  ctx.fillStyle = '#365d4b'
  ctx.font = '32px sans-serif'
  ctx.fillText('一句数据依据', 100, 930)
  ctx.font = '38px serif'
  const lines = evidence.length > 22 ? [evidence.slice(0, 22), evidence.slice(22, 44)] : [evidence]
  lines.forEach((line, index) => ctx.fillText(line, 100, 1000 + index * 58))
  ctx.font = '24px sans-serif'
  ctx.fillStyle = '#8a806d'
  ctx.fillText('统计区间：2026 秋季学期 · 数据来源：演示记录', 100, 1210)
  await saveCanvas(canvas, `留迹-${title}身份卡.png`)
}
