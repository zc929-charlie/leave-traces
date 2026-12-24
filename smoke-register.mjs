import fs from 'node:fs'
import { JSDOM } from 'jsdom'

const html = fs.readFileSync('dist-standalone/index.html', 'utf8')
const js = fs.readFileSync('dist-standalone/' + html.match(/src="([^"]+\.js)"/)[1].replace('./', ''), 'utf8')
const dom = new JSDOM(html, {
  url: 'file:///D:/projects/leave-traces-main/双击打开网站/index.html',
  runScripts: 'outside-only',
  pretendToBeVisual: true,
})
const w = dom.window
w.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} }
w.matchMedia = () => ({ matches: false, media: '', addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {}, onchange: null })
w.scrollTo = () => {}
w.fetch = () => Promise.reject(new Error('offline'))
const map = new Map()
Object.defineProperty(w, 'localStorage', {
  value: {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
    clear: () => map.clear(),
    key: (i) => [...map.keys()][i] ?? null,
    get length() { return map.size },
  },
  configurable: true,
})
w.eval(js)

const wait = (ms) => new Promise((r) => setTimeout(r, ms))
await wait(600)
const doc = w.document
const click = (el) => {
  if (!el) throw new Error('要点击的元素不存在')
  el.dispatchEvent(new w.MouseEvent('click', { bubbles: true }))
}
const setValue = (input, value) => {
  const setter = Object.getOwnPropertyDescriptor(w.HTMLInputElement.prototype, 'value').set
  setter.call(input, value)
  input.dispatchEvent(new w.Event('input', { bubbles: true }))
}
const button = (label) => [...doc.querySelectorAll('button')].find((b) => b.textContent.includes(label))

click(button('注册新账号'))
await wait(200)
const inputs = [...doc.querySelectorAll('.auth-fields input')]
setValue(inputs[0], '19859207482')
setValue(inputs[1], 'abc12345')
setValue(inputs[2], 'abc12345')
setValue(inputs[3], '李梦')
click(doc.querySelector('.auth-local-toggle input'))
await wait(150)
console.log('BUTTONS', [...doc.querySelectorAll('button')].map((b) => b.textContent.trim()).slice(-3).join(' | '))
click(button('本机注册并进入'))
await wait(1800)
const text = doc.body.textContent.replace(/\s+/g, ' ')
console.log('ERROR_TEXT', doc.querySelector('.auth-error')?.textContent ?? 'none')
console.log('AFTER_REGISTER', text.slice(0, 140))
console.log('STORED_SCOPE', [...map.keys()].filter((k) => k.includes('acct-')).length, 'keys')
