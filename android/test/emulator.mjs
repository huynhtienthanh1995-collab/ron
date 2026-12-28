// Chạy app thật trên máy ảo Android: mở app, đưa ảnh chờ lên máy chủ tạm, chụp lại màn hình.
// Máy ảo không cắm được máy ảnh; phần đọc máy ảnh do Check.java thử. Dùng: node android/test/emulator.mjs app-thu.apk anh.jpg
// APK thử phải bật debuggable và usesCleartextTraffic (xem .github/workflows/android.yml).
import { execFileSync } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { createApp, listen } from '../../server/app.mjs'

const [apk, photo] = process.argv.slice(2)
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
const shot = (name) => {
  const png = path.join(tmp, 'a.png'), jpg = path.join(tmp, 'a.jpg')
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
    if (w.includes(text)) return w
    if (i > 15) throw new Error(`không thấy "${text}" trên màn hình:\n${w}`)
    await sleep(1500)
  }
}
const tap = async (text) => {
  const m = (await see(text)).match(new RegExp(`text="${text}[^>]*bounds="\\[(\\d+),(\\d+)\\]\\[(\\d+),(\\d+)\\]"`))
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

  // App bị tắt hẳn khi còn ảnh chờ: mở lại thì tự lên tiếp.
  adb('shell', 'am', 'force-stop', pkg)
  await queue(3)
  open()
  await arrive(3)
  await sleep(2000)
  shot('mo-lai')
  const left = inApp(`ls files/hang/${id}`).trim()
  if (left) throw new Error(`còn sót: ${left}`)
  const crash = adb('logcat', '-d', '-b', 'crash')
  if (crash.includes(pkg)) throw new Error(crash)
  console.log('Đạt: ảnh lên khi tắt màn hình và sau khi app bị tắt')
  code = 0
} catch (e) {
  console.error(e)
  try {
    shot('loi')
    console.error(adb('logcat', '-d', '-t', '300', 'AndroidRuntime:E', 'ActivityManager:W', 'System.err:W', '*:S'))
  } catch (x) { console.error(x) }
}
process.exit(code)
