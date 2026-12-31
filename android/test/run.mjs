// Dịch và chạy Check.java với máy chủ thật chạy tạm. Dùng: ANDROID_JAR=... node android/test/run.mjs
import { execFileSync, spawn } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createApp, listen } from '../../server/app.mjs'
import { hexRgb, SHADES, tintPixels } from '../../src/shared/makeup.ts'
import { toneTables } from '../../src/shared/tone.ts'

const root = path.resolve(import.meta.dirname, '..')
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ron-'))
const { privateKey } = crypto.generateKeyPairSync('ed25519')
const srv = await listen(createApp({ dataDir: path.join(tmp, 'data'), privateKeyPem: privateKey.export({ type: 'pkcs8', format: 'pem' }), adminPassword: 'admin12345', freeBytes: () => 1e12, sendMail: async () => {} }), 0)
const java = path.join(root, 'src/vn/ron/mayanh')
// Chỉ các phần không cần Android thật. org.json lấy từ gói riêng nếu có, không thì từ android.jar.
const files = ['Ptp', 'Log', 'Camera', 'Api', 'Store', 'Uploader', 'Desk', 'Tune', 'Face', 'Retouch'].map((n) => path.join(java, `${n}.java`)).concat(['FakeCamera', 'Check'].map((n) => path.join(import.meta.dirname, `${n}.java`)))
// Kết quả của công thức bản Windows, để app Android ra đúng màu như vậy.
const levels = [[40, 0], [-60, 0], [0, 50], [0, -100], [100, 100], [-35, 25]]
const colors = [[205, 160, 140], [120, 80, 60], [250, 235, 225], [20, 15, 12]]
const golden = {
  tone: levels.map(([light, warm]) => ({ light, warm, tables: toneTables({ light, warm }).map((t) => [...t]) })),
  tint: SHADES.flatMap((s) => [[s.lip, s.depth], [s.blush, 0.97]].map(([hex, depth], i) => {
    const data = new Uint8ClampedArray(colors.flatMap((c) => [...c, 255]))
    tintPixels(data, new Uint8ClampedArray(data.length).fill(255), hexRgb(hex), 0.6, depth)
    return { shade: s.id, blush: i === 1, depth, from: colors, to: [...data] }
  }))
}
const goldenFile = path.join(tmp, 'windows.json')
fs.writeFileSync(goldenFile, JSON.stringify(golden))
const cp = process.env.JSON_JAR ?? process.env.ANDROID_JAR
execFileSync('javac', ['-nowarn', '-Xlint:-options', '-encoding', 'UTF-8', '--release', '8', '-cp', cp, '-d', tmp, ...files], { stdio: 'inherit' })
spawn('java', ['-cp', [tmp, cp].join(path.delimiter), 'vn.ron.mayanh.Check', `http://127.0.0.1:${srv.address().port}`, 'admin12345', goldenFile], { stdio: 'inherit' }).on('exit', (code) => {
  fs.rmSync(tmp, { recursive: true, force: true })
  process.exit(code ?? 1)
})
