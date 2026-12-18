import { spawn } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import puppeteer from 'puppeteer-core'

const root = process.cwd()
const output = path.join(root, 'verification')
const downloads = path.join(output, 'downloads')
fs.mkdirSync(downloads, { recursive: true })
fs.rmSync(path.join(downloads, '留迹-个人成长档案.html'), { force: true })
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', '--host', '127.0.0.1', '--port', '7100', '--strictPort'], {
  cwd: root,
  stdio: ['ignore', 'pipe', 'pipe'],
})
let serverLog = ''
server.stdout.on('data', (chunk) => { serverLog += chunk.toString() })
server.stderr.on('data', (chunk) => { serverLog += chunk.toString() })
let browser
const results = []
const errors = []

async function clickText(page, selector, text) {
  const clicked = await page.evaluate((sel, label) => {
    const element = [...document.querySelectorAll(sel)].find((item) => item.textContent?.includes(label))
    if (!element) return false
    element.click()
    return true
  }, selector, text)
  if (!clicked) throw new Error(`找不到按钮：${text}`)
}

try {
  let ready = false
  for (let i = 0; i < 60; i += 1) {
    try {
      const response = await fetch('http://127.0.0.1:7100/')
      if (response.ok) { ready = true; break }
    } catch { /* Vite is still starting. */ }
    await sleep(250)
  }
  if (!ready) throw new Error(`开发服务器未启动：${serverLog}`)

  browser = await puppeteer.launch({
    executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    headless: true,
    args: ['--no-sandbox', '--disable-dev-shm-usage'],
  })
  const page = await browser.newPage()
  await page.setViewport({ width: 1440, height: 1000, deviceScaleFactor: 1 })
  page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`))
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(`console: ${message.text()}`)
  })
  await page.goto('http://127.0.0.1:7100/', { waitUntil: 'networkidle2', timeout: 30000 })
  await page.waitForSelector('.capture-card')
  const homeTitle = await page.$eval('h1', (element) => element.textContent)
  if (!homeTitle?.includes('今天')) throw new Error('首页标题未正确显示')
  await page.screenshot({ path: path.join(output, '01-home-desktop.png'), fullPage: true })
  results.push('桌面首页正常显示')

  await clickText(page, '.side-nav button', '成长相册')
  await page.waitForSelector('.memory-grid')
  const initialCards = await page.$$eval('.memory-card', (items) => items.length)
  if (initialCards < 5) throw new Error('示例相册数量不足')
  await page.screenshot({ path: path.join(output, '02-album-desktop.png'), fullPage: true })
  results.push('成长相册与筛选区域正常显示')

  await page.click('.heading-action')
  await page.waitForSelector('.modal-card input[type="file"]')
  await page.$eval('input[type="file"]', (input) => { input.id = 'verification-photo-input' })
  const fileInput = await page.$('#verification-photo-input')
  await fileInput.uploadFile(path.join(root, 'public/images/friends.jpg'))
  await page.waitForSelector('.photo-uploader.has-photo img')
  await page.type('input[placeholder="例如：项目终于有了第一版"]', '自动验证的一次校园记录')
  await page.type('input[placeholder="例如：创新实验室"]', '图书馆二楼')
  await page.type('textarea[placeholder="今天发生了什么？未来的你会想记住什么？"]', '这是用于检查新增记录、照片压缩和本地保存流程的演示随记。')
  await clickText(page, '.record-form .form-submit', '收进成长相册')
  await page.waitForFunction(() => document.body.textContent?.includes('自动验证的一次校园记录'))
  const storedCount = await page.evaluate(() => JSON.parse(localStorage.getItem('liuji-memories') || '[]').length)
  if (storedCount !== initialCards + 1) throw new Error('新增记录未保存到本地存储')
  results.push('照片上传、压缩、新增记录和本地保存正常')

  await clickText(page, '.side-nav button', '目标计划')
  await page.waitForSelector('.goal-card')
  const before = await page.$eval('.goal-card .goal-progress-label strong', (element) => Number.parseInt(element.textContent || '0'))
  await page.click('.goal-card .goal-action')
  await sleep(350)
  const after = await page.$eval('.goal-card .goal-progress-label strong', (element) => Number.parseInt(element.textContent || '0'))
  if (after !== Math.min(100, before + 10)) throw new Error('目标推进按钮未更新进度')
  await page.screenshot({ path: path.join(output, '03-goals-desktop.png'), fullPage: true })
  results.push('目标进度推进正常')

  await clickText(page, '.side-nav button', '智能回顾')
  await page.waitForSelector('.chat-card')
  await clickText(page, '.prompt-chips button', '下周应该怎样安排？')
  await page.waitForFunction(() => document.body.textContent?.includes('当前最接近完成的是'), { timeout: 5000 })
  await page.screenshot({ path: path.join(output, '04-assistant-desktop.png'), fullPage: true })
  results.push('智能助手本地演示回复正常')

  const cdp = await page.createCDPSession()
  await cdp.send('Page.setDownloadBehavior', { behavior: 'allow', downloadPath: downloads })
  await page.click('.archive-card .secondary-button')
  let archiveReady = false
  for (let i = 0; i < 30; i += 1) {
    archiveReady = fs.existsSync(path.join(downloads, '留迹-个人成长档案.html'))
    if (archiveReady) break
    await sleep(200)
  }
  if (!archiveReady) throw new Error('成长档案未成功导出')
  const archiveSize = fs.statSync(path.join(downloads, '留迹-个人成长档案.html')).size
  if (archiveSize < 3000) throw new Error('导出档案内容不完整')
  results.push('成长档案 HTML 导出正常')

  await sleep(2800)
  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 1 })
  await clickText(page, '.mobile-nav button', '今日留迹')
  await sleep(450)
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)
  if (overflow) throw new Error('手机首页存在横向溢出')
  await page.screenshot({ path: path.join(output, '05-home-mobile.png'), fullPage: true })
  results.push('手机首页布局正常，无横向溢出')

  const report = { ok: errors.length === 0, results, errors, screenshots: fs.readdirSync(output).filter((file) => file.endsWith('.png')), archiveSize }
  fs.writeFileSync(path.join(output, 'verification-report.json'), JSON.stringify(report, null, 2))
  console.log(JSON.stringify(report, null, 2))
  if (errors.length) process.exitCode = 1
} catch (error) {
  console.error(error)
  process.exitCode = 1
} finally {
  if (browser) await browser.close()
  server.kill()
  await sleep(300)
}
