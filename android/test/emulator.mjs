// Chạy app thật trên máy ảo Android: mở app, đưa ảnh chờ lên máy chủ tạm, chụp lại màn hình.
// Máy ảo không cắm được máy ảnh; phần đọc máy ảnh do Check.java thử. Dùng: node android/test/emulator.mjs app-thu.apk anh.jpg anh.heic
// Ảnh thứ ba là loại web không nhận (HEIC, WebP) để thử phần đổi sang JPG. Cần có zbarimg để đọc mã QR trên màn hình.
// APK thử phải bật debuggable và usesCleartextTraffic (xem .github/workflows/android.yml).
import { execFileSync } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { createApp, listen } from '../../server/app.mjs'

const [apk, photo, odd] = process.argv.slice(2)
const pkg = 'vn.ron.mayanh'
const adb = (...a) => execFileSync('adb', a, { encoding: 'utf8', maxBuffer: 1e9 })
const inApp = (cmd, input) => execFileSync('adb', ['shell', `run-as ${pkg} sh -c '${cmd}'`], { input, encoding: 'utf8' })
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ron-'))
const { privateKey } = crypto.generateKeyPairSync('ed25519')
const srv = await listen(createApp({ dataDir: path.join(tmp, 'data'), privateKeyPem: privateKey.export({ type: 'pkcs8', format: 'pem' }), adminPassword: 'admin12345', freeBytes: () => 1e12, sendMail: async () => {} }), 0)
const port = srv.address().port
const api = async (name, body, token) => {
  const r = await fetch(`http://127.0.0.1:${port}/api/photos/${name}`, { method: body ? 'POST' : 'GET', headers: { 'content-type': 'application/json', ...(token && { authorization: `Photos ${token}` }) }, body: body && JSON.stringify(body) })
  if (!r.ok) throw new Error(`${name}: ${r.status} ${await r.text()}`)
  return r.json()
}
const png = path.join(tmp, 'a.png')
const shot = (name) => {
  const jpg = path.join(tmp, 'a.jpg')
  fs.writeFileSync(png, execFileSync('adb', ['exec-out', 'screencap', '-p'], { maxBuffer: 1e9 }))
  execFileSync('convert', [png, '-resize', '480x', '-quality', '70', jpg])
  // In ra nhật ký để xem được mà không cần tải file đính kèm.
  console.log(`ANH ${name} ${fs.readFileSync(jpg, 'base64')}`)
}
const words = () => {
  adb('shell', 'uiautomator', 'dump', '/sdcard/w.xml')
  return adb('shell', 'cat', '/sdcard/w.xml')
}
const see = async (text) => {
  for (let i = 0; ; i++) {
    let w = ''
    try { w = words() } catch { /* màn hình đang động */ }
    // Nút trong hộp thoại hiện chữ in hoa.
    if (w.toLowerCase().includes(text.toLowerCase())) return w
    if (i > 15) throw new Error(`không thấy "${text}" trên màn hình:\n${w}`)
    await sleep(1500)
  }
}
/** Bấm vào ô có chữ hoặc lời mô tả bắt đầu bằng `text`. */
const tap = async (text) => {
  const m = (await see(`="${text}`)).match(new RegExp(`(?:text|content-desc)="${text}[^>]*bounds="\\[(\\d+),(\\d+)\\]\\[(\\d+),(\\d+)\\]"`, 'i'))
  adb('shell', 'input', 'tap', String((+m[1] + +m[3]) >> 1), String((+m[2] + +m[4]) >> 1))
}
const open = () => adb('shell', 'am', 'start', '-W', '-n', `${pkg}/.MainActivity`)

