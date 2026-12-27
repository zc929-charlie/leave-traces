import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { input, guide } from './guide.mjs'

test('Pi calls local tools using an isolated model stub; no photos or unrelated notes in requests', async () => {
  const seen = []
  const server = createServer(async (req, res) => {
    let body = ''
    for await (const chunk of req) body += chunk
    seen.push(JSON.parse(body))
    const n = seen.length
    const data =
      n === 1 ? ['search_records', { query: '实验楼' }] : ['draft_share', { id: 'r9', text: '小车调试' }]
    const delta =
      n <= 2
        ? {
            role: 'assistant',
            tool_calls: [
              {
                index: 0,
                id: 'call' + n,
                type: 'function',
                function: { name: data[0], arguments: JSON.stringify(data[1]) },
              },
            ],
          }
        : { role: 'assistant', content: '已准备好草稿。' }
    res.writeHead(200, { 'Content-Type': 'text/event-stream' })
    for (const [d, finish_reason] of [
      [delta, null],
      [{}, n <= 2 ? 'tool_calls' : 'stop'],
    ]) {
      res.write(
        'data: ' +
          JSON.stringify({
            id: 'mock',
            object: 'chat.completion.chunk',
            model: 'mock',
            created: 1,
            choices: [{ index: 0, delta: d, finish_reason }],
          }) +
          '\n\n',
      )
    }
    res.end('data: [DONE]\n\n')
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  try {
    const item = {
      id: 'r9',
      date: '2026-01-01',
      title: '小车',
      location: '实验楼',
      tag: '项目',
      mood: '',
      note: '左偏',
      src: 'secret_image',
    }
    const events = []
    const answer = await guide(
      input.parse({
        history: [],
        question: '为小车照片准备投稿',
        archive: {
          today: '2026-12-25',
          facts: [],
          plans: [],
          records: [item, { ...item, id: 'r2', location: '宿舍', note: 'unrelated' }],
        },
      }),
      { baseURL: 'http://127.0.0.1:' + server.address().port, model: 'mock', apiKey: 'test-only' },
      (v) => events.push(v),
      AbortSignal.timeout(10000),
    )
    assert.equal(seen.length, 3)
    assert.equal(answer.action.kind, 'share')
    assert.deepEqual(answer.ids, ['r9'])
    assert.equal(answer.text, '已准备好草稿。')
    assert.ok(events.some((e) => e.delta))
    assert.doesNotMatch(JSON.stringify(seen), /secret_image|unrelated/)
    assert.match(JSON.stringify(seen[1]), /左偏/)
    assert.ok(seen[0].tools.length >= 7)
  } finally {
    server.close()
  }
})
