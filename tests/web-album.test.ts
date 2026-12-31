import { execFileSync } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import http from 'node:http'
import type { AddressInfo } from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
// @ts-expect-error file .mjs không có kiểu
import { createApp, listen } from '../server/app.mjs'
import type { RemoteSession } from '../src/main/remote'
import { Store } from '../src/main/store'
import { hasExifRotation, keepQrChoice, WebAlbum } from '../src/main/web-album'
import type { SessionRecord } from '../src/shared/types'

const DAY = 86400000
const M = 'AAAA-BBBB-CCCC'
const { privateKey } = crypto.generateKeyPairSync('ed25519')
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3])
const jpg = `data:image/jpeg;base64,${JPEG.toString('base64')}`
const gif = `data:image/gif;base64,${Buffer.from('GIF89a-data').toString('base64')}`

let t = 0
let free = 1e12
let guestReply = ''
let partMax = 500e6
let dir = ''
let base = ''
let code = ''
let app: { sweep(): Promise<void> }
let srv: { close(): void; closeAllConnections(): void; address(): AddressInfo }
let session: RemoteSession | null
let store: Store
let web: WebAlbum

const post = async (p: string, body: object, headers: Record<string, string> = {}): Promise<{ status: number; j: any }> => {
  const r = await fetch(base + p, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) })
  return { status: r.status, j: await r.json() }
}
const admin = (body: object): ReturnType<typeof post> => post('/api/admin/update', body, { authorization: 'Bearer admin12345' })
const login = async (email: string, machineCode: string): Promise<RemoteSession> => {
  await post('/api/auth/request', { email })
  const { j } = await post('/api/auth/verify', { email, code, machineCode })
  return { server: base, email, token: j.token, machineCode }
}
const start = async (port = 0): Promise<void> => {
  const h = createApp({
    dataDir: path.join(dir, 'server'), privateKeyPem: privateKey.export({ type: 'pkcs8', format: 'pem' }), adminPassword: 'admin12345', now: () => t, freeBytes: () => free, checkGuest: async () => guestReply, guestHosts: ['san.ron.vn'], partMax,
    sendMail: async (_to: string, _s: string, text: string) => void (code = /\b\d{6}\b/.exec(text)![0])
  })
  app = h
  srv = await listen(h, port)
  base = `http://127.0.0.1:${srv.address().port}`
}
const stopServer = (): void => {
  srv.close()
  srv.closeAllConnections()
}
const newWeb = (): WebAlbum => new WebAlbum({ store, session: () => session, shrink: (b) => b, thumb: (b) => b, wait: (ms) => Math.min(ms, 30) })
const shoot = (over = {}): SessionRecord => store.saveSession({ eventId: store.listEvents()[0].id, templateId: 't', composite: jpg, photos: [jpg, jpg], ...over })
const idle = async (): Promise<void> => {
  for (let i = 0; i < 200 && web.status().waiting; i++) await new Promise((r) => setTimeout(r, 10))
  expect(web.status().waiting).toBe(0)
}
const page = async (url: string): Promise<{ status: number; html: string; headers: Headers }> => {
  const r = await fetch(url)
  return { status: r.status, html: await r.text(), headers: r.headers }
}

beforeEach(async () => {
  t = Date.UTC(2026, 11, 24, 3)
  free = 1e12
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rb-web-'))
  await start()
  session = await login('booth@ron.vn', M)
  await admin({ email: 'booth@ron.vn', company: true })
  store = new Store(path.join(dir, 'booth'))
  web = newWeb()
})
afterEach(() => {
  web.stop()
  stopServer()
  fs.rmSync(dir, { recursive: true, force: true })
})

