import crypto from 'node:crypto'
import fs from 'node:fs'
import http from 'node:http'
import type { AddressInfo } from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
// @ts-expect-error file .mjs không có kiểu
import { createApp, listen } from '../server/app.mjs'
// @ts-expect-error file .mjs không có kiểu
import { folderName } from '../server/guest-files.mjs'
// @ts-expect-error file .mjs không có kiểu
import { jpegSize } from '../server/inbox.mjs'
import type { RemoteSession } from '../src/main/remote'
import { Store } from '../src/main/store'
import { WebAlbum } from '../src/main/web-album'
import { WebInbox } from '../src/main/web-inbox'

const { privateKey } = crypto.generateKeyPairSync('ed25519')
/** Phần đầu JPEG tối thiểu có ghi kích thước, thêm `tag` ở cuối để phân biệt các ảnh. */
const jpeg = (tag: number, w = 800, h = 600): Buffer => Buffer.from([0xff, 0xd8, 0xff, 0xc0, 0, 11, 8, h >> 8, h & 255, w >> 8, w & 255, 1, 1, 0x11, 0, 0xff, 0xda, tag])

let t = 0
let dir = ''
let free = 1e12
let base = ''
let code = ''
let srv: { close(): void; closeAllConnections(): void; address(): AddressInfo }
let session: RemoteSession | null
let web: WebAlbum
let inbox: WebInbox
let got: number[]
let active = 0
let lost: boolean[]
let unreadable: number[]

const post = async (p: string, body: object, headers: Record<string, string> = {}): Promise<{ status: number; j: any }> => {
  const r = await fetch(base + p, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) })
  return { status: r.status, j: await r.json() }
}
const login = async (email: string, machineCode: string): Promise<RemoteSession> => {
  await post('/api/auth/request', { email })
  const { j } = await post('/api/auth/verify', { email, code, machineCode })
  await post('/api/admin/update', { email, company: true }, { authorization: 'Bearer admin12345' })
  return { server: base, email, token: j.token, machineCode }
}
const start = async (port = 0): Promise<void> => {
  srv = await listen(
    createApp({
      dataDir: path.join(dir, 'server'), privateKeyPem: privateKey.export({ type: 'pkcs8', format: 'pem' }), adminPassword: 'admin12345', now: () => t, guestHosts: ['san.ron.vn'], inboxHold: 100, freeBytes: () => free,
      sendMail: async (_to: string, _s: string, text: string) => void (code = /\b\d{6}\b/.exec(text)![0])
    }),
    port
  )
  base = `http://127.0.0.1:${srv.address().port}`
}
const stopServer = (): void => {
  srv.close()
  srv.closeAllConnections()
}
const open = (need: number, title = 'Tiệc'): Promise<string | null> =>
  inbox.open({ title, need }, { photo: (b) => void got.push(b.at(-1)!), active: () => void active++, lost: (on) => void lost.push(on) })
const send = async (url: string, body: Buffer | string, k: string = crypto.randomUUID()): Promise<{ status: number; j: any }> => {
  const r = await fetch(`${url}?k=${k}`, { method: 'POST', body: typeof body === 'string' ? body : new Uint8Array(body) })
  return { status: r.status, j: await r.json() }
}
const until = async (ok: () => boolean): Promise<void> => {
  for (let i = 0; i < 300 && !ok(); i++) await new Promise((r) => setTimeout(r, 10))
  expect(ok()).toBe(true)
}

beforeEach(async () => {
  t = Date.UTC(2026, 11, 25, 3)
  free = 1e12
  got = []
  lost = []
  unreadable = []
  active = 0
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rb-inbox-'))
  await start()
  session = await login('booth@ron.vn', 'AAAA-BBBB-CCCC')
  web = new WebAlbum({ store: new Store(path.join(dir, 'booth')), session: () => session, shrink: (b) => b, thumb: (b) => b })
  inbox = new WebInbox(web, (b) => !unreadable.includes(b.at(-1)!), { lost: 60, retry: 20 })
})
afterEach(() => {
  inbox.close()
  web.stop()
  stopServer()
  fs.rmSync(dir, { recursive: true, force: true })
})

