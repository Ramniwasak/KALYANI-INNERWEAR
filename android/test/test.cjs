// Uses the app on the emulator as a person does: link, login, every page on every size, Excel, print, WhatsApp, update.
const { _android } = require('playwright')
const { execFileSync } = require('child_process')
const { createHash } = require('crypto')
const fs = require('fs')
const assert = require('assert')
const OUT = process.env.OUT, PKG = 'com.kalyani.production', INDEX = 'frontend/dist/index.html'
const sleep = ms => new Promise(r => setTimeout(r, ms))
const adb = (...a) => execFileSync('adb', a, { encoding: 'utf8', maxBuffer: 1e8 })
const sh = s => adb('shell', s)
const picture = name => fs.writeFileSync(`${OUT}/${name}.png`, execFileSync('adb', ['exec-out', 'screencap', '-p'], { maxBuffer: 1e8 }))
/** A page of an app that was closed meanwhile never answers. */
const soon = p => Promise.race([p, sleep(10000).then(() => { throw new Error('No answer') })])
const until = async (what, fn, seconds = 40) => {
  for (const end = Date.now() + seconds * 1000; Date.now() < end; await sleep(700)) { try { const r = await soon(fn()); if (r) return r } catch { /* again */ } }
  picture('problem'); throw new Error(`Waited for: ${what}`)
}
const nodes = () => { sh('uiautomator dump /sdcard/ui.xml'); return [...sh('cat /sdcard/ui.xml').matchAll(/<node [^>]*>/g)].map(m => Object.fromEntries([...m[0].matchAll(/([\w-]+)="([^"]*)"/g)].map(x => [x[1], x[2]]))) }
const find = (text, type = '') => nodes().find(n => (n.text === text || n['content-desc'] === text) && n.class.includes(type))
const tap = async (text, type) => { const n = await until(`"${text}"`, () => find(text, type)); const [a, b, c, d] = n.bounds.match(/\d+/g).map(Number); sh(`input tap ${(a + c) >> 1} ${(b + d) >> 1}`) }
const sees = text => until(text, () => nodes().some(n => n.text.includes(text)))
const start = () => sh(`am start -W -n ${PKG}/.Main`)
const top = () => sh('dumpsys activity activities').match(/(?:topResumedActivity|ResumedActivity)[^\n]*/)?.[0] ?? ''
const version = () => Number(sh(`dumpsys package ${PKG}`).match(/versionCode=(\d+)/)[1])
const offer = n => { const apk = fs.readFileSync(`/tmp/app${n}.apk`); fs.writeFileSync('/tmp/update/Kalyani.apk', apk); fs.writeFileSync('/tmp/update/newest.json', JSON.stringify({ version: n, sha256: createHash('sha256').update(apk).digest('hex') })) }

;(async () => {
  const [device] = await _android.devices()
  const page = async () => { const v = await device.webView({ pkg: PKG }, { timeout: 30000 }); return v.page() }
  sh('settings put global window_animation_scale 0'); sh('wm size 1080x2340'); sh('wm density 480')

  console.log('1. The link, typed wrong and right')
  start(); await sees('Link of the software'); picture('1-link')
  const typeLink = async s => { await tap('Link of the software', 'EditText').catch(() => tap('name.ngrok-free.app', 'EditText')); sh(`input text '${s}'`); sh('input keyevent 111') }
  await typeLink('http://localhost:8001'); await tap('Open'); await sees('does not answer at this link')
  sh('input keyevent 4'); start()
  await sees('Link of the software'); await typeLink('http://localhost:8000'); await tap('Open')
  let p = await until('the page', async () => { const x = await page(); return (await x.locator('input').count()) > 1 && x })
  await sleep(1500); picture('2-login')
  assert.match(await p.evaluate(() => navigator.userAgent), /^KalyaniApp\/1 \(Android\)$/)
  await p.locator('input').nth(0).fill('boss'); await p.locator('input').nth(1).fill('only-for-tests')
  await p.getByRole('button', { name: 'Login' }).click(); await p.waitForSelector('.office')

  console.log('2. Every page on every size. 480 dpi: three pixels for one')
  const PAGES = ['/start', '/masters/item', '/masters/vendor', '/po', '/vendor-price', '/store/gate', '/store/mr', '/store/qc', '/store/stock', '/store/issue', '/store/scan', '/users', '/guide']
  for (const [w, h] of [[320, 568], [360, 740], [430, 932], [740, 360], [800, 1280]]) {
    sh(`wm size ${w * 3}x${h * 3}`); await sleep(2500)
    for (const to of PAGES) {
      await p.evaluate(x => { location.hash = x }, to); await sleep(500)
      const r = await p.evaluate(() => [document.documentElement.scrollWidth, innerWidth, document.querySelector('h1')?.textContent])
      assert.ok(r[0] <= r[1] && r[2], `${w}x${h} ${to}: ${r}`)
      if (to === '/start' || (to === '/po' && w < 700)) picture(`3-${w}${to.replace('/', '-')}`)
    }
  }
  sh('wm size 1080x2340'); await sleep(2000)

  console.log('3. Excel goes to Downloads')
  await p.evaluate(() => { location.hash = '/po' }); await sleep(800)
  await p.getByRole('button', { name: /Excel/ }).first().click(); await sees('Saved in Downloads'); picture('4-excel')
  assert.match(sh('ls /sdcard/Download/Kalyani'), /\.xlsx/); await tap('CLOSE').catch(() => tap('Close'))

  console.log('4. The Back button goes one page back and does not close the app')
  await p.evaluate(() => { location.hash = '/store/stock' }); await sleep(500); sh('input keyevent 4'); await sleep(800)
  assert.equal(await p.evaluate(() => location.hash), '#/po')

  console.log('5. Print, copy, share')
  await p.locator('.open-record:visible').first().click(); await p.getByRole('button', { name: 'Print', exact: true }).first().click(); await until('the print page', () => top().includes('printspooler')); await sleep(7000); picture('5-print'); sh('input keyevent 4')
  await until('the app again', () => top().includes(PKG))
  assert.ok(await p.evaluate(() => navigator.canShare({ files: [new File(['x'], 'a.pdf', { type: 'application/pdf' })] })))
  await p.evaluate(() => navigator.share({ files: [new File(['x'], 'PO.pdf', { type: 'application/pdf' })], text: 'PO' })); await until('the share menu', () => /chooser|resolver/i.test(top())); await sleep(1500); picture('6-share'); sh('input keyevent 4')
  await until('the app again', () => top().includes(PKG))

  console.log('6. The login stays after the app was closed')
  sh('input keyevent 3'); await sleep(1500); sh(`am force-stop ${PKG}`); start()
  p = await until('still logged in', async () => { const x = await page(); return (await x.locator('.office').count()) && x })

  console.log('7. New screens on the server while the app is open behind')
  const old = fs.readFileSync(INDEX, 'utf8')
  sh('input keyevent 3'); fs.writeFileSync(INDEX, old.replace('</title>', ' 2</title>')); await sleep(66000); start()
  await sees('New version of the software'); picture('7-new-screens'); await tap('OPEN NOW').catch(() => tap('Open now'))
  await until('the new page', async () => (await (await page()).title()).endsWith(' 2')); fs.writeFileSync(INDEX, old)

  console.log('8. A new app. Without the permission it asks for it; with it, it updates itself at the opening')
  offer(2); sh(`am force-stop ${PKG}`); start(); await sees('New version of the app'); picture('8-allow')
  sh(`appops set ${PKG} REQUEST_INSTALL_PACKAGES allow`); sh(`am force-stop ${PKG}`); start()
  // Some Android versions ask once here, others take it at once, because the app updates only itself
  if (await until('the update', () => version() === 2 ? 'done' : top().includes('packageinstaller') && 'asks', 60) === 'asks') { await sleep(1000); picture('9-android-asks'); await tap('Update') }
  await until('version 2', () => version() === 2, 60)
  await sleep(35000) // Android allows an update without a press only 30 seconds after the one before
  offer(3); sh(`am force-stop ${PKG}`); start(); await until('version 3 without a press', () => version() === 3, 60)
  start(); await until('link and login are still there', async () => (await (await page()).locator('.office').count()) > 0)

  console.log('9. The laptop is off')
  sh(`am force-stop ${PKG}`); adb('reverse', '--remove', 'tcp:8000'); start(); await sees('The software does not answer'); picture('10-laptop-off')
  adb('reverse', 'tcp:8000', 'tcp:8000'); await tap('Try again'); await until('the page again', async () => (await (await page()).locator('.office').count()) > 0)
  assert.ok(!/FATAL EXCEPTION/.test(adb('logcat', '-d')), 'The app crashed')
  console.log('The app works.'); await device.close(); process.exit(0)
})().catch(e => { console.error(e); picture('problem'); process.exit(1) })
