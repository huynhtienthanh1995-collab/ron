// Phát hành bản Windows cho mọi máy RonBooth: nén bộ cài đã build, ký, đẩy lên máy chủ NAS.
// Build trước bằng `npm run dist:win`, rồi: npm run release:win -- "Ghi chú thay đổi"
// Cần khoá bí mật ~/.ronbooth-license/private.pem.
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { publish } from './publish.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const dist = path.join(root, 'dist')
const notes = process.argv.slice(2).join(' ').trim()
const { version } = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'))
const setup = `RonBooth-Setup-${version}.exe`
if (!fs.existsSync(path.join(dist, setup))) {
  console.error(`Chưa có dist/${setup}. Chạy npm run dist:win trước.`)
  process.exit(1)
}
// Máy chủ chỉ nhận gói .zip; app trên Windows giải nén rồi chạy bộ cài bên trong.
const file = `RonBooth-${version}-win-x64.zip`
const zip = path.join(dist, file)
fs.rmSync(zip, { force: true })
if (process.platform === 'win32') {
  execFileSync(path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe'), ['-a', '-cf', file, setup], { cwd: dist })
} else {
  execFileSync('zip', ['-q', file, setup], { cwd: dist })
}
await publish({ zip, file, version, platform: 'win-x64', notes })
