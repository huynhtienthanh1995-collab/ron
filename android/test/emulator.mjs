// Chạy app thật trên máy ảo Android: mở app, đưa ảnh chờ lên máy chủ tạm, chụp lại màn hình.
// Máy ảo không cắm được máy ảnh; phần đọc máy ảnh do Check.java thử. Dùng: node android/test/emulator.mjs app-thu.apk anh.jpg anh.heic app-moi.apk
// Ảnh thứ ba là loại web không nhận (HEIC, WebP) để thử phần đổi sang JPG. Cần có zbarimg để đọc mã QR trên màn hình.
// APK thử phải bật debuggable và usesCleartextTraffic (xem .github/workflows/android.yml).
import { execFile, execFileSync } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { createApp, listen } from '../../server/app.mjs'

const [apk, photo, odd, next] = process.argv.slice(2)
const pkg = 'vn.ron.mayanh'
const adb = (...a) => execFileSync('adb', a, { encoding: 'utf8', maxBuffer: 1e9 })
const inApp = (cmd, input) => execFileSync('adb', ['shell', `run-as ${pkg} sh -c '${cmd}'`], { input, encoding: 'utf8' })
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ron-'))
// Máy chủ thử có sẵn một bản app mới hơn.
const appDir = path.join(tmp, 'app')
fs.mkdirSync(appDir)
fs.copyFileSync(next, path.join(appDir, 'app-android.apk'))
fs.writeFileSync(path.join(appDir, 'app-android.json'), JSON.stringify({ version: '99.0', code: 9999, sha256: crypto.createHash('sha256').update(fs.readFileSync(next)).digest('hex'), notes: 'Bản để thử cập nhật.' }))
const { privateKey } = crypto.generateKeyPairSync('ed25519')
const srv = await listen(createApp({ dataDir: path.join(tmp, 'data'), privateKeyPem: privateKey.export({ type: 'pkcs8', format: 'pem' }), adminPassword: 'admin12345', freeBytes: () => 1e12, appDir, sendMail: async () => {} }), 0)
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
    if (text instanceof RegExp ? text.test(w) : w.toLowerCase().includes(text.toLowerCase())) return w
    if (i > 15) throw new Error(`không thấy "${text}" trên màn hình:\n${w}`)
    await sleep(1500)
  }
}
/** Bấm vào ô có chữ hoặc lời mô tả bắt đầu bằng `text` (mẫu regex); thêm dấu " ở cuối nếu phải đúng cả chữ. */
const tap = async (text) => {
  const re = new RegExp(`(?:text|content-desc)="${text}[^>]*bounds="\\[(\\d+),(\\d+)\\]\\[(\\d+),(\\d+)\\]"`, 'i')
  const m = (await see(re)).match(re)
  adb('shell', 'input', 'tap', String((+m[1] + +m[3]) >> 1), String((+m[2] + +m[4]) >> 1))
}
const box = (w, desc) => w.match(new RegExp(`content-desc="${desc}"[^>]*bounds="\\[(\\d+),(\\d+)\\]\\[(\\d+),(\\d+)\\]"`))
/** Kéo màn hình lên tới khi thấy `re`. */
const reach = async (re) => {
  for (let i = 0; i < 6; i++) {
    let w = ''
    try { w = words() } catch { /* màn hình đang động */ }
    if (re.test(w)) return w
    adb('shell', 'input', 'swipe', '540', '1850', '540', '1450', '400')
    await sleep(800)
  }
  throw new Error(`không kéo tới được ${re}:\n${words()}`)
}
/** Đặt thanh chỉnh ở tỉ lệ `part` của bề ngang. */
const slide = async (name, part) => {
  const m = box(await reach(new RegExp(`content-desc="${name}"`)), name)
  const pad = 42
  adb('shell', 'input', 'tap', String(Math.round(+m[1] + pad + (+m[3] - +m[1] - 2 * pad) * part)), String((+m[2] + +m[4]) >> 1))
  await sleep(700)
}
/** Bấm nút rồi đợi màn hình đổi. Máy ảo có lúc làm rơi cú bấm khi app vừa mở lại, nên nút còn nguyên thì bấm thêm một lần. */
const press = async (button, want) => {
  await tap(button)
  await sleep(4000)
  const w = await see(new RegExp(`${button}|${want}`))
  if (!w.includes(want)) {
    console.log(`bấm lại "${button}"`)
    // Bấm theo chỗ nút vừa thấy, không tìm lại: cú bấm đầu có thể ăn muộn, khi đó nút đã mất mà màn hình đúng đã hiện.
    const m = w.match(new RegExp(`(?:text|content-desc)="${button}[^>]*bounds="\\[(\\d+),(\\d+)\\]\\[(\\d+),(\\d+)\\]"`, 'i'))
    if (m) adb('shell', 'input', 'tap', String((+m[1] + +m[3]) >> 1), String((+m[2] + +m[4]) >> 1))
  }
  await see(want)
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
  await see('Cưới Lan Minh')
  shot('su-kien')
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
  await tap('Ảnh"')
  await see('Bấm vào ảnh')
  await sleep(1500)
  shot('album')
  await tap('DSC00001.JPG')
  const { items } = await api('shots', { event: id }, token)
  await scan('qr-anh', (x) => x === link.replace(/\/e\/.*/, '/a/') + items.find((i) => i.name === 'DSC00001.JPG').id)

  // Xoá một ảnh từ màn mã QR, rồi lấy lại từ Thùng rác.
  const count = async () => (await api('shots', { event: id }, token)).total
  await tap('DSC00001.JPG')
  await tap('Xoá ảnh')
  await see('Xoá ảnh này?')
  await sleep(500)
  shot('hoi-xoa')
  await tap('Xoá"')
  await see('1 ảnh. Bấm vào')
  if ((await count()) !== 1) throw new Error('chưa xoá được ảnh')
  await tap('Thùng rác')
  await see('1 ảnh đã xoá')
  await sleep(1500)
  shot('thung-rac')
  await tap('Ảnh đã xoá')
  await tap('Lấy lại"')
  await see('Không có ảnh nào đã xoá')
  if ((await count()) !== 2) throw new Error('chưa lấy lại được ảnh')
  await tap('Quay lại')

  // Chọn nhiều ảnh để xoá, rồi lấy lại tất cả.
  await see('DSC00001.JPG')
  await tap('Chọn ảnh để xoá')
  await tap('DSC00001.JPG')
  await tap('DSC00002.JPG')
  await see('Xoá 2 ảnh')
  await sleep(500)
  shot('chon-xoa')
  await tap('Xoá 2 ảnh')
  await see('Xoá 2 ảnh?')
  await tap('Xoá"')
  await see('Chưa có ảnh nào')
  if ((await count()) !== 0) throw new Error('chưa xoá được 2 ảnh')
  await tap('Thùng rác')
  await tap('Lấy lại tất cả')
  await see('Không có ảnh nào đã xoá')
  if ((await count()) !== 2) throw new Error('chưa lấy lại được 2 ảnh')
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
  await tap('Chụp"')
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
  await press('Ngừng lấy ảnh', 'Đang chờ máy ảnh')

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
  await tap('C(?:ài đặt|ó bản mới)"')
  await see('Cập nhật lên 99.0')
  shot('cai-dat')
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

  // Cập nhật ngay trong app: đang chụp thì không cho, dừng rồi mới cài.
  const update = async () => {
    await tap('C(?:ài đặt|ó bản mới)"')
    await tap('Cập nhật lên 99.0')
  }
  await tap('Cưới Lan Minh')
  await see('Đang chờ máy ảnh')

  // Đổi Wi-Fi sang di động rồi quay lại: ảnh vẫn lên, app không văng.
  adb('shell', 'svc', 'wifi', 'disable')
  await queue(4)
  // Mạng di động của máy ảo có lúc không ra được ngoài. Hỏi bằng lệnh nc của chính máy ảo để biết lỗi là của máy ảo hay của app.
  let mobile = false
  for (let i = 0; i < 10 && !mobile; i++) {
    await sleep(2000)
    // Không dùng adb() ở đây: nó chặn cả máy chủ thử đang chạy chung tiến trình, nên sẽ không có ai trả lời.
    mobile = await new Promise((done) => execFile('adb', ['shell', `printf "GET /api/health HTTP/1.0\\r\\n\\r\\n" | timeout 5 nc 10.0.2.2 ${port}`], { encoding: 'utf8', timeout: 10000 }, (_, out) => done(String(out).includes('HTTP/1'))))
  }
  console.log(`mạng di động của máy ảo: ${mobile ? 'thông' : 'không ra được, chỉ thử lúc Wi-Fi có lại'}`)
  if (mobile) await arrive(6)
  adb('shell', 'svc', 'wifi', 'enable')
  await arrive(6)
  await queue(5)
  await arrive(7)

  // Chỉnh ảnh sau khi chụp. Ảnh mẫu có ba người do AI tạo.
  const people = path.join(import.meta.dirname, '../../server/ai-nguoi-mau.jpg')
  const web = async (name) => {
    const { items } = await api('shots', { event: id }, token)
    const f = path.join(tmp, name)
    fs.writeFileSync(f, Buffer.from(await (await fetch(`http://127.0.0.1:${port}/a/${items.find((i) => i.name === name).id}/goc.jpg`)).arrayBuffer()))
    return f
  }
  const mean = (...a) => Number(execFileSync('convert', [...a, '-format', '%[fx:mean]', 'info:'], { encoding: 'utf8' }))
  const mode = async (now, to) => {
    await tap('C(?:ài đặt|ó bản mới)"')
    await tap(`Chỉnh ảnh sau khi chụp: ${now}`)
    await sleep(500)
    shot('chon-cach-chinh')
    await tap(`${to}"`)
  }
  await mode('Tắt', 'Xem và chỉnh từng tấm')
  await see('sau khi chụp: Xem')
  await tap('Chụp"')
  await tap('Chụp bằng điện thoại')
  await sleep(4000)
  gallery(people, `${dcim}/NGUOI_1.jpg`)
  await sleep(6000)
  open()
  await see('Chờ chỉnh: 1 ảnh')
  if ((await count()) !== 7) throw new Error('ảnh chờ chỉnh mà đã lên web')
  shot('cho-chinh')
  await tap('Chờ chỉnh: 1 ảnh')
  await see('1 ảnh chưa lên web')
  await tap('NGUOI_1.jpg')
  await see('Kéo các thanh')
  await slide('Sáng / tối', 0.75)
  await see(/Sáng \/ tối: \+\d/)
  await slide('Mịn da', 0.6)
  await slide('Son môi', 0.8)
  await see('Trang điểm 3 người')
  await sleep(1000)
  shot('chinh-tung-tam')
  await tap('Gửi lên web')
  await arrive(8)
  const lit = mean(await web('NGUOI_1.jpg')) - mean(people)
  console.log(`sáng thêm ${lit}`)
  if (!(lit > 0.03)) throw new Error('ảnh gửi lên chưa được chỉnh sáng')

  await mode('Xem', 'Tự chỉnh mọi ảnh')
  await see('Mức chỉnh cho mọi ảnh')
  await reach(/text="Về ảnh gốc"/)
  await tap('Về ảnh gốc"')
  adb('shell', 'input', 'swipe', '540', '1450', '540', '2000', '200')
  await sleep(800)
  await slide('Son môi', 1)
  await reach(/text="Đỏ"/)
  await tap('Đỏ"')
  await see('Trang điểm 3 người')
  await sleep(1000)
  shot('tu-chinh')
  await tap('Lưu mức này')
  await see('Đặt mức chỉnh')
  shot('cai-dat-chinh')
  gallery(people, `${dcim}/NGUOI_2.jpg`)
  await arrive(9)
  // Chỉ môi đổi màu: phần khác biệt có thật nhưng rất nhỏ so với cả ảnh.
  const part = mean(people, await web('NGUOI_2.jpg'), '-compose', 'difference', '-composite', '-colorspace', 'gray', '-threshold', '8%')
  console.log(`phần ảnh đổi vì son: ${part}`)
  if (!(part > 0.00005 && part < 0.02)) throw new Error('son môi tô sai chỗ')
  for (const d of ['hang', 'tu-chinh', 'cho-chinh']) {
    const still = inApp(`ls files/${d}/${id}`).trim()
    if (still) throw new Error(`còn sót trong ${d}: ${still}`)
  }
  await tap('Chụp"')
  await press('Ngừng lấy ảnh', 'Đang chờ máy ảnh')

  await update()
  await see('Chưa cập nhật được')
  await tap('Đóng')
  await tap('Chụp"')
  await tap('Dừng chụp')
  await see('Chưa bắt đầu')
  await update()
  await see('Cho phép app tự cài')
  shot('xin-cai')
  await tap('Để sau')
  adb('shell', 'appops', 'set', pkg, 'REQUEST_INSTALL_PACKAGES', 'allow')
  await sleep(1000)
  open()
  await update()
  await see(sdk >= 30 ? '="Update"' : '="Install"')
  shot('cap-nhat')
  await tap(sdk >= 30 ? 'Update"' : 'Install"')
  for (let i = 0; !adb('shell', 'dumpsys', 'package', pkg).includes('versionCode=9999'); i++) {
    if (i > 20) throw new Error('chưa cài được bản mới')
    await sleep(1500)
  }
  await sleep(2000)
  open()
  await tap('Cài đặt"')
  await see('Đang dùng bản 99.0')
  shot('da-cap-nhat')
  const crash = adb('logcat', '-d', '-b', 'crash')
  if (crash.includes(pkg)) throw new Error(crash)
  console.log('Đạt: chỉnh ảnh, ảnh lên khi tắt màn hình và sau khi app bị tắt, mã QR quét được, lấy được ảnh chụp và ảnh chọn trong điện thoại')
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
