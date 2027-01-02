// Mở máy chủ thử rồi chạy Tests và UITests trên máy ảo. Chỉ chạy được trên Mac có Xcode.
// Dùng: node ios/test/run.mjs "iPhone 17" [thư mục để ảnh chụp màn hình] [chỉ chạy bài này, ví dụ UITests/FlowTests/testPick]
import { execFileSync, spawnSync, spawn } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createApp, listen } from '../../server/app.mjs'

const [name, out = 'anh-man-hinh', ...only] = process.argv.slice(2)
const began = Date.now()
const root = path.resolve(import.meta.dirname, '..')
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ron-'))
const { privateKey } = crypto.generateKeyPairSync('ed25519')
let mail = ''
const srv = await listen(createApp({ dataDir: path.join(tmp, 'data'), privateKeyPem: privateKey.export({ type: 'pkcs8', format: 'pem' }), adminPassword: 'admin12345', freeBytes: () => 1e12, sendMail: async (_to, _s, text) => void (mail = /\b\d{6}\b/.exec(text)[0]) }), 0)
const server = `http://localhost:${srv.address().port}`

// Một sự kiện do booth chụp, app chỉ cho xem.
const post = async (p, body, headers = {}) => {
  const r = await fetch(server + p, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: Buffer.isBuffer(body) ? body : JSON.stringify(body) })
  if (!r.ok) throw new Error(`${p}: ${r.status} ${await r.text()}`)
  return r.json()
}
const booth = { email: 'booth@ron.test', machineCode: 'RRRR-1' }
await post('/api/auth/request', { email: booth.email })
booth.token = (await post('/api/auth/verify', { ...booth, code: mail })).token
await post('/api/admin/update', { email: booth.email, company: true }, { authorization: 'Bearer admin12345' })
const shot = crypto.randomBytes(16).toString('base64url'), jpg = path.join(tmp, 'booth.jpg')
execFileSync('sips', ['-Z', '600', '-s', 'format', 'jpeg', path.join(root, 'App/Assets.xcassets/AppIcon.appiconset/icon.png'), '--out', jpg], { stdio: 'ignore' })
await post('/api/web/album', { ...booth, id: shot, files: ['ronbooth.jpg', 'thumb.jpg'], title: 'Tiec booth', shotAt: Date.now(), event: { id: crypto.randomBytes(16).toString('base64url'), title: 'Tiec booth' } })
for (const n of ['ronbooth.jpg', 'thumb.jpg']) await post(`/api/web/file?id=${shot}&name=${n}`, fs.readFileSync(jpg), { 'x-booth': Buffer.from(JSON.stringify(booth)).toString('base64url') })

const sim = (...a) => execFileSync('xcrun', ['simctl', ...a], { encoding: 'utf8' })
const found = Object.values(JSON.parse(sim('list', 'devices', 'available', '-j')).devices).flat().filter((d) => d.name === name).pop()
if (!found) throw new Error(`Không có máy ảo ${name}:\n${sim('list', 'devices', 'available')}`)
if (found.state !== 'Booted') sim('boot', found.udid)
sim('bootstatus', found.udid, '-b')

// Ảnh HEIC trong thư viện để thử phần chọn ảnh.
const heic = path.join(tmp, 'IMG_0001.HEIC')
execFileSync('sips', ['-s', 'format', 'heic', '-z', '3000', '4000', path.join(root, 'App/Assets.xcassets/AppIcon.appiconset/icon.png'), '--out', heic], { stdio: 'ignore' })
sim('addmedia', found.udid, heic)

const build = ['-project', path.join(root, 'RonBooth.xcodeproj'), '-scheme', 'RonBooth', '-destination', `id=${found.udid}`, '-derivedDataPath', path.join(root, 'build/thu')]
const run = (a, env) => new Promise((done) => spawn('xcodebuild', a, { stdio: 'inherit', env: { ...process.env, ...env } }).on('exit', done))
let code = await run([...build, 'build-for-testing', '-quiet'])
if (!code) {
  const product = path.join(root, 'build/thu/Build/Products/Debug-iphonesimulator/RonBooth.app')
  sim('install', found.udid, product)
  sim('privacy', found.udid, 'grant', 'photos-add', 'com.ronentertainment.mayanh.thu')
  const result = path.join(tmp, 'ket-qua.xcresult')
  code = await run([...build, 'test-without-building', '-parallel-testing-enabled', 'NO', '-resultBundlePath', result, ...only.map((t) => `-only-testing:${t}`)], { TEST_RUNNER_RON_SERVER: server })
  fs.mkdirSync(out, { recursive: true })
  const raw = path.join(tmp, 'dinh-kem')
  spawnSync('xcrun', ['xcresulttool', 'export', 'attachments', '--path', result, '--output-path', raw])
  if (fs.existsSync(path.join(raw, 'manifest.json'))) for (const t of JSON.parse(fs.readFileSync(path.join(raw, 'manifest.json')))) for (const a of t.attachments) {
    const n = a.suggestedHumanReadableName.replace(/_\d+_[0-9A-F-]{36}/, '')
    if (/\.(png|jpe?g|heic)$/i.test(a.exportedFileName)) execFileSync('sips', ['-s', 'format', 'jpeg', '-s', 'formatOptions', '80', path.join(raw, a.exportedFileName), '--out', path.join(out, n.replace(/\.\w+$/, '') + '.jpg')], { stdio: 'ignore' })
  }
}
// App văng trên máy ảo: in chỗ văng, vì nhật ký bài thử chỉ thấy nút biến mất.
const crashes = path.join(os.homedir(), 'Library/Logs/DiagnosticReports')
if (code && fs.existsSync(crashes)) for (const f of fs.readdirSync(crashes).filter((n) => /^RonBooth.*\.ips$/.test(n) && fs.statSync(path.join(crashes, n)).mtimeMs > began)) {
  const j = JSON.parse(fs.readFileSync(path.join(crashes, f), 'utf8').split('\n').slice(1).join('\n'))
  const t = j.threads?.[j.faultingThread]
  console.log(`VĂNG ${f}: ${JSON.stringify(j.exception)} ${JSON.stringify(j.termination)} ${JSON.stringify(j.asi ?? '')} hàng ${t?.queue ?? '?'}`)
  for (const x of (t?.frames ?? []).slice(0, 25)) console.log(`  ${j.usedImages?.[x.imageIndex]?.name} ${x.symbol ?? ''} ${x.sourceFile ?? ''}:${x.sourceLine ?? ''}`)
}
srv.close()
fs.rmSync(tmp, { recursive: true, force: true })
process.exit(code ?? 1)
