// Tải đúng bản ffmpeg cho máy đích vào resources/ffmpeg để đóng gói kèm app.
// ffmpeg là chương trình riêng theo giấy phép GPL, nên chép kèm file giấy phép.
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'

const [platform = process.platform, arch = process.arch] = process.argv.slice(2)
const dir = path.dirname(createRequire(import.meta.url).resolve('ffmpeg-static/package.json'))
const exe = platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg'
const src = path.join(dir, exe)
fs.rmSync(src, { force: true })
execFileSync(process.execPath, [path.join(dir, 'install.js')], {
  stdio: 'inherit',
  env: { ...process.env, npm_config_platform: platform, npm_config_arch: arch }
})
const out = path.resolve('resources/ffmpeg')
fs.rmSync(out, { recursive: true, force: true })
fs.mkdirSync(out, { recursive: true })
fs.copyFileSync(src, path.join(out, exe))
fs.chmodSync(path.join(out, exe), 0o755)
for (const f of [`${exe}.LICENSE`, `${exe}.README`]) {
  if (fs.existsSync(path.join(dir, f))) fs.copyFileSync(path.join(dir, f), path.join(out, `${f}.txt`))
}
console.log(`ffmpeg ${platform}-${arch}: ${(fs.statSync(path.join(out, exe)).size / 1e6).toFixed(0)} MB`)
