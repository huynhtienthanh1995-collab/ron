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
// Gửi mã bằng Gmail (đặt ở trang quản lý; biến môi trường SMTP_* chỉ là cách dự phòng).
const makeMailer = (smtp) => {
  const t = nodemailer.createTransport({
    host: smtp.host ?? 'smtp.gmail.com',
    port: Number(smtp.port ?? 465),
    secure: Number(smtp.port ?? 465) === 465,
    auth: { user: smtp.user, pass: smtp.pass }
  })
  return (to, subject, text) => t.sendMail({ from: `RonBooth <${smtp.user}>`, to, subject, text })
}
const sendMail = env.SMTP_USER ? makeMailer({ user: env.SMTP_USER, pass: env.SMTP_PASS, host: env.SMTP_HOST, port: env.SMTP_PORT }) : undefined

const app = createApp({
  dataDir,
  privateKeyPem: fs.readFileSync(keyFile, 'utf8'),
  adminPassword: env.ADMIN_PASSWORD || undefined,
  trialDays: Number(env.TRIAL_DAYS ?? 7),
  makeMailer,
  sendMail,
  // Tên miền chỉ mở trang ảnh của khách, không mở trang quản lý.
  guestHosts: (env.GUEST_HOSTS ?? 'photo.ronentertainment.com').split(',').map((h) => h.trim().toLowerCase()).filter(Boolean)
})
const port = Number(env.PORT ?? 8787)
await listen(app, port)
const sweep = () => void app.sweep().catch((e) => console.error('[dọn ảnh]', e?.message ?? e))
sweep()
setInterval(sweep, 3600000)
setInterval(app.faces, 30000)
// Bản đầu tiên có phần giữ mát: NAS vừa tắt vì nóng, nên đợi chủ bấm Chạy tiếp.
app.firstHold()
app.drive()
console.log(`RonBooth license server chạy ở cổng ${port}`)