let code = 1
try {
  adb('install', '-r', apk)
  try { adb('shell', 'pm', 'grant', pkg, 'android.permission.POST_NOTIFICATIONS') } catch { /* trước Android 13 chưa có quyền này */ }
  open()
  await see('Đăng nhập')
  shot('dang-nhap')

  // Ô địa chỉ chỉ nhận https nên ghi thẳng phiên đăng nhập vào máy ảo.
  const { token } = await api('login', { name: 'admin', password: 'admin12345', keep: true })
  const { id } = await api('event', { action: 'create', title: 'Cưới Lan Minh' }, token)
  adb('shell', 'am', 'force-stop', pkg)
  inApp('mkdir -p shared_prefs && cat > shared_prefs/ron.xml', `<map><string name="server">http://10.0.2.2:${port}</string><string name="token">${token}</string></map>`)
  open()
  await tap('Cưới Lan Minh')
  await see('Đang chờ máy ảnh')
  shot('cho-may-anh')

  const queue = async (n) => {
    inApp(`mkdir -p files/hang/${id} && cat > files/hang/${id}/dang-chep`, fs.readFileSync(photo))
    inApp(`mv files/hang/${id}/dang-chep files/hang/${id}/${Date.now()}~DSC0000${n}.JPG`)
  }
  const arrive = async (n) => {
    for (let i = 0; ; i++) {
      const c = (await api('events', null, token)).events.find((e) => e.id === id).count
      if (c === n) return
      if (i > 40) throw new Error(`mới có ${c}/${n} ảnh trên web`)
      await sleep(1500)
    }
  }
  // Tắt màn hình lúc ảnh vừa vào hàng chờ: dịch vụ chạy nền vẫn phải đưa lên.
  await queue(1)
  adb('shell', 'input', 'keyevent', 'KEYCODE_SLEEP')
  await queue(2)
  await arrive(2)
  adb('shell', 'input', 'keyevent', 'KEYCODE_WAKEUP')
  adb('shell', 'wm', 'dismiss-keyguard')
  await see('đã lên web')
  await sleep(1500)
  shot('da-len')

  // Mã QR của sự kiện và của từng ảnh phải quét được ngay trên màn hình.
  const scan = async (name, want) => {
    await see('Quét mã')
    await sleep(1000)
    shot(name)
    const got = execFileSync('zbarimg', ['-q', '--raw', png], { encoding: 'utf8' }).trim()
    if (!want(got)) throw new Error(`mã QR sai: ${got}`)
    await tap('Đóng')
  }
  // Máy chủ thử không có tên miền riêng nên trả về link thiếu tên miền; mã QR phải có đủ.
  const link = `http://10.0.2.2:${port}` + (await api('events', null, token)).events.find((e) => e.id === id).link
  await tap('Mã QR sự kiện')
  await scan('qr-su-kien', (x) => x === link)
  await tap('Ảnh và mã QR')
  await see('Bấm vào ảnh')
  await sleep(1500)
  shot('album')
  await tap('DSC00001.JPG')
  const { items } = await api('shots', { event: id }, token)
  await scan('qr-anh', (x) => x === link.replace(/\/e\/.*/, '/a/') + items.find((i) => i.name === 'DSC00001.JPG').id)
  await tap('Quay lại')

  // Bật tìm theo khuôn mặt: phải xác nhận khách đồng ý mới bật được.
  await tap('Tìm theo khuôn mặt')
  await tap('Khách trong ảnh')
  await sleep(500)
  shot('bat-khuon-mat')
  await tap('Bật và quét')
  await sleep(1500)
  if (!(await api('shots', { event: id }, token)).faces.on) throw new Error('chưa bật được tìm theo khuôn mặt')
  await tap('Tìm theo khuôn mặt')
  await see('đang bật')
  shot('khuon-mat')
  await tap('Mã QR tìm ảnh')
  await scan('qr-khuon-mat', (x) => x === `${link}#mat`)

  // Chụp bằng điện thoại: ảnh mới trong thư mục Camera tự lên, ảnh có từ trước và ảnh chụp màn hình thì không.
  const sdk = Number(adb('shell', 'getprop', 'ro.build.version.sdk'))
  const gallery = (file, to) => {
    adb('push', file, to)
    if (sdk < 30) adb('shell', 'am', 'broadcast', '-a', 'android.intent.action.MEDIA_SCANNER_SCAN_FILE', '-d', `file://${to}`)
    else adb('shell', 'content', 'call', '--uri', 'content://media', '--method', 'scan_file', '--arg', to)
  }
  const dcim = '/sdcard/DCIM/Camera'
  adb('shell', 'mkdir', '-p', dcim, '/sdcard/DCIM/Screenshots')
  gallery(photo, `${dcim}/IMG_CU.jpg`)
  await sleep(2000)
  adb('shell', 'pm', 'grant', pkg, `android.permission.${sdk >= 33 ? 'READ_MEDIA_IMAGES' : 'READ_EXTERNAL_STORAGE'}`)
  await tap('Chụp bằng điện thoại')
  await sleep(4000)
  shot('camera')
  gallery(photo, '/sdcard/DCIM/Screenshots/Screenshot_1.jpg')
  gallery(photo, `${dcim}/IMG_MOI.jpg`)
  await arrive(3)
  open()
  await see('Đang chụp bằng điện thoại')
  await sleep(1500)
  shot('chup-dien-thoai')
  await tap('Ngừng lấy')
  await see('Đang chờ máy ảnh')

  // Chọn ảnh có sẵn, loại phải đổi sang JPG.
  const pick = `chon${path.extname(odd)}`
  gallery(odd, `/sdcard/Download/${pick}`)
  await sleep(2000)
  await tap('Chọn ảnh có sẵn')
  await sleep(4000)
  shot('chon-anh')
  if (sdk >= 33) {
    await tap('Photo taken')
    await tap('Add')
  } else await tap(pick)
  await arrive(4)
  const names = (await api('shots', { event: id }, token)).items.map((i) => i.name)
  console.log(`Trong album: ${names.join(', ')}`)
  if (!names.includes('IMG_MOI.jpg') || names.some((n) => /CU|Screenshot/.test(n)) || !names.every((n) => /\.jpg$/i.test(n))) throw new Error('lên sai ảnh')
  await see('đã lên web')
  shot('sau-khi-chon')

  // Ảnh từ đây được thu nhỏ còn cạnh dài 3000.
  await tap('Cỡ ảnh: Gốc')
  await sleep(500)
  shot('co-anh')
  await tap('Cạnh dài 3000')
  await see('Cỡ ảnh: 3000')

  // App bị tắt hẳn khi còn ảnh chờ: mở lại thì tự lên tiếp.
  adb('shell', 'am', 'force-stop', pkg)
  await queue(3)
  open()
  await arrive(5)
  await sleep(2000)
  shot('mo-lai')
  const { items: last } = await api('shots', { event: id }, token)
  const small = path.join(tmp, 'nho.jpg')
  fs.writeFileSync(small, Buffer.from(await (await fetch(`http://127.0.0.1:${port}/a/${last.find((i) => i.name === 'DSC00003.JPG').id}/goc.jpg`)).arrayBuffer()))
  const dim = execFileSync('identify', ['-format', '%wx%h', small], { encoding: 'utf8' })
  if (dim !== '3000x2000') throw new Error(`ảnh thu nhỏ sai cỡ: ${dim}`)
  const left = inApp(`ls files/hang/${id}`).trim()
  if (left) throw new Error(`còn sót: ${left}`)
  const crash = adb('logcat', '-d', '-b', 'crash')
  if (crash.includes(pkg)) throw new Error(crash)
  console.log('Đạt: ảnh lên khi tắt màn hình và sau khi app bị tắt, mã QR quét được, lấy được ảnh chụp và ảnh chọn trong điện thoại')
  code = 0
} catch (e) {
  console.error(e)
  try {
    shot('loi')
    console.error(words())
    console.error(adb('logcat', '-d', '-t', '300', 'AndroidRuntime:E', 'ActivityManager:W', 'System.err:W', '*:S'))
  } catch (x) { console.error(x) }
}
process.exit(code)
