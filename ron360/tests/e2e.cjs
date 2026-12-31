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

  // Tự chỉnh từng đoạn trên clip vừa quay, dựng lại bằng mẫu đó.
  await page.getByRole('button', { name: 'Thoát màn hình khách' }).click()
  await page.getByRole('button', { name: 'Chỉnh nhịp' }).click()
  await page.getByRole('button', { name: /^Nhanh chậm/ }).click()
  const press = (n) => page.getByRole('button', { name: n, exact: true }).click()
  const pick = (n) => page.getByRole('button', { name: new RegExp(`^Đoạn ${n},`) }).click()
  const seen = () => page.evaluate(() => { const c = document.querySelector('canvas.preview'); const g = Object.assign(document.createElement('canvas'), { width: 36, height: 64 }).getContext('2d'); g.drawImage(c, 0, 0, 36, 64); return [...g.getImageData(0, 0, 36, 64).data].filter((v, i) => i % 4 < 3 && v > 40).length })
  await page.locator('canvas.preview').waitFor()
  await page.getByText('Đang mở clip để xem trước').waitFor({ state: 'detached', timeout: 60000 })
  for (let i = 0; !(await seen()); i++) {
    if (i > 60) { await shot('loi-xem-truoc'); throw new Error('Xem trước bị đen') }
    await page.waitForTimeout(500)
  }
  await pick(2); await press('0,5×'); await press('Lấp lánh'); await press('Tiến gần'); await press('Vàng ấm')
  await pick(3); await press('Tua ngược'); await press('Lưu bóng')
  await pick(4); await press('Cắt đôi'); await press('Soi gương'); await press('Đen trắng')
  const grip = await page.getByRole('slider', { name: 'Thời lượng đoạn 2' }).boundingBox()
  await page.mouse.move(grip.x + grip.width / 2, grip.y + 60); await page.mouse.down(); await page.mouse.move(grip.x - 60, grip.y + 60, { steps: 5 }); await page.mouse.up()
  await press('Tạm dừng')
  await pick(5); await page.waitForTimeout(1200)
  await shot('chinh-nhip')
  const plan = async () => (await page.evaluate(() => window.ron.state())).templates[0]
  await page.waitForTimeout(500)
  const t = await plan()
  if (t.segments.length !== 5 || t.segments[1].speed !== 0.5 || !(t.segments[2].speed < 0) || !t.segments[4].fx.mirror || t.segments[4].look !== 'mono') throw new Error('Mẫu lưu sai: ' + JSON.stringify(t))
  await press('Xoá đoạn'); await press('Hoàn tác'); await page.waitForTimeout(500)
  if (JSON.stringify((await plan()).segments) !== JSON.stringify(t.segments)) throw new Error('Hoàn tác không trả lại như cũ')
  await press('Dùng cho mọi clip của sự kiện')
  await press('Dựng clip này')
  for (let i = 0; i < 1200; i++) {
    const { clips } = await page.evaluate(() => window.ron.state())
    if (clips.length > 1 && ['done', 'error'].includes(clips[0].status)) break
    await page.waitForTimeout(500)
  }
  const again = await page.evaluate(() => window.ron.state())
  if (again.clips[0].status !== 'done') throw new Error(again.clips[0].error || 'Dựng quá lâu')
  if (again.events[0].motion !== t.id) throw new Error('Sự kiện chưa dùng mẫu')
  console.log(`mẫu tự chỉnh dựng xong; ${again.clips[0].note || 'không có cảnh báo'}`)
  fs.copyFileSync(again.clips[0].output, path.join(out, 'tu-chinh.mp4'))
  await press('Sự kiện'); await shot('su-kien-mau')
  await app.close()
  cam.close()
  fs.rmSync(data, { recursive: true, force: true })
  process.exit(0)
})().catch((e) => { console.error(e); process.exit(1) })
