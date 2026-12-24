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

  it('GIF từ khung: trang chờ khi đang tạo, có rồi thì hiện và tải được', async () => {
    expect(sessionPage(rec, 'x')).not.toMatch(/GIF/)
    expect(sessionPage({ ...rec, createdAt: Date.now(), gifPending: true }, 'x')).toContain('id="gw"')
    expect(sessionPage({ ...rec, createdAt: Date.now() - 3600_000, gifPending: true }, 'x')).not.toContain('id="gw"')
    const url = `${base}/f/${rec.id}/ronbooth-gif.gif`
    const gifFile = path.join(dir, 'ronbooth-gif.gif')
    fs.writeFileSync(gifFile, 'GIFDATA')
    expect((await fetch(url)).status).toBe(404)
    rec.gifFile = gifFile
    try {
      const r = await fetch(url)
      expect(r.headers.get('content-type')).toBe('image/gif')
      expect(await r.text()).toBe('GIFDATA')
      const html = sessionPage(rec, 'x')
      expect(html).toContain('Tải ảnh động (GIF)')
      expect(html).not.toContain('id="gw"')
    } finally {
      delete rec.gifFile
    }
  })
})

describe('ShareServer nhận ảnh từ điện thoại', () => {
  const up = new ShareServer(() => null, () => '')
  const port2 = port + 1
  const got: Buffer[] = []
  let url = ''
  beforeAll(async () => {
    await up.start(port2)
    const u = up.openInbox('Tiệc <cưới>', (b) => got.push(b))
    expect(u).toMatch(/\/u\/[\w-]+$/)
    // Địa chỉ trả về dùng IP mạng LAN; khi thử thì gọi qua 127.0.0.1.
    url = `http://127.0.0.1:${port2}${new URL(u!).pathname}`
  })
  afterAll(() => up.stop())

  it('trả trang chọn ảnh, có thoát ký tự HTML', async () => {
    const r = await fetch(url)
    expect(r.status).toBe(200)
    const html = await r.text()
    expect(html).toContain('Tiệc &lt;cưới&gt;')
    expect(html).toContain('type="file"')
  })

  it('nhận ảnh JPEG và báo cho app', async () => {
    const jpeg = Buffer.from([0xff, 0xd8, 1, 2, 3, 0xff, 0xd9])
    const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'image/jpeg' }, body: jpeg })
    expect(r.status).toBe(200)
    expect(got.at(-1)).toEqual(jpeg)
  })

  it('từ chối thứ không phải JPEG', async () => {
    const r = await fetch(url, { method: 'POST', body: 'hello' })
    expect(r.status).toBe(415)
  })

  it('mã sai hoặc hộp đã đóng thì báo hết hạn', async () => {
    expect((await fetch(`http://127.0.0.1:${port2}/u/khongphai`)).status).toBe(410)
    up.closeInbox()
    const r = await fetch(url, { method: 'POST', body: Buffer.from([0xff, 0xd8, 0]) })
    expect(r.status).toBe(410)
  })
})