describe('Trang web tải ảnh', () => {
  it('đưa ảnh lên, khách mở trang và tải được, mỗi lượt một mã riêng', async () => {
    store.saveEvent({ ...store.listEvents()[0], name: 'Cưới <Lan>' })
    const a = shoot()
    const { url, note } = await web.link(a.id)
    expect(note).toBeNull()
    expect(url).toMatch(/\/a\/[A-Za-z0-9_-]{22}$/)
    await idle()
    const p = await page(url!)
    expect(p.status).toBe(200)
    expect(p.html).toContain('Cưới &lt;Lan&gt;')
    expect(p.html).toContain('3 ảnh')
    expect(p.headers.get('x-robots-tag')).toContain('noindex')
    const f = await fetch(`${url}/ronbooth.jpg?dl=1`)
    expect(f.headers.get('content-disposition')).toContain('attachment')
    expect(Buffer.from(await f.arrayBuffer())).toEqual(JPEG)
    // Mở lại thì vẫn mã cũ; lượt khác mã khác.
    expect((await web.link(a.id)).url).toBe(url)
    expect((await web.link(shoot().id)).url).not.toBe(url)
  })

  it('khách tắt trang khi ảnh đang tải: máy chủ đóng file, không để dồn lại', async () => {
    const { url } = await web.link(shoot().id)
    await idle()
    const id = url!.split('/').at(-1)!
    // Ảnh đủ lớn để chưa gửi xong lúc khách tắt trang.
    fs.appendFileSync(path.join(dir, 'server', 'albums', id, 'ronbooth.jpg'), Buffer.alloc(20e6))
    const opened = vi.spyOn(fs, 'createReadStream')
    try {
      await Promise.all(Array.from({ length: 20 }, () => new Promise<void>((done) => {
        const r = http.get(`${base}/a/${id}/ronbooth.jpg`, (m) => m.once('data', () => {
          r.destroy()
          done()
        }))
        r.on('error', () => undefined)
      })))
      expect(opened).toHaveBeenCalledTimes(20)
      await vi.waitFor(() => expect(opened.mock.results.filter((x) => !x.value.closed)).toHaveLength(0), 3000)
      const whole = await fetch(`${base}/a/${id}/ronbooth.jpg`)
      expect((await whole.arrayBuffer()).byteLength).toBe(20e6 + JPEG.length)
    } finally {
      opened.mockRestore()
    }
  })

  it('GIF tạo xong sau thì tự thêm vào trang, trong lúc đó trang báo đang chờ', async () => {
    const a = shoot({ gifPending: true })
    const { url } = await web.link(a.id)
    // GIF chưa có nên lượt này gửi xong phần ảnh.
    await idle()
    expect((await page(url!)).html).toContain('Đang đưa thêm ảnh')
    web.changed(store.addGif(a.eventId, a.id, gif)!)
    await idle()
    const p = await page(url!)
    expect(p.html).toContain('ronbooth-gif.gif')
    expect(p.html).not.toContain('Đang đưa thêm ảnh')
  })

  it('không đọc được file khác, mã lạ thì trang chờ', async () => {
    const { url } = await web.link(shoot().id)
    await idle()
    for (const f of ['meta.json', '..%2f..%2fdb.json', '%2e%2e/%2e%2e/db.json', 'anh-9.jpg']) expect((await fetch(`${url}/${f}`)).status).toBe(404)
    const other = await page(`${base}/a/${'x'.repeat(22)}`)
    expect(other.status).toBe(404)
    expect(other.html).toContain('Ảnh đang được đưa lên')
    expect((await page(`${base}/a/ngan`)).html).toContain('Link không đúng')
  })

  it('mất mạng vẫn có mã QR; mở lại app và có mạng thì ảnh tự lên', async () => {
    const port = Number(new URL(base).port)
    stopServer()
    const { url, note } = await web.link(shoot().id)
    expect(url).toBeTruthy()
    expect(note).toContain('mạng')
    expect(web.status().waiting).toBe(1)
    web.stop()
    await start(port)
    web = newWeb()
    void web.run()
    await idle()
    expect((await page(url!)).html).toContain('3 ảnh')
  })

  it('có mạng lại khi app vẫn chạy: tự gửi, lượt sau không bị lượt trước chặn', async () => {
    const port = Number(new URL(base).port)
    stopServer()
    const a = await web.link(shoot().id)
    const b = await web.link(shoot().id)
    await start(port)
    await idle()
    for (const x of [a, b]) expect((await page(x.url!)).html).toContain('3 ảnh')
    expect(web.status().error).toBeUndefined()
  })

  it('mặc định không tự xoá; ảnh đưa lên bằng bản cũ (có hạn 30 ngày) cũng được giữ', async () => {
    const { url } = await web.link(shoot().id)
    await idle()
    const id = url!.split('/').at(-1)!
    const file = path.join(dir, 'server/albums', id, 'meta.json')
    // Bản ghi của máy chủ trước 0.1.21.
    fs.writeFileSync(file, JSON.stringify({ ...JSON.parse(fs.readFileSync(file, 'utf8')), expiresAt: t + 30 * DAY }))
    const who = { email: session!.email, token: session!.token, machineCode: session!.machineCode }
    // App cũ vẫn gửi số ngày mặc định.
    const old = 'o'.repeat(22)
    await post('/api/web/album', { ...who, id: old, days: 30, files: ['ronbooth.jpg'] })
    t += 2000 * DAY
    await app.sweep()
    const p = await page(url!)
    expect(p.status).toBe(200)
    expect(p.html).not.toContain('được giữ đến')
    expect((await fetch(`${url}/ronbooth.jpg`)).status).toBe(200)
    expect((await post('/api/web/album', { ...who, id: old, files: ['ronbooth.jpg'] })).status).toBe(200)
    // Đổi sang có hạn chỉ áp dụng cho lượt mới.
    store.setSettings({ share: { ...store.getSettings().share, webKeepDays: 7 } })
    const a = store.listSessions(store.listEvents()[0].id)[0]
    await web.link(a.id)
    await idle()
    t += 8 * DAY
    expect((await page(url!)).status).toBe(200)
  })

  it('ổ đĩa sắp đầy: ngừng nhận gọn gàng, trang quản lý báo, có chỗ lại thì tự gửi tiếp', async () => {
    const disk = async (): Promise<any> => (await fetch(`${base}/api/admin/disk`, { headers: { authorization: 'Bearer admin12345' } })).json()
    expect(await disk()).toMatchObject({ low: false, full: false })
    const a = shoot()
    const { url } = await web.link(a.id)
    await idle()
    free = 4e9
    expect(await disk()).toMatchObject({ low: true, full: true })
    expect((await web.link(shoot().id)).url).toBeNull()
    store.addGif(a.eventId, a.id, gif)
    web.changed(store.getSession(a.eventId, a.id)!)
    await new Promise((r) => setTimeout(r, 80))
    expect(web.status()).toMatchObject({ waiting: 1, error: expect.stringContaining('sắp đầy') })
    expect((await page(url!)).status).toBe(200)
    free = 50e9
    expect(await disk()).toMatchObject({ low: true, full: false })
    await idle()
  })

  it('tải tất cả ảnh của sự kiện: cần mật khẩu, zip đúng, chia phần, đổi mật khẩu thì khoá cũ hết dùng', async () => {
    const auth = { authorization: 'Bearer admin12345' }
    const ev = store.listEvents()[0]
    const first = shoot()
    await web.link(first.id)
    await idle()
    t += 5000
    const { url } = await web.eventLink(ev.id)
    const id = url!.split('/').at(-1)!
    const unlock = (password: string): ReturnType<typeof post> => post(`/e/${id}/key`, { password })
    expect((await page(url!)).html).not.toContain('Tải tất cả ảnh')
    expect((await unlock('')).status).toBe(404)
    expect(await web.eventPassword(ev.id, 'abc')).toContain('6 ký tự')
    expect(await web.eventPassword(ev.id, 'tiec-cuoi')).toBeNull()
    expect((await web.eventLink(ev.id)).download).toBe(true)
    expect((await page(url!)).html).toContain('Tải tất cả ảnh')
    expect(fs.readFileSync(path.join(dir, 'server/album-events', `${id}.json`), 'utf8')).not.toContain('tiec-cuoi')
    expect((await unlock('sai-roi')).status).toBe(403)
    const one = (await unlock('tiec-cuoi')).j
    expect(one.parts).toMatchObject([{ shots: 1, files: 3 }])
    const get = (p: number, k: string): Promise<Response> => fetch(`${url}/zip?p=${p}&k=${encodeURIComponent(k)}`)
    const r = await get(1, one.key)
    expect(r.headers.get('content-type')).toBe('application/zip')
    const zip = Buffer.from(await r.arrayBuffer())
    expect(zip.length).toBe(one.parts[0].size)
    expect(Number(r.headers.get('content-length'))).toBe(zip.length)
    const file = path.join(dir, 'a.zip')
    fs.writeFileSync(file, zip)
    const list = execFileSync('python3', ['-I', '-c', 'import sys,zipfile;z=zipfile.ZipFile(sys.argv[1]);print(z.testzip());print(chr(10).join(z.namelist()))', file]).toString().trim().split(/\r?\n/)
    expect(list[0]).toBe('None')
    expect(list.slice(1).map((n) => n.replace(/\d{4}-\d\d-\d\d_\d\d\.\d\d\.\d\d_[0-9a-f]{6}/, 'X'))).toEqual(['anh-in/X.jpg', 'anh-le/X_1.jpg', 'anh-le/X_2.jpg'])
    expect((await get(2, one.key)).status).toBe(404)
    expect((await get(1, one.key.replace(/^\d+/, (n: string) => String(Number(n) + 1)))).status).toBe(403)
    expect((await get(1, '')).status).toBe(403)

    // Lượt đã xoá không còn trong zip.
    const second = shoot()
    await web.link(second.id)
    await idle()
    expect((await unlock('tiec-cuoi')).j.parts[0].shots).toBe(2)
    web.removed(store.getSession(second.eventId, second.id)!)
    await idle()
    expect((await unlock('tiec-cuoi')).j.parts[0].shots).toBe(1)

    // Đổi link thì mật khẩu đi theo; đặt lại từ trang quản lý; khoá cũ hết dùng.
    const events = async (): Promise<any> => (await fetch(`${base}/api/admin/web-events`, { headers: auth })).json()
    expect((await events()).events).toMatchObject([{ id, count: 1, locked: true }])
    expect((await post('/api/admin/web-password', { id, password: 'moi-tinh' })).status).toBe(401)
    expect((await post('/api/admin/web-password', { id, password: 'moi-tinh' }, auth)).status).toBe(200)
    expect((await get(1, one.key)).status).toBe(403)
    const next = (await web.renewEvent(ev.id)).url!.split('/').at(-1)!
    expect((await post(`/e/${next}/key`, { password: 'moi-tinh' })).status).toBe(200)
    expect((await unlock('moi-tinh')).status).toBe(404)
    expect((await events()).events.map((e: any) => e.id)).toEqual([next])

    // Dò mật khẩu bị chặn, 15 phút sau mở lại; tắt thì hết nút.
    let last = 0
    for (let i = 0; i < 21; i++) last = (await post(`/e/${next}/key`, { password: 'x' })).status
    expect(last).toBe(429)
    expect((await post(`/e/${next}/key`, { password: 'moi-tinh' })).status).toBe(429)
    t += 16 * 60000
    expect((await post(`/e/${next}/key`, { password: 'moi-tinh' })).status).toBe(200)
    expect(await web.eventPassword(ev.id, '')).toBeNull()
    expect((await post(`/e/${next}/key`, { password: 'moi-tinh' })).status).toBe(404)
    // Băm mật khẩu hơn 20 lần và mở Python: máy Windows của GitHub mất 3 đến 5 giây, sát mức mặc định 5 giây.
  }, 20000)

  it('album lớn chia thành nhiều phần, mỗi lượt chụp nằm trọn trong một phần', async () => {
    partMax = 3 * JPEG.length
    stopServer()
    await start(Number(new URL(base).port))
    partMax = 500e6
    const ev = store.listEvents()[0]
    for (let i = 0; i < 3; i++) await web.link(shoot().id)
    await idle()
    const { url } = await web.eventLink(ev.id)
    await web.eventPassword(ev.id, 'tiec-cuoi')
    const { j } = await post(new URL(url!).pathname + '/key', { password: 'tiec-cuoi' })
    expect(j.parts.map((p: any) => p.shots)).toEqual([1, 1, 1])
    const r = await fetch(`${url}/zip?p=3&k=${encodeURIComponent(j.key)}`)
    expect((await r.arrayBuffer()).byteLength).toBe(j.parts[2].size)
    expect(decodeURIComponent(r.headers.get('content-disposition')!)).toContain('phần 3.zip')
  })

  it('đặt số ngày giữ ảnh: hết hạn thì xoá hẳn ảnh trên máy chủ', async () => {
    store.setSettings({ share: { ...store.getSettings().share, webKeepDays: 7 } })
    const { url } = await web.link(shoot().id)
    await idle()
    const id = url!.split('/').at(-1)!
    t += 7 * DAY - 1000
    expect((await page(url!)).status).toBe(200)
    t += 2000
    await app.sweep()
    expect(fs.readdirSync(path.join(dir, 'server/albums', id))).toEqual(['meta.json'])
    expect((await page(url!)).html).toContain('quá thời gian lưu')
    expect((await fetch(`${url}/ronbooth.jpg`)).status).toBe(404)
    t += 200 * DAY
    await app.sweep()
    expect(fs.readdirSync(path.join(dir, 'server/albums'))).toEqual([])
  })

  it('xoá ảnh trên booth thì ảnh trên web mất theo và không lên lại', async () => {
    const a = shoot()
    const { url } = await web.link(a.id)
    await idle()
    web.removed(store.getSession(a.eventId, a.id)!)
    await idle()
    expect((await page(url!)).status).toBe(410)
    const again = await web.link(a.id)
    expect(again.url).toBeNull()
    expect((await fetch(`${url}/ronbooth.jpg`)).status).toBe(404)
  })

  it('chỉ nhận ảnh từ tài khoản của công ty, đúng booth, đúng loại file', async () => {
    const { url } = await web.link(shoot().id)
    await idle()
    const id = url!.split('/').at(-1)!
    const guest = await login('la@gmail.com', 'DDDD-DDDD-DDDD')
    const who = { email: guest.email, token: guest.token, machineCode: guest.machineCode }
    expect((await post('/api/web/album', { ...who, id: 'y'.repeat(22), files: ['ronbooth.jpg'] })).status).toBe(403)
    // Tài khoản lạ không xoá được, cũng không tạo được rác trên máy chủ.
    expect((await post('/api/web/remove', { ...who, id })).status).toBe(409)
    await post('/api/web/remove', { ...who, id: 'z'.repeat(22) })
    expect(fs.existsSync(path.join(dir, 'server/albums', 'z'.repeat(22)))).toBe(false)
    expect((await post('/api/web/album', { id, files: ['ronbooth.jpg'] })).status).toBe(401)
    await admin({ email: guest.email, company: true })
    expect((await post('/api/web/album', { ...who, id, files: ['ronbooth.jpg'] })).status).toBe(409)
    expect((await post('/api/web/album', { ...who, id: 'y'.repeat(22), files: ['../../db.json'] })).status).toBe(400)
    await post('/api/web/album', { ...who, id: 'y'.repeat(22), files: ['ronbooth.jpg'] })
    const x = { 'x-booth': Buffer.from(JSON.stringify(who)).toString('base64url') }
    const put = (i: string, n: string, body: string | Uint8Array): Promise<Response> => fetch(`${base}/api/web/file?id=${i}&name=${n}`, { method: 'POST', headers: x, body: body as never })
    expect((await put('y'.repeat(22), 'ronbooth.jpg', '<html>')).status).toBe(400)
    expect((await put('y'.repeat(22), 'anh-1.jpg', new Uint8Array(JPEG))).status).toBe(410)
    expect((await put(id, 'ronbooth.jpg', new Uint8Array(JPEG))).status).toBe(410)
  })

  it('máy chủ không nhận thì trả lý do để app quay về mã trong Wi‑Fi', async () => {
    await admin({ email: 'booth@ron.vn', company: false })
    expect((await web.link(shoot().id)).url).toBeNull()
    expect(web.status().error).toContain('Máy của công ty')
    await admin({ email: 'booth@ron.vn', company: true })
    free = 1e9
    expect((await web.link(shoot().id)).url).toBeNull()
    expect(web.status().error).toContain('đầy')
    session = null
    expect((await web.link(shoot().id)).url).toBeNull()
  })

  it('booth rớt mạng giữa lúc gửi ảnh không làm tắt máy chủ', async () => {
    const { url } = await web.link(shoot().id)
    await idle()
    const { email, token, machineCode } = session!
    const http = await import('node:http')
    await new Promise<void>((done) => {
      const r = http.request(`${base}/api/web/file?id=${url!.split('/').at(-1)}&name=ronbooth.jpg`, {
        method: 'POST',
        headers: { 'content-length': 100000, 'x-booth': Buffer.from(JSON.stringify({ email, token, machineCode })).toString('base64url') }
      })
      r.on('error', () => done())
      r.write(JPEG)
      setTimeout(() => r.destroy(new Error('rớt mạng')), 50)
    })
    await new Promise((r) => setTimeout(r, 50))
    expect((await page(url!)).status).toBe(200)
  })

  it('album cả sự kiện gom các lượt đã lên web, mới nhất trước, có ảnh nhỏ', async () => {
    const ev = store.listEvents()[0]
    const a = shoot()
    const b = store.saveSession({ eventId: ev.id, templateId: '', composite: gif, photos: [], kind: 'boomerang' })
    const la = await web.link(a.id)
    const lb = await web.link(b.id)
    await idle()
    const { url, note } = await web.eventLink(ev.id)
    expect(note).toBeNull()
    expect(url).toMatch(/\/e\/[A-Za-z0-9_-]{22}$/)
    const p = await page(url!)
    expect(p.html).toContain('2 lượt chụp')
    const [ia, ib] = [la, lb].map((x) => x.url!.split('/').at(-1)!)
    expect(p.html).toContain(`/a/${ia}/thumb.jpg`)
    expect(p.html).toContain(`/a/${ib}/ronbooth-boomerang.gif`)
    expect((await fetch(`${base}/a/${ia}/thumb.jpg`)).status).toBe(200)
    // Trang của từng khách không lộ link album và không tính ảnh nhỏ.
    const one = await page(la.url!)
    expect(one.html).not.toContain(url!.split('/').at(-1)!)
    expect(one.html).toContain('3 ảnh')
    // Xoá một lượt thì mất khỏi album.
    web.removed(store.getSession(ev.id, a.id)!)
    await idle()
    expect((await page(url!)).html).toContain('1 lượt chụp')
    t += 400 * DAY
    expect((await page(url!)).html).toContain('1 lượt chụp')
  })

  it('lượt đã lên web từ bản cũ được đưa vào album, sự kiện khác không lẫn', async () => {
    const ev = store.listEvents()[0]
    const a = shoot()
    await web.link(a.id)
    await idle()
    // Giả như bản cũ: chưa có album.
    fs.rmSync(path.join(dir, 'booth/web-events.json'))
    const { url } = await web.eventLink(ev.id)
    await idle()
    expect((await page(url!)).html).toContain('1 lượt chụp')
    const other = store.saveEvent({ ...ev, id: 'ev-khac', name: 'Khác' })
    const o = await web.eventLink(other.id)
    expect(o.url).not.toBe(url)
    expect((await page(o.url!)).html).toContain('Chưa có ảnh')
  })

  it('đổi link album: link cũ thôi mở được, ảnh cũ và mới đều vào link mới', async () => {
    const ev = store.listEvents()[0]
    await web.link(shoot().id)
    await idle()
    const old = (await web.eventLink(ev.id)).url!
    const next = (await web.renewEvent(ev.id)).url!
    expect(next).not.toBe(old)
    expect((await page(old)).status).toBe(410)
    const b = shoot()
    await web.link(b.id)
    await idle()
    expect((await page(next)).html).toContain('2 lượt chụp')
    web.removed(store.getSession(ev.id, b.id)!)
    await idle()
    expect((await page(next)).html).toContain('1 lượt chụp')
  })

  it('album: hiện dần, mất mạng vẫn có link, tài khoản khác không chiếm được mã', async () => {
    const ev = store.listEvents()[0]
    const { url } = await web.eventLink(ev.id)
    const id = url!.split('/').at(-1)!
    const file = path.join(dir, 'server/album-events', `${id}.json`)
    const e = JSON.parse(fs.readFileSync(file, 'utf8'))
    e.items = Array.from({ length: 61 }, (_, i) => ({ id: String(i).padStart(22, '0'), pic: 'thumb.jpg', at: i, until: t - DAY }))
    fs.writeFileSync(file, JSON.stringify(e))
    const count = async (q = ''): Promise<number> => (await page(url! + q)).html.match(/<li /g)!.length
    expect(await count()).toBe(60)
    expect((await page(url!)).html).toContain('?n=120">Xem thêm ảnh')
    // Mở ảnh rồi quay lại thì đủ số ảnh đang xem; link cũ còn ?p= vẫn mở được.
    expect(await count('?n=61')).toBe(61)
    expect(await count('?p=2')).toBe(61)
    expect(await count('?n=-5&p=abc')).toBe(60)
    expect((await page(`${url}?n=61`)).html).toContain('id="rest" aria-label="Xem thêm" hidden')
    const g = await login('khac@gmail.com', 'EEEE-EEEE-EEEE')
    const who = { email: g.email, token: g.token, machineCode: g.machineCode }
    expect((await post('/api/web/event', { ...who, id })).status).toBe(403)
    await admin({ email: g.email, company: true })
    expect((await post('/api/web/event', { ...who, id })).status).toBe(409)
    await post('/api/web/event', { ...who, id: 'k'.repeat(22), old: id })
    expect((await page(url!)).html).toContain('61 lượt chụp')
    stopServer()
    const off = await web.eventLink(ev.id)
    expect(off.url).toBe(url)
    expect(off.note).toContain('Mạng')
    await start()
  })

  it('tên miền riêng của khách: mã QR đổi theo, link cũ còn dùng, không mở được trang quản lý', async () => {
    const http = await import('node:http')
    const as = (host: string, p: string, method = 'GET'): Promise<{ status: number; body: string }> =>
      new Promise((ok, bad) => {
        const r = http.request(base + p, { method, headers: { host } }, (res) => {
          let body = ''
          res.on('data', (c) => (body += c)).on('end', () => ok({ status: res.statusCode!, body }))
        })
        r.on('error', bad).end()
      })
    const save = (body: object): ReturnType<typeof post> => post('/api/admin/guest-url', body, { authorization: 'Bearer admin12345' })
    const a = shoot()
    const before = (await web.link(a.id)).url!
    await idle()
    for (const url of ['http://anh.ron.vn', 'https://anh.ron.vn/x', 'abc']) expect((await save({ url })).status).toBe(400)
    // Không cho đặt trùng địa chỉ booth đang gọi vào, nếu không mọi booth sẽ mất kết nối.
    expect((await save({ url: '127.0.0.1' })).status).toBe(400)
    expect((await post('/api/admin/guest-url', { url: 'anh.ron.vn' })).status).toBe(401)
    guestReply = 'máy khác'
    expect((await save({ url: 'anh.ron.vn' })).j.ok).toBe(false)
    guestReply = (await (await fetch(`${base}/api/guest-check`)).json()).token
    expect((await save({ url: 'anh.ron.vn' })).j).toEqual({ ok: true, guestUrl: 'https://anh.ron.vn' })
    const { url } = await web.link(a.id)
    const id = before.split('/').at(-1)
    expect(url).toBe(`https://anh.ron.vn/a/${id}`)
    expect((await web.eventLink(a.eventId)).url).toMatch(/^https:\/\/anh\.ron\.vn\/e\//)
    expect((await page(before)).status).toBe(200)
    expect((await as('anh.ron.vn', `/a/${id}`)).body).toContain('3 ảnh')
    for (const p of ['/', '/admin', '/api/setup', '/api/update?platform=win-x64']) expect((await as('anh.ron.vn', p)).status).toBe(404)
    expect((await as('anh.ron.vn', '/api/auth/request', 'POST')).status).toBe(404)
    expect((await fetch(`${base}/admin`)).status).toBe(200)
    // Tên miền khai báo sẵn bị chặn cả khi chưa đặt làm địa chỉ mã QR.
    for (const h of ['san.ron.vn', 'SAN.ron.vn:443', 'san.ron.vn.']) {
      expect((await as(h, '/admin')).status).toBe(404)
      expect((await as(h, '/api/admin/customers')).status).toBe(404)
      expect((await as(h, `/a/${id}`)).status).toBe(200)
      expect((await as(h, '/api/admin/disk')).status).toBe(404)
      // Trang tải tất cả ảnh mở được trên tên miền của khách.
      expect((await as(h, `/e/${'x'.repeat(22)}/key`, 'POST')).body).toContain('không cho tải tất cả')
      expect((await as(h, `/e/${'x'.repeat(22)}/zip`)).status).toBe(403)
    }
    // Mất mạng và mở lại app vẫn nhớ tên miền.
    const port = Number(new URL(base).port)
    stopServer()
    web.stop()
    web = newWeb()
    expect((await web.link(shoot().id)).url).toMatch(/^https:\/\/anh\.ron\.vn\/a\//)
    await start(port)
    await idle()
    expect((await save({ url: '' })).j.guestUrl).toBe('')
    expect((await web.link(a.id)).url).toBe(before)
  })

  it('giữ trước mã để in QR lên ảnh: ảnh lên đúng trang đó, mất mạng vẫn có mã', async () => {
    expect(await web.reserve()).toBeNull()
    store.setSettings({ share: { ...store.getSettings().share, qrSource: 'web' } })
    const a = (await web.reserve())!
    expect(a.url).toBe(`${base}/a/${a.webId}`)
    const rec = shoot({ webId: a.webId })
    web.changed(rec)
    expect((await web.link(rec.id)).url).toBe(a.url)
    await idle()
    expect((await page(a.url)).html).toContain('3 ảnh')

    const port = srv.address().port
    stopServer()
    const b = (await web.reserve())!
    expect(b.webId).not.toBe(a.webId)
    web.changed(shoot({ webId: b.webId }))
    await start(port)
    await idle()
    expect((await page(b.url)).html).toContain('3 ảnh')
  })

  it('không giữ mã khi máy chủ không nhận booth, và không lưu mã lạ', async () => {
    store.setSettings({ share: { ...store.getSettings().share, qrSource: 'web' } })
    await admin({ email: 'booth@ron.vn', company: false })
    expect(await web.reserve()).toBeNull()
    expect(shoot({ webId: '../x' }).webId).toBeUndefined()
  })

  it('máy của công ty tự dùng trang web một lần, đổi lại sau đó thì giữ', async () => {
    const free = (): boolean => false
    const share = (): ReturnType<Store['getSettings']>['share'] => store.getSettings().share
    const choose = (qrSource: 'local' | 'drive' | 'web'): void => void store.setSettings(keepQrChoice(store.getSettings(), { share: { ...share(), qrSource } }))
    store.setSettings({ share: { ...share(), qrSource: 'drive' } })
    // Tài khoản chưa được phép, máy chủ tắt, khách đang chụp, đang tắt chia sẻ: để nguyên.
    await admin({ email: 'booth@ron.vn', company: false })
    expect(await web.adoptDefault(free)).toBe(false)
    await admin({ email: 'booth@ron.vn', company: true })
    expect(await web.adoptDefault(() => true)).toBe(false)
    store.setSettings({ share: { ...share(), enabled: false } })
    expect(await web.adoptDefault(free)).toBe(false)
    store.setSettings({ share: { ...share(), enabled: true } })
    const port = srv.address().port
    stopServer()
    expect(await web.adoptDefault(free)).toBe(false)
    expect(share()).toMatchObject({ qrSource: 'drive' })
    expect(share().webDefault).toBeUndefined()
    await start(port)
    expect(await web.adoptDefault(free)).toBe(true)
    expect(share().qrSource).toBe('web')
    choose('drive')
    expect(await web.adoptDefault(free)).toBe(false)
    expect(share().qrSource).toBe('drive')
  })

  it('đã tự chọn trước khi máy chủ cho phép thì không bị đổi; lưu mục khác không tính là chọn', async () => {
    const cur = store.getSettings()
    expect(keepQrChoice(cur, { kiosk: true })).toEqual({ kiosk: true })
    expect(keepQrChoice(cur, { share: { ...cur.share, wifiName: 'A' } }).share?.webDefault).toBeUndefined()
    store.setSettings(keepQrChoice(cur, { share: { ...cur.share, qrSource: 'drive' } }))
    expect(await web.adoptDefault(() => false)).toBe(false)
    expect(store.getSettings().share.qrSource).toBe('drive')
  })

  it('trang quản lý chuyển mọi booth đang kết nối sang trang web, báo booth bị bỏ qua', async () => {
    const auth = { authorization: 'Bearer admin12345' }
    const poll = async (s: RemoteSession, version: string): ReturnType<typeof post> =>
      post('/api/remote/poll', { email: s.email, token: s.token, machineCode: s.machineCode, enabled: true, status: { name: s.machineCode[0], version, camera: {}, printers: [] } })
    const old = await login('booth2@ron.vn', 'BBBB-BBBB-BBBB')
    await admin({ email: 'booth2@ron.vn', company: true })
    const other = await login('la@gmail.com', 'CCCC-CCCC-CCCC')
    await poll(old, '0.1.9')
    await poll(other, '0.1.18')
    await poll(session!, '0.1.18')
    expect((await post('/api/admin/web-all', {})).status).toBe(401)
    const { j } = await post('/api/admin/web-all', {}, auth)
    const skip = Object.fromEntries(j.booths.map((b: any) => [b.name, b.skip]))
    expect(skip).toEqual({ A: '', B: expect.stringContaining('cập nhật'), C: expect.stringContaining('Máy của công ty') })
    expect((await poll(session!, '0.1.18')).j.commands).toMatchObject([{ type: 'settings.save', args: { value: { share: { qrSource: 'web' } } } }])
    expect((await poll(old, '0.1.9')).j.commands).toEqual([])
    t += 60000
    expect((await post('/api/admin/web-all', {}, auth)).j.booths.find((b: any) => b.name === 'A').skip).toContain('mất kết nối')
  })

  it('nhận ra ảnh có thẻ xoay EXIF', () => {
    const exif = (o: number): Buffer => {
      const tiff = Buffer.alloc(26)
      tiff.write('II', 0, 'latin1')
      tiff.writeUInt16LE(42, 2)
      tiff.writeUInt32LE(8, 4)
      tiff.writeUInt16LE(1, 8)
      tiff.writeUInt16LE(0x0112, 10)
      tiff.writeUInt16LE(3, 12)
      tiff.writeUInt32LE(1, 14)
      tiff.writeUInt16LE(o, 18)
      const seg = Buffer.concat([Buffer.from([0xff, 0xe1, 0, 34]), Buffer.from('Exif\0\0', 'latin1'), tiff])
      return Buffer.concat([Buffer.from([0xff, 0xd8]), seg, Buffer.from([0xff, 0xda, 0, 2])])
    }
    expect(hasExifRotation(exif(6))).toBe(true)
    expect(hasExifRotation(exif(1))).toBe(false)
    expect(hasExifRotation(JPEG)).toBe(false)
  })
})
