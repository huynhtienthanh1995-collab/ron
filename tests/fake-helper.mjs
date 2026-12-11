// Helper giả lập để kiểm thử giao thức JSON-lines giữa app và chương trình điều khiển máy ảnh.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import readline from 'node:readline'
const rl = readline.createInterface({ input: process.stdin })
const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xd9]).toString('base64')
rl.on('line', (line) => {
  const { id, cmd } = JSON.parse(line)
  const out = (o) => process.stdout.write(JSON.stringify({ id, ...o }) + '\n')
  if (cmd === 'connect') out({ ok: true, model: 'FAKE-CAM' })
  else if (cmd === 'liveview') out({ ok: true, jpeg })
  else if (cmd === 'capture') {
    // Giống helper thật: ghi ảnh vào thư mục tạm và trả đường dẫn
    const f = path.join(os.tmpdir(), `rb-fake-${process.pid}-${id}.jpg`)
    fs.writeFileSync(f, Buffer.from(jpeg, 'base64'))
    out({ ok: true, path: f, temp: true })
  }
  else if (cmd === 'disconnect') { out({ ok: true }); process.exit(0) }
  else out({ ok: false, error: 'unknown' })
})
