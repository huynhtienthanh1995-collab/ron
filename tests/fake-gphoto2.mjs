#!/usr/bin/env node
// gphoto2 giả lập để kiểm thử GPhotoDriver.
import fs from 'node:fs'
const args = process.argv.slice(2)
const jpg = (n) => Buffer.from([0xff, 0xd8, n, 0xff, 0xd9])
if (args.includes('--auto-detect')) {
  process.stdout.write('Model                          Port\n------------------------------------------\nPanasonic DC-S1M2              usb:020,005\n')
} else if (args.includes('--capture-movie')) {
  let n = 0
  const t = setInterval(() => process.stdout.write(jpg(n++ % 200)), 20)
  process.on('SIGINT', () => { clearInterval(t); process.exit(0) })
} else if (args.includes('--capture-image-and-download')) {
  const flag = process.env.FAKE_GPHOTO_FAIL_ONCE
  if (flag && fs.existsSync(flag)) {
    fs.unlinkSync(flag)
    process.stdout.write('*** Error (-110: I/O in progress) ***\n')
    process.exit(1)
  }
  const f = args[args.indexOf('--filename') + 1].replace('%C', 'jpg')
  fs.writeFileSync(f, Buffer.from([0xff, 0xd8, 0x42, 0xff, 0xd9]))
  // Giống Lumix S1II: tải ảnh xong nhưng không xoá được ảnh trên thẻ, thoát với mã lỗi.
  if (process.env.FAKE_GPHOTO_DELETE_FAILS) process.exit(1)
} else process.exit(1)
