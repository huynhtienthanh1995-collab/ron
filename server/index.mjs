// Chạy máy chủ: đọc cấu hình từ biến môi trường (xem docker-compose.yml).
import fs from 'node:fs'
import path from 'node:path'
import nodemailer from 'nodemailer'
import { createApp, listen } from './app.mjs'

const env = process.env
const dataDir = env.DATA_DIR ?? '/data'
const keyFile = env.PRIVATE_KEY_FILE ?? path.join(dataDir, 'private.pem')
if (!fs.existsSync(keyFile)) {
  console.error(`Thiếu khoá bí mật ${keyFile}. Chép file private.pem từ máy Mac (~/.ronbooth-license) vào thư mục dữ liệu.`)
  process.exit(1)
}
if (!env.ADMIN_PASSWORD) {
  console.error('Thiếu ADMIN_PASSWORD (mật khẩu trang quản lý).')
  process.exit(1)
}

let sendMail
if (env.SMTP_USER) {
  const t = nodemailer.createTransport({
    host: env.SMTP_HOST ?? 'smtp.gmail.com',
    port: Number(env.SMTP_PORT ?? 465),
    secure: Number(env.SMTP_PORT ?? 465) === 465,
    auth: { user: env.SMTP_USER, pass: env.SMTP_PASS }
  })
  sendMail = (to, subject, text) => t.sendMail({ from: env.MAIL_FROM ?? `RonBooth <${env.SMTP_USER}>`, to, subject, text })
} else {
  // Chưa cấu hình email: in mã ra nhật ký (chỉ để thử).
  sendMail = async (to, subject) => console.log(`[chưa cấu hình SMTP] ${to}: ${subject}`)
}

const app = createApp({
  dataDir,
  privateKeyPem: fs.readFileSync(keyFile, 'utf8'),
  adminPassword: env.ADMIN_PASSWORD,
  trialDays: Number(env.TRIAL_DAYS ?? 7),
  sendMail
})
const port = Number(env.PORT ?? 8787)
await listen(app, port)
console.log(`RonBooth license server chạy ở cổng ${port}`)
