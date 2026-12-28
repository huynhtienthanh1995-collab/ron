// Dịch và chạy Check.java với máy chủ thật chạy tạm. Dùng: ANDROID_JAR=... node android/test/run.mjs
import { execFileSync, spawn } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createApp, listen } from '../../server/app.mjs'

const root = path.resolve(import.meta.dirname, '..')
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ron-'))
const { privateKey } = crypto.generateKeyPairSync('ed25519')
const srv = await listen(createApp({ dataDir: path.join(tmp, 'data'), privateKeyPem: privateKey.export({ type: 'pkcs8', format: 'pem' }), adminPassword: 'admin12345', freeBytes: () => 1e12, sendMail: async () => {} }), 0)
const java = path.join(root, 'src/vn/ron/mayanh')
// Chỉ các phần không cần Android thật. org.json lấy từ gói riêng nếu có, không thì từ android.jar.
const files = ['Ptp', 'Log', 'Camera', 'Api', 'Store', 'Uploader'].map((n) => path.join(java, `${n}.java`)).concat(['FakeCamera', 'Check'].map((n) => path.join(import.meta.dirname, `${n}.java`)))
const cp = process.env.JSON_JAR ?? process.env.ANDROID_JAR
execFileSync('javac', ['-nowarn', '-Xlint:-options', '-encoding', 'UTF-8', '--release', '8', '-cp', cp, '-d', tmp, ...files], { stdio: 'inherit' })
spawn('java', ['-cp', [tmp, cp].join(path.delimiter), 'vn.ron.mayanh.Check', `http://127.0.0.1:${srv.address().port}`, 'admin12345'], { stdio: 'inherit' }).on('exit', (code) => {
  fs.rmSync(tmp, { recursive: true, force: true })
  process.exit(code ?? 1)
})
