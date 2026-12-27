import { getAccessToken } from './api-client'
import type { Answer, Archive, Line } from './guide'

export async function askGuide(
  question: string,
  archive: Archive,
  lines: Line[],
  signal: AbortSignal,
  preview: (s: string) => void,
): Promise<Answer> {
  const token = getAccessToken()
  const history = lines.slice(-12).map(({ role, text }) => ({ role, text }))
  const res = await fetch('/api/guide', {
    method: 'POST',
    signal,
    headers: {
      'Content-Type': 'application/json',
      'X-Liuji': 'guide',
      ...(token ? { Authorization: 'Bearer ' + token } : {}),
    },
    body: JSON.stringify({ question, archive, history }),
  })
  if (!res.ok || !res.body) throw Error('service unavailable')
  const stream = res.body.pipeThrough(new TextDecoderStream()).getReader()
  let partial = '',
    pending = ''
  while (true) {
    const { done, value } = await stream.read()
    if (done) break
    pending += value
    const packets = pending.split('\n')
    pending = packets.pop() || ''
    for (const packet of packets) {
      const chunk = JSON.parse(packet)
      if (chunk.error) throw Error('unavailable')
      if (chunk.stage) {
        partial = ''
        preview(chunk.stage + '…')
      }
      if (chunk.delta) {
        partial += chunk.delta
        preview(partial)
      }
      if (chunk.answer) return chunk.answer
    }
  }
  throw Error('unexpected end')
}
