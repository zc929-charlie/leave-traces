// 【新增文件 · 评审包 01-pages.patch 引入 · 2026-12-22 合入】
// 样图基础路径、相对日期、近 7 天统计的共用小工具。
import { toLocalDateInput } from './types'

// 只转换本站自带的五张样图。保留远端、鉴权、上传与 data URL。
export function demoImage(url: string, base = import.meta.env.BASE_URL) {
  return /^\/images\/(study|friends|library|project|sport)\.jpg$/.test(url)
    ? base.replace(/\/?$/, '/') + url.slice(1) : url
}
export function localDay(offset = 0, now = new Date()) {
  return toLocalDateInput(new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset, 12).toISOString())
}
export function recentCounts(items: {date:string}[], now = new Date()) {
  return Array.from({length:7}, (_, i) => {
    const date = localDay(i - 6, now)
    return {date, day:date.slice(5).replace('-', '/'), label:'周'+'日一二三四五六'[new Date(date+'T12:00:00').getDay()], count:items.filter(x=>x.date===date).length}
  })
}
