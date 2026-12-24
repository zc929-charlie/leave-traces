import { useEffect, useMemo, useState } from 'react'
import { BookOpen, Check, Clapperboard, Download, Film, Grid2X2, Music2, PackageCheck, Play, Printer, RefreshCw, Save, ShoppingBag, Sparkles } from 'lucide-react'
import { DemoTag, ExportActions, FeatureIntro, downloadGrid, sharePage } from './shared'
import type { Memory, Notify } from './shared'
import { MUSIC_TRACKS, findTrack } from '../lib/film-music'
import { downloadBlob, isFilmSupported, renderFilm } from '../lib/film-render'

export default function CreationStudio({ memories, notify }: { memories: Memory[]; notify: Notify }) {
  const [filmTitle, setFilmTitle] = useState('这一周，我们在认真生活')
  const [cover, setCover] = useState(0)
  const [music, setMusic] = useState('evening-piano')
  const [generating, setGenerating] = useState(false)
  const [progress, setProgress] = useState(0)
  const [filmDone, setFilmDone] = useState(false)
  const [videoUrl, setVideoUrl] = useState('')
  const [filmError, setFilmError] = useState('')
  const [pages, setPages] = useState(24)
  const [spec, setSpec] = useState('A5 精装')
  const [ordered, setOrdered] = useState(false)
  const [gridTheme, setGridTheme] = useState('胶片')
  const [gridTitle, setGridTitle] = useState('我们的校园四时')
  const [gridDone, setGridDone] = useState(false)
  const [elapsed, setElapsed] = useState(0)

  const selectedTrack = findTrack(music)
  const filmPhotos = memories.slice(0, 4)

  useEffect(() => {
    return () => {
      if (videoUrl) URL.revokeObjectURL(videoUrl)
    }
  }, [videoUrl])

  const price = useMemo(() => Math.round((spec === 'A5 精装' ? 69 : 49) + Math.max(0, pages - 20) * 1.5), [pages, spec])
  const delivery = useMemo(() => {
    const date = new Date()
    date.setDate(date.getDate() + 7)
    return date.toLocaleDateString('zh-CN')
  }, [ordered])

  async function generateFilm() {
    if (!filmPhotos.length) {
      notify('相册里还没有照片，先上传一张再来生成')
      return
    }
    setFilmError('')
    setProgress(0)
    setGenerating(true)
    setFilmDone(false)
    if (videoUrl) URL.revokeObjectURL(videoUrl)
    setVideoUrl('')
    try {
      const blob = await renderFilm(
        filmPhotos.map((memory) => ({ src: memory.src, title: memory.title, date: memory.date })),
        {
          title: filmTitle,
          subtitle: `留迹 · 一周一片 · 配乐：${selectedTrack.name}`,
          musicId: music,
          onProgress: (value) => setProgress(Math.round(value * 100)),
        },
      )
      setVideoUrl(URL.createObjectURL(blob))
      setFilmDone(true)
      notify(`成片已生成 · ${selectedTrack.name} · 可播放或下载`)
    } catch (e) {
      setFilmError(e instanceof Error ? `生成失败：${e.message}` : '生成失败')
    } finally {
      setGenerating(false)
    }
  }

  async function downloadFilm() {
    if (!videoUrl) return
    try {
      const res = await fetch(videoUrl)
      const blob = await res.blob()
      downloadBlob(blob, `留迹-一周一片-${new Date().toISOString().slice(0, 10)}.webm`)
      notify('成片已下载，画面与配乐都在文件里')
    } catch {
      notify('下载失败，请直接使用播放器右上角另存')
    }
  }

  function printBook() {
    const win = window.open('', '_blank')
    if (!win) { notify('浏览器阻止了打印窗口，请允许弹出窗口'); return }
    // data URL 不能再拼 origin；相对路径补成绝对地址，导出的 PDF 才不会缺图
    const absolute = (src: string) => (src.startsWith('data:') || src.startsWith('blob:') ? src : new URL(src, window.location.href).href)
    win.document.write(`<html><head><title>留迹学期纪念册</title><style>body{font-family:serif;color:#304d3f;margin:40px}section{page-break-after:always;text-align:center}img{max-width:90%;max-height:65vh;object-fit:cover}h1{margin-top:15vh;font-size:44px}p{color:#78867d}</style></head><body><section><h1>我的学期纪念册</h1><p>留迹 · 2026 秋季学期</p></section>${memories.slice(0, Math.min(pages - 2, 8)).map((memory) => `<section><img src="${absolute(memory.src)}"><h2>${memory.title}</h2><p>${memory.date} · ${memory.location}</p><p>${memory.note}</p></section>`).join('')}</body></html>`)
    win.document.close()
    win.focus()
    win.print()
    notify('已打开打印窗口，可选择“另存为 PDF”')
  }

  function generateGrid() {
    setGridDone(false)
    setElapsed(0)
    const start = performance.now()
    const timer = window.setInterval(() => setElapsed((performance.now() - start) / 1000), 50)
    window.setTimeout(() => {
      window.clearInterval(timer)
      setElapsed(1.2)
      setGridDone(true)
    }, 1200)
  }

  return (
    <div className="x-stack">
      <FeatureIntro eyebrow="CREATION STUDIO" title="把回忆，做成愿意分享的作品。" description="一周成片、学期纪念册与四宫格分享卡，统一支持保存、分享和导出。"><DemoTag>导出可用</DemoTag></FeatureIntro>

      <section className="x-paper x-film-studio">
        <div className="x-card-heading"><div><Clapperboard size={21} /><h3>一周一片</h3></div><DemoTag>本地渲染 · 含配乐</DemoTag></div>
        <div className="x-film-layout">
          <div className={`x-film-preview ${filmDone ? 'playing' : ''}`}>
            {videoUrl ? (
              <video className="x-film-video" src={videoUrl} controls playsInline />
            ) : (
              <>
                <img className="x-film-base" src={memories[cover]?.src} alt="当前成片封面" />
                {memories.slice(0, 4).map((memory, index) => <img className="x-film-frame" key={memory.id} src={memory.src} alt="" style={{ animationDelay: `${index * 1.5}s` }} />)}
              </>
            )}
            <div className="x-film-shade" /><span><Film size={15} />约 {Math.max(2, filmPhotos.length)} 张 · {selectedTrack.name}</span><h3>{filmTitle}</h3>
            {!filmDone && !generating && <button className="x-play-button" onClick={generateFilm} aria-label="生成成片"><Play size={25} /></button>}
            {generating && <div className="x-generation-progress"><strong>{progress}%</strong><span>正在合成画面与配乐，请保持页面在前台…</span><div><i style={{ width: `${progress}%` }} /></div></div>}
          </div>
          <div className="x-film-controls">
            <label>成片标题<input value={filmTitle} onChange={(event) => setFilmTitle(event.target.value)} /></label>
            <label>封面照片<select value={cover} onChange={(event) => setCover(Number(event.target.value))}>{memories.slice(0, 4).map((memory, index) => <option key={memory.id} value={index}>{memory.title}</option>)}</select></label>
            <label>配乐<select value={music} onChange={(event) => setMusic(event.target.value)}>{MUSIC_TRACKS.map((track) => <option key={track.id} value={track.id}>{track.name} · {track.mood}</option>)}</select></label>
            <p className="x-film-music-hint">共 {MUSIC_TRACKS.length} 种配乐，全部在本机合成；导出时会把音乐一起写进视频音轨。</p>
            {!isFilmSupported() && <p className="x-film-error">当前浏览器不支持录制，请用 Chrome / Edge 打开。</p>}
            {filmError && <p className="x-film-error">{filmError}</p>}
            <div className="x-inline-actions">
              <button className="primary-button" disabled={generating} onClick={generateFilm}>{filmDone ? <RefreshCw size={16} /> : <Sparkles size={16} />}{generating ? `生成中 ${progress}%` : filmDone ? '重新生成' : '一键生成'}</button>
              <button className="secondary-button" disabled={!filmDone} onClick={() => { localStorage.setItem('liuji-film', JSON.stringify({ filmTitle, cover, music })); notify('成片设置已保存') }}><Save size={16} />保存设置</button>
            </div>
            <button className="secondary-button" disabled={!videoUrl} onClick={downloadFilm}><Download size={16} />下载成片（WebM）</button>
            <button className="text-button" disabled={!filmDone} onClick={() => sharePage(filmTitle, notify)}>分享这片刻</button>
          </div>
        </div>
      </section>

      <div className="x-two-columns">
        <section className="x-paper x-book-studio">
          <div className="x-card-heading"><div><BookOpen size={20} /><h3>学期纪念册</h3></div><DemoTag>演示订单</DemoTag></div>
          <div className="x-book-preview"><div><span>2026</span><h3>我的学期<br />纪念册</h3><small>LIUJI CAMPUS MEMORIES</small></div><img src={memories[0]?.src} alt="纪念册封面" /></div>
          <div className="x-order-grid"><label>装帧规格<select value={spec} onChange={(event) => setSpec(event.target.value)}><option>A5 精装</option><option>A5 平装</option></select></label><label>页数<input type="number" min="20" max="60" step="2" value={pages} onChange={(event) => setPages(Math.min(60, Math.max(20, Number(event.target.value))))} /></label><div><span>预估价格</span><strong>¥ {price}</strong></div><div><span>预计送达</span><strong>{delivery}</strong></div></div>
          <div className="x-inline-actions"><button className="primary-button" onClick={printBook}><Printer size={16} />导出 PDF</button><button className="secondary-button" onClick={() => setOrdered(true)}><ShoppingBag size={16} />提交演示订单</button></div>
          {ordered && <p className="x-success-note"><PackageCheck size={16} />演示订单已生成 · {spec} · {pages} 页 · ¥{price}，未发生真实支付。</p>}
        </section>

        <section className="x-paper x-grid-studio">
          <div className="x-card-heading"><div><Grid2X2 size={20} /><h3>四宫格分享卡</h3></div><DemoTag>约 1.2 秒出图</DemoTag></div>
          <input className="x-title-input" value={gridTitle} onChange={(event) => setGridTitle(event.target.value)} />
          <div className={`x-four-grid theme-${gridTheme}`}>
            {memories.slice(0, 4).map((memory) => <div key={memory.id}><img src={memory.src} alt={memory.title} /><span>{memory.title}</span></div>)}<strong>{gridTitle}</strong>
          </div>
          <div className="x-filter-row">{['胶片', '晴空', '夜色'].map((theme) => <button key={theme} className={gridTheme === theme ? 'active' : ''} onClick={() => setGridTheme(theme)}>{theme}</button>)}</div>
          {!gridDone && elapsed > 0 && <p className="x-timer">生成中 · {elapsed.toFixed(1)} 秒</p>}
          {gridDone && <p className="x-success-note"><Check size={15} />已生成，用时 {elapsed.toFixed(1)} 秒</p>}
          <button className="primary-button" onClick={generateGrid}><Grid2X2 size={16} />{gridDone ? '重新生成' : '生成四宫格'}</button>
          <ExportActions onExport={async () => { await downloadGrid(memories, gridTheme, gridTitle); notify('四宫格 PNG 已导出') }} onShare={() => sharePage(gridTitle, notify)} />
          <button className="text-button" onClick={() => { localStorage.setItem('liuji-grid', JSON.stringify({ gridTheme, gridTitle })); notify('四宫格已保存到本机') }}><Music2 size={14} />保存当前主题</button>
        </section>
      </div>
    </div>
  )
}
