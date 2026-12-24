// Ký và tải một gói cập nhật (.zip) lên máy chủ NAS. Dùng chung cho bản Mac và Windows.
// Cần khoá bí mật ~/.ronbooth-license/private.pem.
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const SERVER = process.env.RONBOOTH_SERVER ?? 'https://ronentertainment.synology.me:8443'

export async function publish({ zip, file, version, platform, notes }) {
  const data = fs.readFileSync(zip)
  const manifest = {
    version,
    platform,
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
  console.log(`Đã phát hành ${version}. Các máy RonBooth sẽ thấy bản mới trong Admin > Hệ thống.`)
}
