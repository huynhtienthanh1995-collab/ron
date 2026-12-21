// Tạo cặp khoá bản quyền (chạy MỘT lần trên máy của chủ phần mềm).
// Khoá bí mật nằm ở ~/.ronbooth-license/private.pem, KHÔNG đưa lên GitHub, nhớ sao lưu.
// Khoá công khai được ghi vào src/main/license-pubkey.ts để app kiểm tra key.
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
const dir = path.join(os.homedir(), '.ronbooth-license')
const priv = path.join(dir, 'private.pem')
if (fs.existsSync(priv)) {
  console.log('Đã có khoá ở', priv, '- không tạo lại (tạo lại sẽ làm mọi key cũ mất hiệu lực).')
  process.exit(0)
}
const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519')
fs.mkdirSync(dir, { recursive: true, mode: 0o700 })
fs.writeFileSync(priv, privateKey.export({ type: 'pkcs8', format: 'pem' }), { mode: 0o600 })
const pub = publicKey.export({ type: 'spki', format: 'pem' })
const target = new URL('../src/main/license-pubkey.ts', import.meta.url)
fs.writeFileSync(target, `/** Khoá công khai để kiểm tra key bản quyền (khoá bí mật chỉ nằm trên máy chủ phần mềm). */\nexport const PUBLIC_KEY = \`${pub}\`\n`)
console.log('Đã tạo khoá. Bí mật:', priv)