describe('Khách gửi ảnh qua trang web', () => {
  it('khách mở trang, gửi ảnh, booth nhận đủ theo thứ tự; đủ ảnh thì thôi nhận; giữ một bản trên NAS', async () => {
    const url = (await open(2, 'Tiệc <cưới>'))!
    expect(url).toMatch(/\/u\/[\w-]{22}$/)
    const html = await (await fetch(url)).text()
    expect(html).toContain('Tiệc &lt;cưới&gt;')
    expect(html).toContain('Chọn 2 ảnh')
    await until(() => active > 0)
    expect((await send(url, jpeg(1), 'k1')).j).toEqual({ left: 1 })
    // Điện thoại gửi lại đúng ảnh đó vì không thấy trả lời: không tính thêm.
    expect((await send(url, jpeg(1), 'k1')).j).toEqual({ left: 1 })
    expect((await send(url, jpeg(2))).j).toEqual({ left: 0 })
    expect((await send(url, jpeg(3))).status).toBe(409)
    await until(() => got.length === 2)
    expect(got).toEqual([1, 2])
    const kept = path.join(dir, 'server/khach-gui/Tiệc cưới')
    expect(fs.readdirSync(kept)).toHaveLength(2)
    for (const f of fs.readdirSync(kept)) expect(f).toMatch(/^2026-12-25 10\.00\.00 [0-9a-f]{6}\.jpg$/)
    expect(fs.readdirSync(kept).map((f) => fs.readFileSync(path.join(kept, f)).at(-1)).sort()).toEqual([1, 2])
    expect((await fetch(`${base}/khach-gui/`)).status).toBe(404)
  })

  it('ổ đĩa đầy: ảnh vẫn tới booth để in, chỉ không giữ lại được', async () => {
    free = 1e9
    const url = (await open(1))!
    expect((await send(url, jpeg(4))).status).toBe(200)
    await until(() => got.length === 1)
    expect(fs.existsSync(path.join(dir, 'server/khach-gui'))).toBe(false)
  })

  it('tên thư mục an toàn', () => {
    expect(folderName('../../etc: "A/B" ')).toBe('etc A B')
    expect(folderName('  ...')).toBe('Sự kiện chưa đặt tên')
    expect(folderName('@eaDir')).toBe('eaDir')
    expect(Buffer.byteLength(folderName('Tiệc cưới '.repeat(40)))).toBeLessThanOrEqual(120)
  })

  it('rời màn hình hoặc mở lượt mới thì link cũ hết hiệu lực', async () => {
    const a = (await open(1))!
    const b = (await open(1))!
    expect((await fetch(a)).status).toBe(410)
    expect((await fetch(b)).status).toBe(200)
    inbox.close()
    await new Promise((r) => setTimeout(r, 80))
    expect((await fetch(b)).status).toBe(410)
    expect((await send(b, jpeg(1))).status).toBe(410)
    expect(got).toEqual([])
  })

  it('đóng màn hình ngay lúc đang mở: không để lại link', async () => {
    const p = open(1)
    inbox.close()
    expect(await p).toBeNull()
  })

  it('từ chối file không phải ảnh, ảnh khổng lồ, file quá lớn, link lạ, gửi quá nhiều lần', async () => {
    const url = (await open(1))!
    expect((await send(url, 'hello')).status).toBe(415)
    expect((await send(url, Buffer.from([0xff, 0xd8, 0xff, 0xd9]))).status).toBe(415)
    expect((await send(url, jpeg(1, 60000, 60000))).status).toBe(415)
    expect((await send(`${base}/u/${'x'.repeat(22)}`, jpeg(1))).status).toBe(410)
    const big = await fetch(url, { method: 'POST', body: new Uint8Array(11e6) }).then((r) => r.status, () => 413)
    expect(big).toBe(413)
    let last = 0
    for (let i = 0; i < 100; i++) last = (await send(url, 'x')).status
    expect(last).toBe(429)
    expect(got).toEqual([])
  })

  it('ảnh booth không mở được thì trả lại chỗ cho ảnh khác', async () => {
    unreadable = [7]
    const url = (await open(1))!
    expect((await send(url, jpeg(7))).status).toBe(200)
    for (let i = 0; i < 100 && (await send(url, jpeg(8))).status === 409; i++) await new Promise((r) => setTimeout(r, 20))
    await until(() => got.length === 1)
    expect(got).toEqual([8])
    const kept = path.join(dir, 'server/khach-gui/Tiệc')
    await until(() => fs.readdirSync(kept).length === 1)
  })

  it('máy chủ mất rồi có lại: báo đổi mã, sau đó mã cũ dùng tiếp được', async () => {
    const url = (await open(2))!
    await send(url, jpeg(1))
    await until(() => got.length === 1)
    const port = srv.address().port
    stopServer()
    await until(() => lost.at(-1) === true)
    await start(port)
    await until(() => lost.at(-1) === false)
    expect((await send(url, jpeg(2))).j.left).toBe(0)
    await until(() => got.length === 2)
    expect(got).toEqual([1, 2])
  })

  it('mất mạng, chưa đăng nhập hoặc tài khoản không được phép: trả null để dùng mã trong Wi‑Fi', async () => {
    await post('/api/admin/update', { email: 'booth@ron.vn', company: false }, { authorization: 'Bearer admin12345' })
    expect(await open(1)).toBeNull()
    const s = session
    session = null
    expect(await open(1)).toBeNull()
    session = s
    stopServer()
    expect(await open(1)).toBeNull()
  })

  it('booth ngừng hỏi thì link tự hết hạn; booth khác không lấy được ảnh', async () => {
    const who = { email: session!.email, token: session!.token, machineCode: session!.machineCode }
    const id = 'a'.repeat(22)
    await post('/api/web/inbox', { ...who, id, need: 1 })
    expect((await send(`${base}/u/${id}`, jpeg(1))).status).toBe(200)
    const other = await login('khac@ron.vn', 'DDDD-DDDD-DDDD')
    const get = (s: RemoteSession): Promise<Response> => fetch(`${base}/api/web/inbox?id=${id}&ack=0`, { headers: { 'x-booth': Buffer.from(JSON.stringify({ email: s.email, token: s.token, machineCode: s.machineCode })).toString('base64url') } })
    expect((await get(other)).status).toBe(410)
    expect((await post('/api/web/inbox', { email: other.email, token: other.token, machineCode: other.machineCode, id, need: 1 })).status).toBe(409)
    expect((await fetch(`${base}/api/web/inbox?id=${id}`)).status).toBe(401)
    expect((await get(session!)).status).toBe(200)
    t += 91000
    expect((await fetch(`${base}/u/${id}`)).status).toBe(410)
    expect((await get(session!)).status).toBe(410)
  })

  it('tên miền của khách mở được trang gửi ảnh, không mở được đường của booth', async () => {
    const url = (await open(1))!
    const as = (p: string, method = 'GET', body?: Buffer): Promise<number> =>
      new Promise((ok, bad) => http.request(base + p, { method, headers: { host: 'san.ron.vn' } }, (r) => (r.resume(), ok(r.statusCode!))).on('error', bad).end(body))
    const p = new URL(url).pathname
    expect(await as(p)).toBe(200)
    expect(await as(`${p}/x`)).toBe(404)
    expect(await as(p, 'DELETE')).toBe(404)
    expect(await as('/api/web/inbox?id=x')).toBe(404)
    expect(await as('/admin')).toBe(404)
    expect(await as(`${p}?k=1`, 'POST', jpeg(5))).toBe(200)
    await until(() => got.length === 1)
  })

  it('đọc kích thước JPEG', () => {
    expect(jpegSize(jpeg(1, 2400, 1800))).toEqual({ width: 2400, height: 1800 })
    expect(jpegSize(Buffer.from('GIF89a'))).toBeNull()
  })
})
