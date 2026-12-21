// Phát hành bản mới cho mọi máy RonBooth: tăng số phiên bản, build, nén, ký, đẩy lên máy chủ NAS.
// Dùng: npm run release:mac -- "Ghi chú thay đổi"   (thêm --no-bump để giữ nguyên số phiên bản)
// Cần khoá bí mật ~/.ronbooth-license/private.pem (chỉ có trên máy chủ phần mềm).
import crypto from 'node:crypto'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const SERVER = process.env.RONBOOTH_SERVER ?? 'https://ronentertainment.synology.me:8443'
const args = process.argv.slice(2)
const notes = args.filter((a) => !a.startsWith('--')).join(' ').trim()
const pkgFile = path.join(root, 'package.json')
const pkg = JSON.parse(fs.readFileSync(pkgFile, 'utf8'))
if (!args.includes('--no-bump')) {
  const v = pkg.version.split('.').map(Number)
  v[2]++
  pkg.version = v.join('.')
  fs.writeFileSync(pkgFile, JSON.stringify(pkg, null, 2) + '\n')
}
console.log('Phiên bản', pkg.version)
execFileSync('bash', [path.join(root, 'scripts/install-mac.sh')], { cwd: root, stdio: 'inherit', env: { ...process.env, BUILD_ONLY: '1' } })

const arch = process.arch
const appDir = path.join(root, 'dist', arch === 'arm64' ? 'mac-arm64' : 'mac', 'RonBooth.app')
const file = `RonBooth-${pkg.version}-mac-${arch}.zip`
const zip = path.join(root, 'dist', file)
fs.rmSync(zip, { force: true })
execFileSync('ditto', ['-c', '-k', '--keepParent', appDir, zip])
const data = fs.readFileSync(zip)
const manifest = {
  version: pkg.version,
  platform: `mac-${arch}`,
  file,
  sha256: crypto.createHash('sha256').update(data).digest('hex'),
  size: data.length,
  notes,
  date: Date.now()
}
const body = Buffer.from(JSON.stringify(manifest))
const pem = fs.readFileSync(path.join(os.homedir(), '.ronbooth-license/private.pem'), 'utf8')
const signature = crypto.sign(null, body, pem).toString('base64url')
console.log(`Đang tải lên ${Math.round(data.length / 1e6)} MB…`)
const r = await fetch(`${SERVER}/api/release`, {
  method: 'POST',
  headers: { 'x-manifest': body.toString('base64url'), 'x-signature': signature, 'content-type': 'application/zip', 'content-length': String(data.length) },
  body: data
})
const j = await r.json().catch(() => ({}))
if (!r.ok) {
  console.error('Phát hành lỗi:', r.status, j.error ?? '')
  process.exit(1)
}
console.log(`Đã phát hành ${pkg.version}. Các máy RonBooth sẽ thấy bản mới trong Admin > Hệ thống.`)
