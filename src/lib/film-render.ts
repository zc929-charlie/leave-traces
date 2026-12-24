/**
 * 【新增文件 · 2026-12-23 · 成片渲染】
 *
 * 把照片渲染成真正可播放、可分享的 WebM 视频：Canvas 逐帧绘制 + MediaRecorder 录制，
 * 可选把 WebAudio 合成的配乐混进音轨。导出的文件自带画面与声音，
 * 不再依赖外部图片路径（之前导出 HTML 用 window.location.origin 拼 data URL，换机器就空白）。
 */
import { MUSIC_TRACKS, findTrack, startMusic } from './film-music'

export type FilmPhoto = { src: string; title?: string; date?: string }

export type RenderFilmOptions = {
  title: string
  subtitle?: string
  musicId?: string
  secondsPerPhoto?: number
  onProgress?: (value: number) => void
  cancelled?: () => boolean
}

const W = 1280
const H = 720

export function isFilmSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof MediaRecorder !== 'undefined' &&
    typeof HTMLCanvasElement !== 'undefined' &&
    'captureStream' in HTMLCanvasElement.prototype
  )
}

function pickMime(): string {
  const candidates = ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm']
  return candidates.find((item) => MediaRecorder.isTypeSupported?.(item)) || 'video/webm'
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
  const width = image.width * ratio
  const height = image.height * ratio
  ctx.drawImage(image, (W - width) / 2, (H - height) / 2, width, height)
}

export async function renderFilm(photos: FilmPhoto[], options: RenderFilmOptions): Promise<Blob> {
  if (!isFilmSupported()) throw new Error('当前浏览器不支持录制，请用 Chrome / Edge 打开')
  const usable = photos.filter((photo) => Boolean(photo.src)).slice(0, 12)
  if (!usable.length) throw new Error('还没有可用的照片')

  const prepared: { image: HTMLImageElement; title: string; date: string }[] = []
  for (const photo of usable) {
    const dataUrl = await toDataUrl(photo.src)
    if (!dataUrl) continue
    prepared.push({ image: await loadImage(dataUrl), title: photo.title || '', date: photo.date || '' })
  }
  if (!prepared.length) throw new Error('照片读取失败，请改用本地上传的照片')

  const perPhoto = (options.secondsPerPhoto ?? 2.4) * 1000
  const fade = 420
  const canvas = document.createElement('canvas')
  canvas.width = W
  canvas.height = H
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('无法创建画布')

  const stream = canvas.captureStream(30)
  const track = findTrack(options.musicId || 'none')
  let audioCtx: AudioContext | null = null
  let stopMusic: () => void = () => {}
  if (track.id !== 'none' && MUSIC_TRACKS.length) {
    try {
      const Ctor = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
      if (Ctor) {
        audioCtx = new Ctor()
        await audioCtx.resume()
        const destination = audioCtx.createMediaStreamDestination()
        stopMusic = startMusic(audioCtx, destination, track)
        destination.stream.getAudioTracks().forEach((audioTrack) => stream.addTrack(audioTrack))
      }
    } catch {
      // 音频不可用时仍导出无声视频，不阻断成片
      audioCtx = null
    }
  }

  const recorder = new MediaRecorder(stream, { mimeType: pickMime(), videoBitsPerSecond: 4_500_000 })
  const chunks: Blob[] = []
  recorder.ondataavailable = (event) => {
    if (event.data.size) chunks.push(event.data)
  }
  recorder.start(200)

  const total = prepared.length * perPhoto
  const startedAt = performance.now()
  const subtitle = options.subtitle || '留迹 · 一周一片'

  await new Promise<void>((resolve) => {
    const frame = () => {
      if (options.cancelled?.()) return resolve()
      const elapsed = performance.now() - startedAt
      const index = Math.min(prepared.length - 1, Math.floor(elapsed / perPhoto))
      const local = elapsed - index * perPhoto
      const current = prepared[index]
      ctx.fillStyle = '#16211b'
      ctx.fillRect(0, 0, W, H)
      const scale = 1.04 + 0.06 * Math.min(1, local / perPhoto)
      const fadeIn = Math.min(1, local / fade)
      const fadeOut = index === prepared.length - 1 ? Math.min(1, (perPhoto - local) / fade) : 1
      ctx.globalAlpha = Math.max(0, Math.min(fadeIn, fadeOut))
      drawCover(ctx, current.image, scale)
      ctx.globalAlpha = 1

      const gradient = ctx.createLinearGradient(0, H - 240, 0, H)
      gradient.addColorStop(0, 'rgba(10,18,14,0)')
      gradient.addColorStop(1, 'rgba(10,18,14,0.86)')
      ctx.fillStyle = gradient
      ctx.fillRect(0, H - 240, W, 240)
      ctx.fillStyle = 'rgba(247,244,233,0.62)'
      ctx.font = '18px "Noto Sans SC", sans-serif'
      ctx.fillText(subtitle, 64, 68)
      ctx.fillStyle = '#f7f4e9'
      ctx.font = '600 40px "Noto Serif SC", serif'
      ctx.fillText(options.title.slice(0, 24), 64, H - 108)
      if (current.title) {
        ctx.fillStyle = 'rgba(247,244,233,0.8)'
        ctx.font = '22px "Noto Sans SC", sans-serif'
        ctx.fillText(current.title.slice(0, 26), 64, H - 66)
      }
      if (current.date) {
        ctx.fillStyle = 'rgba(247,244,233,0.55)'
        ctx.font = '17px "Noto Sans SC", sans-serif'
        ctx.textAlign = 'right'
        ctx.fillText(current.date, W - 64, H - 66)
        ctx.textAlign = 'left'
      }
      options.onProgress?.(Math.min(1, elapsed / total))
      if (elapsed >= total) return resolve()
      requestAnimationFrame(frame)
    }
    requestAnimationFrame(frame)
  })

  recorder.stop()
  stopMusic()
  const blob = await new Promise<Blob>((resolve) => {
    recorder.onstop = () => resolve(new Blob(chunks, { type: 'video/webm' }))
  })
  await audioCtx?.close().catch(() => {})
  options.onProgress?.(1)
  return blob
}

export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}
