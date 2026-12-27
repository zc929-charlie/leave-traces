import { readScoped, writeScoped } from './storage-scope'

const key = 'campus-sharing-v1'
export type Sharing = { consent: boolean; blur: boolean; scopes: Record<string, boolean> }
export function readSharing(): Sharing {
  const initial = { gate: false, library: true, classroom: false, dorm: false, gym: true, lab: false }
  const raw = readScoped(key)
  if (raw === null) return { consent: true, blur: true, scopes: initial }
  try {
    const data = JSON.parse(raw)
    if (data && data.scopes && typeof data.scopes === 'object') {
      return {
        consent: data.consent === true,
        blur: data.blur !== false,
        scopes: Object.fromEntries(Object.keys(initial).map((name) => [name, data.scopes[name] === true])),
      }
    }
  } catch {
    /* 无效设置不自动恢复授权 */
  }
  return { consent: false, blur: true, scopes: {} }
}
export const writeSharing = (value: Sharing) => writeScoped(key, JSON.stringify(value))
