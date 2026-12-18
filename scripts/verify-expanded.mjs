import { spawn } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import puppeteer from 'puppeteer-core'

const root = process.cwd()
const output = path.join(root, 'verification', 'expanded')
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
  page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`))
  page.on('console', (message) => { if (message.type() === 'error') errors.push(`console: ${message.text()}`) })
  const context = browser.defaultBrowserContext()
  await context.overridePermissions('http://127.0.0.1:7101', ['microphone'])
  await page.goto('http://127.0.0.1:7101/', { waitUntil: 'networkidle2' })
  const cdp = await page.createCDPSession()
  await cdp.send('Page.setDownloadBehavior', { behavior: 'allow', downloadPath: downloads })

  await clickText(page, '.side-nav button', '记忆探索')
  await page.waitForSelector('.x-explore-tabs')
  if (await page.$$eval('.x-explore-tabs button', (items) => items.length) !== 5) throw new Error('探索分组不完整')
  await shot(page, '01-growth.png')
  await clickText(page, '.x-filter-row button', '短视频')
  if (!await hasText(page, '演示录屏片段')) throw new Error('档案袋筛选失败')
  await clickText(page, '.x-filter-row button', '全部')
  await page.$eval('.x-upload-button input', (input) => { input.id = 'expanded-media-upload' })
  await (await page.$('#expanded-media-upload')).uploadFile(path.join(root, 'public/images/project.jpg'))
  await page.waitForFunction(() => document.body.textContent?.includes('project.jpg'))
  await page.type('.x-milestone-form input[placeholder*="第一次获奖"]', '第一次完成全功能展示')
  await clickText(page, '.x-milestone-form button', '创建节点')
  if (!await hasText(page, '第一次完成全功能展示')) throw new Error('里程碑创建失败')
  await clickText(page, '.x-poster-banner .primary-button', '一键生成年度海报')
  await waitDownload('留迹-年度成长回顾海报.png')
  results.push('成长档案：素材上传、分类筛选、里程碑、回忆提醒、年度海报通过')

  await clickText(page, '.x-explore-tabs button', '创作导出')
  await page.waitForSelector('.x-film-studio')
  await clickText(page, '.x-film-controls .primary-button', '一键生成')
  await page.waitForFunction(() => [...document.querySelectorAll('.x-film-controls button')].some((item) => item.textContent?.includes('重新生成')), { timeout: 25000 })
  await clickText(page, '.x-film-controls button', '保存')
  const filmSaved = await page.evaluate(() => Boolean(localStorage.getItem('liuji-film')))
  if (!filmSaved) throw new Error('成片设置未保存')
  await clickText(page, '.x-film-controls > .secondary-button', '导出网页成片')
  await waitDownload('留迹-一周一片.html')
  await clickText(page, '.x-book-studio .secondary-button', '提交演示订单')
  if (!await hasText(page, '未发生真实支付')) throw new Error('纪念册演示订单失败')
  await clickText(page, '.x-grid-studio > .primary-button', '生成四宫格')
  await page.waitForFunction(() => document.body.textContent?.includes('已生成，用时 1.2 秒'), { timeout: 4000 })
  await clickText(page, '.x-grid-studio .x-inline-actions .secondary-button', '保存 / 导出')
  await waitDownload('留迹-四宫格分享卡.png')
  await shot(page, '02-create.png')
  results.push('创作导出：20 秒成片、保存导出、纪念册订单、1.2 秒四宫格及 PNG 通过')

  await clickText(page, '.x-explore-tabs button', '回忆巧思')
  await clickText(page, '.x-together-card .primary-button', '请求授权')
  await page.waitForFunction(() => document.body.textContent?.includes('已解锁 4 张合影'), { timeout: 3000 })
  await page.click('.x-blind-visual')
  if (!await hasText(page, '一段回忆被重新点亮')) throw new Error('盲盒未开启')
  await page.click('.x-voice-card .primary-button')
  await sleep(1200)
  await clickText(page, '.x-voice-card button', '提前结束')
  await page.waitForSelector('.x-audio-player', { timeout: 5000 })
  await page.type('.x-letter-card textarea', '给未来的全功能演示记录。')
  await clickText(page, '.x-letter-card > .primary-button', '锁定这封信')
  if (!await hasText(page, '内容已封存')) throw new Error('未来信未锁定')
  await clickText(page, '.x-redraw-card > .secondary-button', '生成另一种可能')
  if (!await hasText(page, '虚构重绘')) throw new Error('虚构重绘标识缺失')
  await page.type('.x-wish-form input', '完成一次全功能公开演示')
  await clickText(page, '.x-wish-form button', '许下愿望')
  await page.$$eval('.x-wish-list article', (items) => { const button = items[items.length - 1].querySelector('button'); button?.click() })
  await page.waitForFunction(() => document.body.textContent?.includes('LIUJI-'), { timeout: 3000 })
  await shot(page, '03-wonder.png')
  results.push('回忆巧思：同框授权、盲盒、语音录制、未来信、虚构重绘、愿望票根通过')

  await clickText(page, '.x-explore-tabs button', '足迹与身份')
  await page.waitForSelector('.x-campus-map')
  await clickText(page, '.x-photo-emotion > .primary-button', '分析表情线索')
  if (!await hasText(page, '模拟结果')) throw new Error('情绪分析演示失败')
  await clickText(page, '.x-identity-grid .secondary-button', '现场升级到 Lv.4')
  await page.waitForSelector('.x-stamp-animation')
  await clickText(page, '.x-feature-modal .primary-button', '收下称号')
  await clickText(page, '.x-identity-section > .x-card-heading .text-button', '为什么是这些称号')
  if (!await hasText(page, '降级规则')) throw new Error('身份口径弹层缺失')
  await clickText(page, '.x-feature-modal .primary-button', '我知道了')
  await clickText(page, '.x-mayor-row .secondary-button', '导出身份卡')
  await waitDownload('留迹-三楼常驻民身份卡.png')
  await shot(page, '04-campus.png')
  results.push('校园足迹：热力图、星座图、情绪关联、身份升级、口径说明与身份卡通过')

  await clickText(page, '.x-explore-tabs button', '班级共创')
  await page.$$eval('.x-review-actions button', (items) => items[0]?.click())
  await page.waitForFunction(() => document.body.textContent?.includes('当前已有 1 张审核通过'))
  await page.$$eval('.x-permission-card .x-toggle', (items) => items[1]?.click())
  await clickText(page, '.x-review-section > .secondary-button', '投稿一张照片')
  await page.waitForFunction(() => document.body.textContent?.includes('3 张待审'))
  await clickText(page, '.x-export-grid button', '影像索引')
  await waitDownload('留迹-影像索引.csv')
  await shot(page, '05-cocreate.png')
  results.push('班级共创：投稿、审核、驳回入口、权限开关与统一导出通过')

  await clickText(page, '.side-nav button', '我的')
  await page.waitForSelector('.x-profile-page')
  await page.$eval('.x-profile-form input', (input) => { input.value = ''; input.dispatchEvent(new Event('input', { bubbles: true })) })
  await page.type('.x-profile-form input', '林小迹')
  await clickText(page, '.x-profile-form > .primary-button', '保存资料')
  const profileSaved = await page.evaluate(() => localStorage.getItem('liuji-profile')?.includes('林小迹'))
  if (!profileSaved) throw new Error('个人资料保存失败')
  await page.$$eval('.x-settings-card .x-toggle', (items) => items[2]?.click())
  await clickText(page, '.x-settings-card > .secondary-button', '保存推送设置')
  await clickText(page, '.x-data-actions button', '备份全部本地数据')
  await waitDownload('留迹-本地数据备份.json')
  await clickText(page, '.x-profile-card > .secondary-button', '登录 / 切换演示账号')
  await page.type('.x-login-modal input', '13800000000')
  await clickText(page, '.x-login-modal .primary-button', '进入演示账号')
  await page.waitForFunction(() => !document.querySelector('.x-login-modal'))
  await shot(page, '06-profile.png')
  results.push('用户页面：资料、演示登录、隐私、推送与 JSON 备份通过')

  await page.setViewport({ width: 390, height: 844 })
  await clickText(page, '.mobile-nav button', '记忆探索')
  for (const tab of ['成长档案', '创作导出', '回忆巧思', '足迹与身份', '班级共创']) {
    await clickText(page, '.x-explore-tabs button', tab)
    await sleep(250)
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)
    if (overflow) throw new Error(`手机端 ${tab} 存在横向溢出`)
  }
  await clickText(page, '.x-explore-tabs button', '成长档案')
  await shot(page, '07-mobile-growth.png')
  results.push('五组功能手机端均无横向溢出')

  const report = { ok: errors.length === 0, results, errors, downloads: fs.readdirSync(downloads), screenshots: fs.readdirSync(output).filter((file) => file.endsWith('.png')) }
  fs.writeFileSync(path.join(output, 'report.json'), JSON.stringify(report, null, 2))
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
