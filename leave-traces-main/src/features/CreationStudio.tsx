import { useEffect, useMemo, useState } from 'react'
import { BookOpen, Check, Clapperboard, Download, Film, Grid2X2, Music2, PackageCheck, Play, Printer, RefreshCw, Save, ShoppingBag, Sparkles } from 'lucide-react'
import { DemoTag, ExportActions, FeatureIntro, downloadGrid, downloadText, sharePage } from './shared'
import type { Memory, Notify } from './shared'

export default function CreationStudio({ memories, notify }: { memories: Memory[]; notify: Notify }) {
  const [filmTitle, setFilmTitle] = useState('这一周，我们在认真生活')
  const [cover, setCover] = useState(0)
  const [music, setMusic] = useState('晚风与钢琴')
  const [generating, setGenerating] = useState(false)
  const [progress, setProgress] = useState(0)
  const [filmDone, setFilmDone] = useState(false)
  const [pages, setPages] = useState(24)
  const [spec, setSpec] = useState('A5 精装')
  const [ordered, setOrdered] = useState(false)
  const [gridTheme, setGridTheme] = useState('胶片')
  const [gridTitle, setGridTitle] = useState('我们的校园四时')
  const [gridDone, setGridDone] = useState(false)
  const [elapsed, setElapsed] = useState(0)

  useEffect(() => {
    if (!generating) return
    const timer = window.setInterval(() => {
      setProgress((value) => {
        if (value >= 100) {
          window.clearInterval(timer)
          setGenerating(false)
          setFilmDone(true)
          return 100
        }
        return value + 1
      })
    }, 200)
    return () => window.clearInterval(timer)
  }, [generating])

  const price = useMemo(() => Math.round((spec === 'A5 精装' ? 69 : 49) + Math.max(0, pages - 20) * 1.5), [pages, spec])
  const delivery = useMemo(() => {
    const date = new Date()
    date.setDate(date.getDate() + 7)
    return date.toLocaleDateString('zh-CN')
  }, [ordered])

  function generateFilm() {
    setProgress(0)
    setFilmDone(false)
    setGenerating(true)
  }

  function exportFilm() {
    const images = memories.slice(0, 4).map((memory) => `${window.location.origin}${memory.src}`)
    const html = `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><title>${filmTitle}</title><style>body{margin:0;background:#20342b;color:white;font-family:serif;display:grid;place-items:center;min-height:100vh}.film{width:min(900px,100%);aspect-ratio:16/9;position:relative;overflow:hidden}img{position:absolute;width:100%;height:100%;object-fit:cover;opacity:0;animation:show 20s infinite}img:nth-child(2){animation-delay:5s}img:nth-child(3){animation-delay:10s}img:nth-child(4){animation-delay:15s}@keyframes show{0%,5%{opacity:0}10%,25%{opacity:1}30%,100%{opacity:0}}h1{position:absolute;z-index:2;bottom:35px;left:40px;text-shadow:0 2px 15px #000;font-size:38px}small{position:absolute;z-index:2;top:25px;left:40px} </style><div class="film">${images.map((src) => `<img src="${src}">`).join('')}<small>留迹 · 一周一片 · 配乐设定：${music}</small><h1>${filmTitle}</h1></div></html>`
    downloadText('留迹-一周一片.html', html)
    notify('网页成片已导出，可用浏览器播放')
  }

  function printBook() {
    const win = window.open('', '_blank')
    if (!win) { notify('浏览器阻止了打印窗口，请允许弹出窗口'); return }
    win.document.write(`<html><head><title>留迹学期纪念册</title><style>body{font-family:serif;color:#304d3f;margin:40px}section{page-break-after:always;text-align:center}img{max-width:90%;max-height:65vh;object-fit:cover}h1{margin-top:15vh;font-size:44px}p{color:#78867d}</style></head><body><section><h1>我的学期纪念册</h1><p>留迹 · 2026 秋季学期</p></section>${memories.slice(0, Math.min(pages - 2, 8)).map((memory) => `<section><img src="${window.location.origin}${memory.src}"><h2>${memory.title}</h2><p>${memory.date} · ${memory.location}</p><p>${memory.note}</p></section>`).join('')}</body></html>`)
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
        <div className="x-card-heading"><div><Clapperboard size={21} /><h3>一周一片</h3></div><DemoTag>20 秒网页成片</DemoTag></div>
        <div className="x-film-layout">
          <div className={`x-film-preview ${filmDone ? 'playing' : ''}`}>
            <img className="x-film-base" src={memories[cover]?.src} alt="当前成片封面" />
            {memories.slice(0, 4).map((memory, index) => <img className="x-film-frame" key={memory.id} src={memory.src} alt="" style={{ animationDelay: `${index * 1.5}s` }} />)}
            <div className="x-film-shade" /><span><Film size={15} />00:20 · {music}</span><h3>{filmTitle}</h3>{!filmDone && !generating && <button className="x-play-button" onClick={generateFilm}><Play size={25} /></button>}
            {generating && <div className="x-generation-progress"><strong>{progress}%</strong><span>正在挑选片段、匹配封面与节奏…</span><div><i style={{ width: `${progress}%` }} /></div></div>}
          </div>
          <div className="x-film-controls"><label>成片标题<input value={filmTitle} onChange={(event) => setFilmTitle(event.target.value)} /></label><label>封面照片<select value={cover} onChange={(event) => setCover(Number(event.target.value))}>{memories.slice(0, 4).map((memory, index) => <option key={memory.id} value={index}>{memory.title}</option>)}</select></label><label>配乐<select value={music} onChange={(event) => setMusic(event.target.value)}><option>晚风与钢琴</option><option>晴天吉他</option><option>轻快电子</option><option>无配乐</option></select></label><div className="x-inline-actions"><button className="primary-button" disabled={generating} onClick={generateFilm}>{filmDone ? <RefreshCw size={16} /> : <Sparkles size={16} />}{generating ? '生成中' : filmDone ? '重新生成' : '一键生成'}</button><button className="secondary-button" disabled={!filmDone} onClick={() => { localStorage.setItem('liuji-film', JSON.stringify({ filmTitle, cover, music })); notify('成片设置已保存') }}><Save size={16} />保存</button></div><button className="secondary-button" disabled={!filmDone} onClick={exportFilm}><Download size={16} />导出网页成片</button><button className="text-button" disabled={!filmDone} onClick={() => sharePage(filmTitle, notify)}>分享这片刻</button></div>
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
