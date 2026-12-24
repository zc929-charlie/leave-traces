import { spawn } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import puppeteer from 'puppeteer-core'

const root = process.cwd()
const output = path.join(root, 'verification', 'campus')
const downloads = path.join(output, 'downloads')
fs.mkdirSync(downloads, { recursive: true })
for (const file of fs.readdirSync(downloads)) fs.rmSync(path.join(downloads, file), { force: true })
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', '--host', '127.0.0.1', '--port', '7101', '--strictPort'], { cwd: root, stdio: ['ignore', 'pipe', 'pipe'] })
let serverLog = ''
server.stdout.on('data', (chunk) => { serverLog += chunk.toString() })
server.stderr.on('data', (chunk) => { serverLog += chunk.toString() })
let browser
const results = []
const errors = []

async function clickText(page, selector, text) {
  const clicked = await page.evaluate((sel, label) => {
    const element = [...document.querySelectorAll(sel)].find((item) => item.textContent?.trim().includes(label) && !item.disabled)
    if (!element) return false
    element.click()
    return true
  }, selector, text)
  if (!clicked) throw new Error(`找不到可点击元素：${selector} / ${text}`)
}
async function hasText(page, text) {
  return page.evaluate((value) => document.body.textContent?.includes(value), text)
}
async function waitDownload(filename, timeout = 10000) {
  const target = path.join(downloads, filename)
  for (let i = 0; i < timeout / 200; i += 1) {
    if (fs.existsSync(target) && fs.statSync(target).size > 100) return fs.statSync(target).size
    await sleep(200)
  }
  throw new Error(`下载未出现：${filename}`)
}
async function shot(page, name) {
  await page.screenshot({ path: path.join(output, name), fullPage: true })
}
async function openExploreTab(page, label) {
  await clickText(page, '.x-explore-tabs button', label)
  await sleep(180)
}

