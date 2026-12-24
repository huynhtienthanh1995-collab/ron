// Phát hành bản mới cho mọi máy RonBooth: tăng số phiên bản, build, nén, ký, đẩy lên máy chủ NAS.
// Dùng: npm run release:mac -- "Ghi chú thay đổi"   (thêm --no-bump để giữ nguyên số phiên bản)
// Cần khoá bí mật ~/.ronbooth-license/private.pem (chỉ có trên máy chủ phần mềm).
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { publish } from './publish.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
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
await publish({ zip, file, version: pkg.version, platform: `mac-${arch}`, notes })
