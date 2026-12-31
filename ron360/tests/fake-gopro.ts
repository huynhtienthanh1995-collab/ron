import fs from 'node:fs'
import http from 'node:http'
import type { AddressInfo } from 'node:net'

/** GoPro giả lập: trả lời đúng các đường dẫn Open GoPro mà app dùng, quay xong thì có thêm một file. */
export async function fakeGopro(clip: string, opts: { dropStop?: number; cut?: boolean } = {}) {
  const calls: string[] = []
  const files = ['GX010001.MP4']
  let encoding = false
  let busy = 0
  let drop = opts.dropStop ?? 0
  const server = http.createServer((req, res) => {
    const url = req.url!
    if (!/state|keep_alive/.test(url)) calls.push(url)
    const json = (o: unknown, code = 200): void => {
      res.writeHead(code, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify(o))
    }
    if (url === '/gopro/camera/state') return json({ status: { 8: Date.now() < busy ? 1 : 0, 10: encoding ? 1 : 0, 70: 83 }, settings: {} })
    if (url === '/gopro/media/list') {
      return json({ id: '1', media: [{ d: '100GOPRO', fs: files.map((n) => ({ n, s: String(fs.statSync(clip).size) })) }] })
    }
    if (url === '/gopro/camera/setting?setting=3&option=1') return json({ error: 1 }, 403)
    if (url === '/gopro/camera/shutter/start') {
      if (encoding) return json({}, 500)
      encoding = true
      return json({})
    }
    if (url === '/gopro/camera/shutter/stop') {
      if (drop-- > 0) return void req.socket.destroy()
      encoding = false
      busy = Date.now() + 400
      files.push(`GX01000${files.length + 1}.MP4`)
      return json({})
    }
    if (url.startsWith('/videos/DCIM/100GOPRO/')) {
      const size = fs.statSync(clip).size
      res.writeHead(200, { 'Content-Length': size })
      if (opts.cut) {
        res.write(fs.readFileSync(clip).subarray(0, 100))
        return void setTimeout(() => res.destroy(), 50)
      }
      return void fs.createReadStream(clip).pipe(res)
    }
    if (url.startsWith('/gopro/camera/')) return json({})
    json({}, 404)
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  return { address: `127.0.0.1:${(server.address() as AddressInfo).port}`, calls, close: () => server.close() }
}
