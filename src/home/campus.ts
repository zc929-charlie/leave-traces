import { readScoped } from '../lib/storage-scope'
export type Place = {
  id: string
  name: string
  x: number
  y: number
  match: string[]
  description: string
  custom?: boolean
}
const locations: [string, string, number, number, string[]][] = [
  ['gym', '体育馆', 15, 28, ['体育', '球场', '操场']],
  ['library', '图文信息中心', 49, 26, ['图书馆', '研讨间']],
  ['lab', '实验楼', 83, 28, ['实验室', '创新实验室']],
  ['path', '林荫道', 16, 62, ['林荫']],
  ['lake', '三鉴湖', 50, 63, ['三鉴湖']],
  ['hall', '艺术会堂', 84, 61, ['报告厅', '会堂']],
  ['dorm', '学生宿舍', 14, 91, ['宿舍', '寝室']],
  ['square', '中心广场', 50, 92, ['广场', '校门']],
  ['canteen', '食堂', 86, 91, ['餐厅', '食堂']],
]
export const places: Place[] = locations.map(([id, name, x, y, words]) => ({
  id,
  name,
  x,
  y,
  match: [name, ...words],
  description: '',
}))
function stored<T>(key: string, otherwise: T): T {
  try {
    return JSON.parse(readScoped(key) || 'null') ?? otherwise
  } catch {
    return otherwise
  }
}
export function campusPlaces() {
  const hidden = stored<string[]>('map-hidden', [])
  const names = stored<Record<string, string>>('map-names', {})
  const raw = readScoped('map-bg') || ''
  const background = /^data:image\/(jpeg|png|webp);base64,/.test(raw) ? raw : ''
  const local = stored<Place[]>('map-places', [])
  const custom = Array.isArray(local)
    ? local
        .filter((p) => typeof p?.name === 'string' && Number.isFinite(p.x) && Number.isFinite(p.y))
        .map((p) => ({ ...p, custom: true, match: [p.name] }))
    : []
  const all = [
    ...custom,
    ...places
      .filter((p) => !Array.isArray(hidden) || !hidden.includes(p.id))
      .map((p) => ({ ...p, name: typeof names[p.id] === 'string' ? names[p.id] : p.name })),
  ]
  function locate(name: string) {
    if (!name) return
    return (
      all.find((p) => p.name === name) ||
      all.find((p) => [p.name, ...p.match].some((w) => w && name.includes(w)))
    )
  }
  return { places: all, background, locate }
}
