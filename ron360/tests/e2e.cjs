// Chạy app thật với GoPro giả lập: nối máy, quay, tải, dựng, rồi tải video qua trang QR như điện thoại khách.
//   node tests/e2e.cjs <clip.mp4> <thư mục kết quả> [đường dẫn app đã cài]
const { _electron } = require('playwright')
const fs = require('fs'), path = require('path'), os = require('os')
const [, , clip, out, exe] = process.argv
const root = path.resolve(__dirname, '..')

/** Làm đúng những gì app iPhone làm: chờ lệnh, gửi hình ngắm, báo bắt đầu quay, gửi clip. */
async function fakePhone(base, clip, preview) {
  let recording = false
  if (preview) setInterval(() => { if (!recording) void fetch(base + '/hinh', { method: 'POST', body: fs.readFileSync(preview) }).catch(() => {}) }, 200)
  for (;;) {
    const r = await fetch(base + '/cho?ten=iPhone&san=1&fps=120&pin=76').catch(() => null)
    if (!r) return
    const c = await r.json()
    if (c.cmd !== 'quay') continue
    recording = true
    await fetch(`${base}/bat-dau?id=${c.id}`, { method: 'POST' })
    await new Promise((r) => setTimeout(r, c.giay * 1000))
    recording = false
    await fetch(`${base}/clip?id=${c.id}`, { method: 'POST', body: fs.readFileSync(clip), headers: { 'X-Name': 'a.mov' } })
  }
}

;(async () => {
  fs.mkdirSync(out, { recursive: true })
  const { fakeGopro } = await import(require('url').pathToFileURL(path.join(root, 'tests/fake-gopro.ts')).href)
  const cam = await fakeGopro(path.resolve(clip))
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'ron360-e2e-'))
  const videos = path.join(out, 'video')
  const music = process.env.MUSIC
  fs.writeFileSync(path.join(data, 'ron360.json'), JSON.stringify({
    events: [{ id: 'sukien123', title: process.env.TITLE || 'Tiệc Cuối Năm 2026', subtitle: '31.12.2026', recordSec: 4, countdown: 2, outputSec: Number(process.env.SEC || 12), music,
      motion: process.env.MOTION || 'ramp', look: process.env.LOOK || 'vivid', frame: process.env.FRAME || 'classic', ...(process.env.FX ? { effects: JSON.parse(process.env.FX) } : {}) }],
    activeEventId: 'sukien123', outputDir: videos
  }))
  const app = await _electron.launch({
    ...(exe ? { executablePath: exe, args: [] } : { executablePath: require(path.join(root, 'node_modules/electron')), args: ['--no-sandbox', root] }),
    env: { ...process.env, RON360_DATA: data, RON360_GOPRO: process.env.CAMERA ? '127.0.0.1:9' : cam.address }
  })
  app.process().stderr.on('data', (d) => { if (/Error|lỗi/i.test(d)) process.stderr.write(d) })
  const phone = ['phone', 'sim'].includes(process.env.CAMERA)
  const page = await app.firstWindow()
  page.on('pageerror', (e) => console.log('LỖI GIAO DIỆN', e.message))
  const shot = (n) => page.screenshot({ path: path.join(out, n + '.png') })
  if (phone) {
    const { share } = await page.evaluate(() => window.ron.state())
    // sim: app iPhone thật chạy trong máy ảo đang mở, đã cài sẵn.
    if (process.env.CAMERA === 'sim') require('child_process').execFileSync('xcrun', ['simctl', 'launch', '--terminate-running-process', 'booted', 'com.ronentertainment.ron360', '-may', share.phoneUrl])
    else fakePhone(share.phoneUrl.replace('/gui/', '/may/'), path.resolve(clip), process.env.PREVIEW)
  }
  await page.getByText(phone ? /iPhone.* đã nối/ : 'GoPro đã nối').first().waitFor({ timeout: 20000 })
  await page.getByRole('button', { name: 'Sự kiện', exact: true }).click(); await shot('su-kien')
  await page.getByRole('button', { name: 'Thiết bị' }).click(); await shot('thiet-bi')
  await page.getByRole('button', { name: 'Quay', exact: true }).click()
  if (phone) { await page.waitForTimeout(800); await shot('ngam') }
  await page.getByRole('button', { name: /^Quay \d+ giây/ }).click()
  await page.getByText('Đang quay').waitFor(); await shot('dang-quay')
  await page.getByText(/Đang dựng \d+%/).waitFor({ timeout: 30000 }); const t0 = Date.now()
  await page.locator('.clips em.done, .clips em.error').first().waitFor({ timeout: 600000 })
  const st = await page.evaluate(() => window.ron.state())
  const c = st.clips[0]
  if (c.status !== 'done') throw new Error(c.error)
  console.log(`dựng xong sau ${((Date.now() - t0) / 1000).toFixed(1)} giây; ${c.note || 'không có cảnh báo'}`)
  await page.waitForFunction(() => document.querySelector('video')?.readyState >= 2, null, { timeout: 20000 }).catch(() => console.log('CẢNH BÁO: video không phát được trong app'))
  await shot('xong')
  await page.getByRole('button', { name: 'Màn hình khách' }).click(); await page.waitForTimeout(800); await shot('man-khach')
  if (st.share.base) {
    const r = await fetch(`${st.share.base}/v/${c.id}.mp4`)
    const b = Buffer.from(await r.arrayBuffer())
    if (!b.equals(fs.readFileSync(c.output))) throw new Error('Video tải qua QR khác file gốc')
    console.log(`tải qua ${st.share.base}: ${(b.length / 1e6).toFixed(1)} MB`)
  }
  fs.copyFileSync(c.output, path.join(out, 'ket-qua.mp4'))
  await app.close()
  cam.close()
  fs.rmSync(data, { recursive: true, force: true })
  process.exit(0)
})().catch((e) => { console.error(e); process.exit(1) })
