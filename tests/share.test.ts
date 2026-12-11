import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { ShareServer, pickLanIp, sessionPage } from '../src/main/share'
import type { SessionRecord } from '../src/shared/types'

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rb-share-'))
const rec: SessionRecord = {
  id: 'abc-123', eventId: 'ev', templateId: 't', createdAt: 0, printed: 0,
  compositeFile: path.join(dir, 'ronbooth.jpg'), photoFiles: [path.join(dir, 'anh-1.jpg')]
}
fs.writeFileSync(rec.compositeFile, 'JPEGDATA')
fs.writeFileSync(rec.photoFiles[0], 'P1')
fs.writeFileSync(path.join(dir, 'secret.txt'), 'nope')

const server = new ShareServer((id) => (id === rec.id ? rec : null), () => 'Tiệc <cưới>')
const port = 18000 + Math.floor(Math.random() * 1000)
const base = `http://127.0.0.1:${port}`

beforeAll(() => server.start(port))
afterAll(async () => {
  await server.stop()
  fs.rmSync(dir, { recursive: true, force: true })
})

describe('ShareServer', () => {
  it('trả trang tải ảnh, có thoát ký tự HTML', async () => {
    const r = await fetch(`${base}/s/${rec.id}`)
    expect(r.status).toBe(200)
    const html = await r.text()
    expect(html).toContain('Tiệc &lt;cưới&gt;')
    expect(html).toContain(`/f/${rec.id}/ronbooth.jpg`)
  })

  it('phục vụ file ảnh của lượt chụp', async () => {
    const r = await fetch(`${base}/f/${rec.id}/ronbooth.jpg?dl=1`)
    expect(r.status).toBe(200)
    expect(r.headers.get('content-disposition')).toContain('attachment')
    expect(await r.text()).toBe('JPEGDATA')
  })

  it('không cho đọc file ngoài lượt chụp', async () => {
    expect((await fetch(`${base}/f/${rec.id}/secret.txt`)).status).toBe(404)
    expect((await fetch(`${base}/f/${rec.id}/..%2Fsecret.txt`)).status).toBe(404)
    expect((await fetch(`${base}/s/khong-co`)).status).toBe(404)
  })

  it('pickLanIp ưu tiên 192.168', () => {
    const ip = pickLanIp({
      a: [{ address: '10.0.0.5', family: 'IPv4', internal: false } as os.NetworkInterfaceInfo],
      b: [{ address: '192.168.1.20', family: 'IPv4', internal: false } as os.NetworkInterfaceInfo],
      lo: [{ address: '127.0.0.1', family: 'IPv4', internal: true } as os.NetworkInterfaceInfo]
    })
    expect(ip).toBe('192.168.1.20')
  })

  it('sessionPage liệt kê ảnh in và ảnh lẻ', () => {
    expect(sessionPage(rec, 'x')).toContain('Tải ảnh 1')
  })
})