try {
  let ready = false
  for (let i = 0; i < 60; i += 1) {
    try { const response = await fetch('http://127.0.0.1:7101/'); if (response.ok) { ready = true; break } } catch { /* starting */ }
    await sleep(250)
  }
  if (!ready) throw new Error(serverLog)
  browser = await puppeteer.launch({ executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', headless: true, args: ['--no-sandbox', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] })
  const page = await browser.newPage()
  await page.setViewport({ width: 1440, height: 1000 })
  await page.evaluateOnNewDocument(() => localStorage.clear())
  page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`))
  page.on('console', (message) => { if (message.type() === 'error') errors.push(`console: ${message.text()}`) })
  const context = browser.defaultBrowserContext()
  await context.overridePermissions('http://127.0.0.1:7101', ['microphone'])
  await page.goto('http://127.0.0.1:7101/', { waitUntil: 'networkidle2' })
  const cdp = await page.createCDPSession()
  await cdp.send('Page.setDownloadBehavior', { behavior: 'allow', downloadPath: downloads })

  if (!await hasText(page, '让校园设备留下的，不只是通行记录')) throw new Error('首页新定位缺失')
  await shot(page, '00-home.png')
  await clickText(page, '.side-nav button', '记忆探索')
  await page.waitForSelector('.x-photo-inbox')
  if (await page.$$eval('.x-explore-tabs button', (items) => items.length) !== 6) throw new Error('六个探索分组不完整')
  if (await page.$$eval('.x-device-list > article', (items) => items.length) !== 6) throw new Error('校园地点设备列表不完整')
  await page.click('.x-consent-card .x-toggle')
  await page.waitForFunction(() => document.body.textContent?.includes('校园影像共享已暂停'))
  await page.click('.x-consent-card .x-toggle')
  await page.waitForSelector('.x-candidate-grid')
  await clickText(page, '.x-candidate-grid .primary-button', '收进相册')
  await page.waitForFunction(() => JSON.parse(localStorage.getItem('liuji-memories') || '[]').some((item) => item.source === '校园授权设备'))
  await clickText(page, '.x-photo-inbox .x-filter-row button', '已收藏')
  if (!await hasText(page, '在图书馆的一次专注讨论')) throw new Error('授权照片未进入已收藏')
  await clickText(page, '.x-access-request .secondary-button', '导出接入需求单')
  await waitDownload('留迹-图书馆影像接入需求单.txt')
  await clickText(page, '.x-photo-inbox .x-filter-row button', '待确认')
  await shot(page, '01-sources.png')
  results.push('影像接入：地点授权、共享暂停、本人确认、相册写入、接入需求单通过')

  await openExploreTab(page, '成长档案')
  await clickText(page, '.x-filter-row button', '短视频')
  if (!await hasText(page, '演示录屏片段')) throw new Error('档案袋筛选失败')
  await clickText(page, '.x-filter-row button', '全部')
  await page.type('.x-milestone-form input[placeholder*="第一次获奖"]', '第一次完成校园影像展示')
  await clickText(page, '.x-milestone-form button', '创建节点')
  if (!await hasText(page, '第一次完成校园影像展示')) throw new Error('里程碑创建失败')
  await clickText(page, '.x-poster-banner .primary-button', '一键生成年度海报')
  await waitDownload('留迹-年度成长回顾海报.png')
  results.push('成长档案：分类筛选、里程碑与年度海报通过')

  await openExploreTab(page, '创作导出')
  await clickText(page, '.x-film-controls .primary-button', '一键生成')
  await page.waitForFunction(() => [...document.querySelectorAll('.x-film-controls button')].some((item) => item.textContent?.includes('重新生成')), { timeout: 25000 })
  await clickText(page, '.x-film-controls > .secondary-button', '导出网页成片')
  await waitDownload('留迹-一周一片.html')
  await clickText(page, '.x-grid-studio > .primary-button', '生成四宫格')
  await page.waitForFunction(() => document.body.textContent?.includes('已生成，用时 1.2 秒'), { timeout: 4000 })
  await clickText(page, '.x-grid-studio .x-inline-actions .secondary-button', '保存 / 导出')
  await waitDownload('留迹-四宫格分享卡.png')
  results.push('创作导出：20 秒成片、四宫格与图片导出通过')

  await openExploreTab(page, '回忆巧思')
  await clickText(page, '.x-together-card .primary-button', '请求授权')
  await page.waitForFunction(() => document.body.textContent?.includes('已解锁 4 张合影'), { timeout: 3000 })
  await page.click('.x-blind-visual')
  await page.click('.x-voice-card .primary-button')
  await sleep(1000)
  await clickText(page, '.x-voice-card button', '提前结束')
  await page.waitForSelector('.x-audio-player', { timeout: 5000 })
  await page.type('.x-letter-card textarea', '给未来的校园影像展示记录。')
  await clickText(page, '.x-letter-card > .primary-button', '锁定这封信')
  await page.type('.x-wish-form input', '完成一次校园地图公开演示')
  await clickText(page, '.x-wish-form button', '许下愿望')
  await page.$$eval('.x-wish-list article', (items) => { items[items.length - 1].querySelector('button')?.click() })
  await page.waitForFunction(() => document.body.textContent?.includes('LIUJI-'), { timeout: 3000 })
  results.push('回忆巧思：授权、盲盒、真实录音、未来信与愿望票根通过')

  await openExploreTab(page, '足迹与身份')
  await page.waitForSelector('.x-campus-map-interactive')
  if (await page.$$eval('.x-campus-map-interactive > button', (items) => items.length) !== 8) throw new Error('校园地图地点不完整')
  await clickText(page, '.x-campus-map-interactive > button', '学生宿舍')
  if (!await hasText(page, '学生宿舍还没有回忆')) throw new Error('空白地点状态缺失')
  await clickText(page, '.x-place-empty .primary-button', '留下第一段回忆')
  await page.waitForSelector('.record-form')
  const locationValue = await page.$eval('.record-form input[placeholder="例如：创新实验室"]', (input) => input.value)
  if (locationValue !== '学生宿舍') throw new Error(`地点未带入记录表单：${locationValue}`)
  await page.$eval('.photo-uploader input', (input) => { input.id = 'campus-memory-upload' })
  await (await page.$('#campus-memory-upload')).uploadFile(path.join(root, 'public/images/project.jpg'))
  await page.type('.record-form input[placeholder*="项目终于"]', '宿舍里的第一段留迹')
  await clickText(page, '.record-form .form-submit', '收进成长相册')
  await page.waitForFunction(() => document.body.textContent?.includes('宿舍里的第一段留迹'))
  await clickText(page, '.side-nav button', '记忆探索')
  await openExploreTab(page, '足迹与身份')
  await clickText(page, '.x-campus-map-interactive > button', '学生宿舍')
  if (!await hasText(page, '宿舍里的第一段留迹')) throw new Error('补记后地图未点亮')
  await clickText(page, '.x-campus-map-interactive > button', '图书馆')
  if (!await hasText(page, '在图书馆的一次专注讨论')) throw new Error('授权设备照片未聚合到图书馆')
  await clickText(page, '.x-people-list > button', '许同学')
  await clickText(page, '.x-person-locked .primary-button', '请求共同回忆授权')
  await page.waitForSelector('.x-person-story-content', { timeout: 4000 })
  await clickText(page, '.x-person-story-content .secondary-button', '导出我们的共同时间轴')
  await waitDownload('留迹-与许同学的共同经历.txt')
  await clickText(page, '.x-photo-emotion > .primary-button', '分析表情线索')
  if (!await hasText(page, '模拟结果')) throw new Error('情绪分析演示标识缺失')
  await clickText(page, '.x-identity-grid .secondary-button', '现场升级到 Lv.4')
  await page.waitForSelector('.x-stamp-animation')
  await clickText(page, '.x-feature-modal .primary-button', '收下称号')
  await clickText(page, '.x-mayor-row .secondary-button', '导出身份卡')
  await waitDownload('留迹-三楼常驻民身份卡.png')
  await shot(page, '04-campus.png')
  results.push('校园地图：地点聚合、空白补记、点亮联动、人物授权与时间轴导出通过')

  await openExploreTab(page, '班级共创')
  await page.$$eval('.x-review-actions button', (items) => items[0]?.click())
  await page.waitForFunction(() => document.body.textContent?.includes('当前已有 1 张审核通过'))
  await clickText(page, '.x-review-section > .secondary-button', '投稿一张照片')
  await clickText(page, '.x-export-grid button', '影像索引')
  await waitDownload('留迹-影像索引.csv')
  results.push('班级共创：投稿、审核与统一导出通过')

  await clickText(page, '.side-nav button', '我的')
  await page.waitForSelector('.x-profile-page')
  await page.type('.x-profile-form input', '林小迹')
  await clickText(page, '.x-profile-form > .primary-button', '保存资料')
  await clickText(page, '.x-data-actions button', '备份全部本地数据')
  await waitDownload('留迹-本地数据备份.json')
  await clickText(page, '.x-profile-card > .secondary-button', '登录 / 切换演示账号')
  await page.type('.x-login-modal input', '13800000000')
  await clickText(page, '.x-login-modal .primary-button', '进入演示账号')
  await page.waitForFunction(() => !document.querySelector('.x-login-modal'))
  results.push('个人中心：资料、隐私、演示登录与 JSON 备份通过')

  await page.setViewport({ width: 390, height: 844 })
  await clickText(page, '.mobile-nav button', '记忆探索')
  for (const tab of ['影像接入', '成长档案', '创作导出', '回忆巧思', '足迹与身份', '班级共创']) {
    await openExploreTab(page, tab)
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)
    if (overflow) throw new Error(`手机端 ${tab} 存在横向溢出`)
    if (tab === '影像接入') await shot(page, '07-mobile-sources.png')
    if (tab === '足迹与身份') await shot(page, '08-mobile-campus.png')
  }
  await clickText(page, '.mobile-nav button', '今日留迹')
  if (await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)) throw new Error('手机端首页存在横向溢出')
  await shot(page, '09-mobile-home.png')
  results.push('首页及六组功能手机端均无横向溢出')

  const report = { ok: errors.length === 0, results, errors, downloads: fs.readdirSync(downloads), screenshots: fs.readdirSync(output).filter((file) => file.endsWith('.png') && file !== 'failure.png') }
  fs.writeFileSync(path.join(output, 'report.json'), JSON.stringify(report, null, 2))
  console.log(JSON.stringify(report, null, 2))
  if (errors.length) process.exitCode = 1
} catch (error) {
  console.error(error)
  if (browser) {
    try { const pages = await browser.pages(); if (pages[0]) await shot(pages[0], 'failure.png') } catch { /* ignore screenshot failure */ }
  }
  fs.writeFileSync(path.join(output, 'failure.txt'), String(error.stack || error))
  process.exitCode = 1
} finally {
  if (browser) await browser.close()
  server.kill()
  await sleep(300)
}
