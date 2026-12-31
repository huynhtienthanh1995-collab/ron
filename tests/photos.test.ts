import crypto from 'node:crypto'
import fs from 'node:fs'
import http from 'node:http'
import type { AddressInfo } from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
// @ts-expect-error file .mjs không có kiểu
import { createApp, listen } from '../server/app.mjs'

const DAY = 86400000
const { privateKey } = crypto.generateKeyPairSync('ed25519')
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(996)])
type Res = { status: number; j: any }
type Booth = { email: string; token: string; machineCode: string }

let t = 0
let dir = ''
let base = ''
let code = ''
let app: { sweep(): Promise<void> }
let free = 1e12
let srv: { close(): void; closeAllConnections(): void; address(): AddressInfo }

const call = async (method: string, p: string, body?: unknown, headers: Record<string, string> = {}): Promise<Res> => {
  const r = await fetch(base + p, { method, headers: { 'content-type': 'application/json', ...headers }, body: Buffer.isBuffer(body) ? new Uint8Array(body) : body === undefined ? undefined : JSON.stringify(body) })
  const text = await r.text()
  try {
    return { status: r.status, j: JSON.parse(text) }
  } catch {
    return { status: r.status, j: text }
  }
}
const admin = (p: string, body: object): Promise<Res> => call('POST', p, body, { authorization: 'Bearer admin12345' })
const as = (token: string) => (name: string, body?: object): Promise<Res> => call(body ? 'POST' : 'GET', `/api/photos/${name}`, body, { authorization: `Photos ${token}` })
const login = (name: string, password: string, keep = false): Promise<Res> => call('POST', '/api/photos/login', { name, password, keep })
const enter = async (name: string, password: string): Promise<ReturnType<typeof as>> => as((await login(name, password)).j.token)
const booth = async (email: string, machineCode: string): Promise<Booth> => {
  await call('POST', '/api/auth/request', { email })
  return { email, machineCode, token: (await call('POST', '/api/auth/verify', { email, code, machineCode })).j.token }
}
const newId = (): string => crypto.randomBytes(16).toString('base64url')
const xBooth = (b: Booth): Record<string, string> => ({ 'x-booth': Buffer.from(JSON.stringify(b)).toString('base64url') })
const shoot = async (b: Booth, event: string, title: string): Promise<string> => {
  const id = newId()
  t += 1000
  await call('POST', '/api/web/album', { ...b, id, files: ['ronbooth.jpg', 'thumb.jpg'], title, shotAt: t, event: { id: event, title } })
  for (const n of ['ronbooth.jpg', 'thumb.jpg']) expect((await call('POST', `/api/web/file?id=${id}&name=${n}`, JPEG, xBooth(b))).status).toBe(200)
  return id
}
const start = async (): Promise<void> => {
  const h = createApp({
    dataDir: dir, privateKeyPem: privateKey.export({ type: 'pkcs8', format: 'pem' }), adminPassword: 'admin12345', now: () => t, freeBytes: () => free, guestHosts: ['san.ron.vn'],
    sendMail: async (_to: string, _s: string, text: string) => void (code = /\b\d{6}\b/.exec(text)![0])
  })
  app = h
  srv = await listen(h, 0)
  base = `http://127.0.0.1:${srv.address().port}`
}
const stop = (): void => {
  srv.close()
  srv.closeAllConnections()
}
/** fetch không cho đổi header Host. */
const onHost = (host: string, p: string): Promise<number> =>
  new Promise((done, fail) => http.get(base + p, { headers: { host } }, (r) => (r.resume(), done(r.statusCode!))).on('error', fail))

let ron: Booth
let wed: string
let party: string
let shots: string[]
let owner: ReturnType<typeof as>

beforeEach(async () => {
  free = 1e12
  t = Date.parse('2026-12-25T03:00:00Z')
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ron-anh-'))
  await start()
  ron = await booth('ron@ron.vn', 'RRRR-1')
  await admin('/api/admin/update', { email: 'ron@ron.vn', company: true })
  ;[wed, party] = [newId(), newId()]
  shots = [await shoot(ron, wed, 'Cưới Lan Minh'), await shoot(ron, wed, 'Cưới Lan Minh')]
  await shoot(ron, party, 'Tiệc cuối năm')
  owner = await enter('admin', 'admin12345')
})
afterEach(() => {
  stop()
  fs.rmSync(dir, { recursive: true, force: true })
})

describe('trang quản lý ảnh sự kiện', () => {
  it('tài khoản chính thấy mọi sự kiện, khách chỉ thấy sự kiện của mình', async () => {
    expect((await owner('events')).j.events.map((e: any) => [e.title, e.count])).toEqual([['Tiệc cuối năm', 1], ['Cưới Lan Minh', 2]])
    expect((await owner('accounts', { action: 'create', name: 'lan-minh', password: 'matkhau88', events: [wed] })).status).toBe(200)
    const guest = await enter('Lan-Minh ', 'matkhau88')
    const { j } = await guest('events')
    expect(j.owner).toBe(false)
    expect(j.events.map((e: any) => e.title)).toEqual(['Cưới Lan Minh'])
    expect(JSON.stringify(j)).not.toMatch(/ron@|RRRR|Tiệc/)
    // Link album khách chép được thì mở được mà không cần đăng nhập.
    expect(j.events[0].link).toBe(`/e/${wed}`)
    expect((await call('GET', j.events[0].link)).j).toContain('2 lượt chụp')
    expect((await guest('shots', { event: wed })).j.items.map((x: any) => x.id)).toEqual([shots[1], shots[0]])
    for (const name of ['shots', 'zip']) expect((await guest(name, { event: party })).status).toBe(404)
    for (const [name, body] of [['trash', { event: wed, ids: shots }], ['trash'], ['restore', { ids: shots }], ['purge', { ids: shots }], ['accounts'], ['accounts', { action: 'update', name: 'lan-minh', events: [wed, party] }], ['trash-pic?id=x']] as [string, object?][]) expect([name, (await guest(name, body)).status]).toEqual([name, name.startsWith('trash-pic') ? 404 : 403])
    expect((await owner('shots', { event: wed })).j.total).toBe(2)
  })

  it('app Android tải được bản mới, đúng file đã ghi trong bản kê', async () => {
    const info = (await call('GET', '/anh/app.json')).j
    const r = await fetch(base + '/anh/app.apk')
    const apk = Buffer.from(await r.arrayBuffer())
    expect(r.headers.get('content-type')).toBe('application/vnd.android.package-archive')
    expect([info.size, info.sha256]).toEqual([apk.length, crypto.createHash('sha256').update(apk).digest('hex')])
    // App đọc số này để biết có bản mới, nên phải khớp với mã nguồn đang phát hành.
    expect(fs.readFileSync('android/AndroidManifest.xml', 'utf8')).toContain(`versionCode="${info.code}" android:versionName="${info.version}"`)
  })

  it('phiên ở trang ảnh không vào được trang quản lý, chưa đăng nhập thì không xem được gì', async () => {
    const { token } = (await login('admin', 'admin12345')).j
    for (const a of [`Photos ${token}`, `Bearer ${token}`, `Company ${token}`]) expect((await call('GET', '/api/admin/customers', undefined, { authorization: a })).status).toBe(401)
    for (const n of ['events', 'trash', 'accounts']) expect((await call('GET', `/api/photos/${n}`)).status).toBe(401)
    expect((await login('admin', '')).status).toBe(401)
    expect((await login('khong-co', 'matkhau88')).status).toBe(401)
    expect((await login('constructor', 'matkhau88')).status).toBe(401)
  })

  it('đổi mật khẩu, xoá tài khoản là thoát ngay; phiên tự hết hạn', async () => {
    await owner('accounts', { action: 'create', name: 'lan', password: 'matkhau88', events: [wed] })
    const old = await enter('lan', 'matkhau88')
    await owner('accounts', { action: 'update', name: 'lan', password: 'matkhau99', events: [party] })
    expect((await old('events')).status).toBe(401)
    const next = await enter('lan', 'matkhau99')
    expect((await next('events')).j.events.map((e: any) => e.title)).toEqual(['Tiệc cuối năm'])
    const { key } = (await next('zip', { event: party })).j
    expect((await fetch(`${base}/anh/zip?k=${key}&p=1`)).status).toBe(200)
    await owner('accounts', { action: 'remove', name: 'lan' })
    expect((await next('events')).status).toBe(401)
    expect((await fetch(`${base}/anh/zip?k=${key}&p=1`)).status).toBe(403)
    const keep = as((await login('admin', 'admin12345', true)).j.token)
    t += 2 * DAY
    expect((await owner('events')).status).toBe(401)
    expect((await keep('events')).status).toBe(200)
    await admin('/api/admin/password', { password: 'mat-khau-moi' })
    expect((await keep('events')).status).toBe(401)
  })

  it('tạo tài khoản phải đúng tên, mật khẩu, sự kiện', async () => {
    const make = async (over: object): Promise<number> => (await owner('accounts', { action: 'create', name: 'lan', password: 'matkhau88', events: [wed], ...over })).status
    expect(await make({ name: 'admin' })).toBe(409)
    expect(await make({ name: 'Lan Minh' })).toBe(400)
    expect(await make({ password: 'ngan' })).toBe(400)
    expect(await make({ events: [newId()] })).toBe(400)
    expect(await make({})).toBe(200)
    expect(await make({})).toBe(409)
    expect(fs.readFileSync(path.join(dir, 'db.json'), 'utf8')).not.toContain('matkhau88')
  })

  it('nhập sai nhiều lần thì khoá, kể cả khi đổi địa chỉ mạng', async () => {
    let last = 0
    for (let i = 0; i < 31; i++) last = (await call('POST', '/api/photos/login', { name: 'admin', password: 'sai' }, { 'x-forwarded-for': `10.0.0.${i}` })).status
    expect(last).toBe(429)
    t += 16 * 60000
    expect((await login('admin', 'admin12345')).status).toBe(200)
  })

  it('xoá là vào Thùng rác: khách không mở được, lấy lại được, hết 30 ngày mới mất hẳn', async () => {
    const [a, b] = shots
    expect((await owner('trash', { event: wed, ids: [a, newId()] })).j.count).toBe(1)
    expect((await fetch(`${base}/a/${a}`)).status).toBe(410)
    expect((await fetch(`${base}/a/${a}/ronbooth.jpg`)).status).toBe(404)
    expect((await owner('shots', { event: wed })).j.ids).toEqual([b])
    expect((await owner('trash')).j.items).toHaveLength(1)
    expect((await owner(`trash-pic?id=${a}`)).status).toBe(200)
    expect((await call('GET', `/api/photos/trash-pic?id=${a}`)).status).toBe(401)
    // Booth gửi lại lượt đã xoá thì không nhận.
    expect((await call('POST', '/api/web/album', { ...ron, id: a, files: ['ronbooth.jpg'], title: 'x', event: { id: wed, title: 'x' } })).status).toBe(410)
    expect((await owner('restore', { ids: [a] })).j.count).toBe(1)
    expect((await fetch(`${base}/a/${a}/ronbooth.jpg`)).status).toBe(200)
    expect((await owner('shots', { event: wed })).j.ids).toEqual([b, a])
    await owner('trash', { event: wed, ids: [a, b] })
    await owner('purge', { ids: [b] })
    expect(fs.existsSync(path.join(dir, 'albums', b, 'ronbooth.jpg'))).toBe(false)
    t += 29 * DAY
    await app.sweep()
    expect(fs.existsSync(path.join(dir, 'albums', a, 'ronbooth.jpg'))).toBe(true)
    t += DAY
    await app.sweep()
    expect(fs.existsSync(path.join(dir, 'albums', a, 'ronbooth.jpg'))).toBe(false)
    owner = await enter('admin', 'admin12345')
    expect((await owner('trash')).j.items).toEqual([])
    expect((await owner('restore', { ids: [a] })).j.count).toBe(0)
  })

  it('booth xoá lượt đang ở Thùng rác thì mất hẳn', async () => {
    await owner('trash', { event: wed, ids: [shots[0]] })
    expect((await call('POST', '/api/web/remove', { ...ron, id: shots[0] })).status).toBe(200)
    expect(fs.existsSync(path.join(dir, 'albums', shots[0], 'ronbooth.jpg'))).toBe(false)
    expect((await owner('trash')).j.items).toEqual([])
  })

  it('booth đổi link album: khách vẫn xem được, ảnh trong Thùng rác về đúng album', async () => {
    await owner('accounts', { action: 'create', name: 'lan', password: 'matkhau88', events: [wed] })
    await owner('trash', { event: wed, ids: [shots[0]] })
    const next = newId()
    expect((await call('POST', '/api/web/event', { ...ron, id: next, old: wed, title: 'Cưới Lan Minh' })).status).toBe(200)
    await owner('restore', { ids: [shots[0]] })
    const guest = await enter('lan', 'matkhau88')
    expect((await guest('events')).j.events).toMatchObject([{ id: next, count: 2 }])
  })

  it('lọc theo ngày, tải các lượt đã chọn', async () => {
    t += DAY
    const c = await shoot(ron, wed, 'Cưới Lan Minh')
    owner = await enter('admin', 'admin12345')
    const r = (await owner('shots', { event: wed, day: '2026-12-26' })).j
    expect(r.days).toEqual([{ day: '2026-12-26', count: 1 }, { day: '2026-12-25', count: 2 }])
    expect(r.ids).toEqual([c])
    const z = (await owner('zip', { event: wed, ids: [c, shots[0]] })).j
    expect(z.parts).toMatchObject([{ shots: 2, files: 2 }])
    const res = await fetch(`${base}/anh/zip?k=${z.key}&p=1`)
    expect(res.headers.get('content-type')).toBe('application/zip')
    expect((await res.arrayBuffer()).byteLength).toBe(z.parts[0].size)
    expect((await owner('zip', { event: wed, ids: [] })).status).toBe(404)
    t += 3 * 3600000
    expect((await fetch(`${base}/anh/zip?k=${z.key}&p=1`)).status).toBe(403)
  })

  it('ảnh của công ty mua phần mềm không hiện ở đây', async () => {
    const { j } = await admin('/api/admin/company-create', { name: 'Cong ty A', adminEmail: 'sep@a.vn', maxMachines: 2, quotaGb: 1 })
    await admin('/api/admin/company-update', { id: j.id, addAccount: 'booth@a.vn' })
    const theirs = newId()
    await shoot(await booth('booth@a.vn', 'AAAA-1'), theirs, 'Cưới A')
    expect((await owner('events')).j.events).toHaveLength(2)
    expect((await owner('shots', { event: theirs })).status).toBe(404)
    expect((await owner('accounts', { action: 'create', name: 'a-a', password: 'matkhau88', events: [theirs] })).status).toBe(400)
  })

  it('mở được trên tên miền của khách, trang quản lý thì không', async () => {
    expect(await onHost('san.ron.vn', '/anh')).toBe(200)
    expect(await onHost('san.ron.vn', '/api/photos/events')).toBe(401)
    expect(await onHost('san.ron.vn', '/admin')).toBe(404)
    expect(await onHost('san.ron.vn', '/api/admin/web-events')).toBe(404)
  })

  describe('tải ảnh chụp thường lên', () => {
    type Who = ReturnType<typeof as>
    const small = Buffer.concat([JPEG, Buffer.from('nho')])
    const big = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe1]), crypto.randomBytes(9000)])
    const put = (token: string, event: string, id: string, file: string, at: number, body: Buffer): Promise<Res> => call('POST', `/api/photos/upload?event=${event}&id=${id}&file=${file}&at=${at}`, body, { authorization: `Photos ${token}` })
    const send = async (who: Who, token: string, event: string, name: string, body: Buffer, at = t): Promise<string> => {
      const { j } = await who('upload-start', { event, name, size: body.length, modified: 5, at })
      for (const f of ['xem.jpg', 'thumb.jpg']) expect((await put(token, event, j.id, f, 0, small)).status).toBe(200)
      expect((await put(token, event, j.id, j.file, 0, body)).j.done).toBe(true)
      return j.id
    }
    let token = ''
    let event = ''
    beforeEach(async () => {
      token = (await login('admin', 'admin12345')).j.token
      owner = as(token)
      event = (await owner('event', { action: 'create', title: ' Họp  lớp ' })).j.id
    })

    it('gửi từng đoạn, rớt mạng thì tiếp tục, file gốc giữ nguyên từng byte', async () => {
      const ask = { event, name: 'DSC_01.JPG', size: big.length, modified: 5, at: t - DAY }
      const { j } = await owner('upload-start', ask)
      expect(j).toMatchObject({ state: 'new', file: 'goc.jpg', have: 0, small: false })
      expect((await put(token, event, j.id, 'goc.jpg', 0, big.subarray(0, 4000))).j).toEqual({ have: 4000 })
      // Gửi lại đoạn đã có thì không nối trùng.
      expect((await put(token, event, j.id, 'goc.jpg', 0, big.subarray(0, 4000))).j).toEqual({ have: 4000 })
      expect((await put(token, event, j.id, 'goc.jpg', 4000, big.subarray(4000))).status).toBe(409)
      for (const f of ['xem.jpg', 'thumb.jpg']) await put(token, event, j.id, f, 0, small)
      // Đủ hai ảnh nhỏ là khách xem được, dù file gốc chưa lên xong.
      expect((await owner('events')).j.events.find((e: any) => e.id === event).count).toBe(1)
      expect((await owner('shots', { event })).j.items).toMatchObject([{ id: j.id, pic: 'thumb.jpg', view: 'xem.jpg', files: [] }])
      const early = (await call('GET', `/a/${j.id}`)).j
      expect(early).toContain(`/a/${j.id}/xem.jpg`)
      expect(early).toContain('data-wait="1"')
      expect(early).not.toContain('id="all"')
      const again = (await owner('upload-start', ask)).j
      expect(again).toMatchObject({ id: j.id, small: true, have: 4000, early: true })
      expect((await put(token, event, j.id, 'goc.jpg', again.have, big.subarray(again.have))).j.done).toBe(true)
      expect((await owner('upload-start', ask)).j.state).toBe('done')
      const [e] = (await owner('events')).j.events.filter((x: any) => x.id === event)
      expect(e).toMatchObject({ title: 'Họp lớp', count: 1, up: true, booth: 'Ảnh tải lên' })
      const r = await fetch(`${base}/a/${j.id}/goc.jpg?dl=1`)
      expect(Buffer.from(await r.arrayBuffer()).equals(big)).toBe(true)
      expect(r.headers.get('content-disposition')).toContain('DSC_01.JPG')
      const html = (await call('GET', e.link)).j
      expect(html).toContain('1 ảnh')
      const one = (await call('GET', `/a/${j.id}`)).j
      expect(one).toContain(`/a/${j.id}/xem.jpg`)
      expect(one).toContain('Tải ảnh gốc')
    })

    it('xoá ảnh khi file gốc chưa lên xong: ảnh vào Thùng rác, bên gửi không đưa lại, lấy lại thì gửi tiếp được', async () => {
      const ask = { event, name: 'DO.jpg', size: big.length, modified: 7, at: t }
      const { id } = (await owner('upload-start', ask)).j
      for (const f of ['xem.jpg', 'thumb.jpg']) await put(token, event, id, f, 0, small)
      await put(token, event, id, 'goc.jpg', 0, big.subarray(0, 4000))
      expect((await owner('trash', { event, ids: [id] })).j.count).toBe(1)
      expect((await put(token, event, id, 'goc.jpg', 4000, big.subarray(4000))).status).toBe(410)
      expect((await owner('upload-start', ask)).j.state).toBe('trash')
      expect((await owner('shots', { event })).j.total).toBe(0)
      await owner('restore', { ids: [id] })
      expect((await owner('upload-start', ask)).j).toMatchObject({ state: 'new', have: 4000, small: true })
      expect((await put(token, event, id, 'goc.jpg', 4000, big.subarray(4000))).j.done).toBe(true)
      expect((await owner('shots', { event })).j.items).toMatchObject([{ id, files: ['goc.jpg'] }])
    })

    it('ảnh gửi dở quá lâu thì rời khỏi album', async () => {
      const { id } = (await owner('upload-start', { event, name: 'DO.jpg', size: big.length, modified: 7, at: t })).j
      for (const f of ['xem.jpg', 'thumb.jpg']) await put(token, event, id, f, 0, small)
      expect((await owner('shots', { event })).j.total).toBe(1)
      t += 3 * DAY
      await app.sweep()
      token = (await login('admin', 'admin12345')).j.token
      expect((await as(token)('shots', { event })).j.total).toBe(0)
    })

    it('xếp theo giờ chụp, zip có tên gốc và không đè khi trùng tên, xoá và lấy lại được', async () => {
      const b = await send(owner, token, event, 'B.jpg', big, t)
      const a = await send(owner, token, event, 'A.jpg', big, t - 5000)
      const c = await send(owner, token, event, 'a.jpg', Buffer.concat([big, big]), t + 5000)
      expect((await owner('shots', { event })).j.ids).toEqual([a, b, c])
      const z = (await owner('zip', { event })).j
      const zip = Buffer.from(await (await fetch(`${base}/anh/zip?k=${z.key}&p=1`)).arrayBuffer()).toString('latin1')
      for (const n of ['A.jpg', 'B.jpg', 'a (2).jpg']) expect(zip).toContain(n)
      expect((await owner('event', { action: 'remove', event })).status).toBe(409)
      await owner('trash', { event, ids: [a, b, c] })
      expect((await owner('upload-start', { event, name: 'A.jpg', size: big.length, modified: 5 })).j.state).toBe('trash')
      expect((await owner('event', { action: 'remove', event })).status).toBe(409)
      await owner('restore', { ids: [a] })
      expect((await owner('shots', { event })).j.items).toMatchObject([{ id: a, name: 'A.jpg' }])
      await owner('trash', { event, ids: [a] })
      await owner('purge', { ids: [a, b, c] })
      // Đã xoá hẳn thì tải lại được.
      expect((await owner('upload-start', { event, name: 'A.jpg', size: big.length, modified: 5 })).j.state).toBe('new')
      expect((await owner('event', { action: 'remove', event })).status).toBe(200)
      expect((await call('GET', `/e/${event}`)).status).toBe(410)
    })

    it('chặn khi ổ sắp đầy, file lạ, file quá lớn; ảnh tải dở tự dọn', async () => {
      const start2 = (over: object): Promise<Res> => owner('upload-start', { event, name: 'x.jpg', size: 5000, modified: 1, ...over })
      expect((await start2({ name: 'x.html' })).status).toBe(400)
      expect((await start2({ size: 2e8 })).status).toBe(413)
      expect((await start2({ name: '../../x.jpg' })).status).toBe(200)
      const { j } = await start2({})
      expect((await put(token, event, j.id, 'goc.jpg', 0, Buffer.from('<html>'))).status).toBe(400)
      expect((await put(token, event, j.id, 'meta.json', 0, small)).status).toBe(410)
      expect((await put(token, event, j.id, 'goc.jpg', 0, big.subarray(0, 100))).status).toBe(200)
      expect((await put(token, wed, j.id, 'goc.jpg', 100, big.subarray(0, 100))).status).toBe(410)
      free = 40e9
      expect((await start2({ name: 'y.jpg' })).status).toBe(507)
      expect((await put(token, event, j.id, 'goc.jpg', 100, big.subarray(0, 100))).status).toBe(507)
      // Booth vẫn đưa ảnh lên được.
      await shoot(ron, wed, 'Cưới Lan Minh')
      t += 3 * DAY
      await app.sweep()
      expect(fs.existsSync(path.join(dir, 'albums', j.id))).toBe(false)
    })

    it('nhân viên chỉ làm được với sự kiện tự tạo; khách và booth không tải lên được', async () => {
      await owner('accounts', { action: 'create', name: 'nv-hoa', password: 'matkhau88', staff: true })
      await owner('accounts', { action: 'create', name: 'khach', password: 'matkhau88', events: [event] })
      const st = (await login('nv-hoa', 'matkhau88')).j.token
      const staff = as(st)
      expect((await staff('events')).j).toMatchObject({ owner: false, staff: true, events: [{ id: event }] })
      const id = await send(staff, st, event, 'nv.jpg', big)
      const own = (await staff('event', { action: 'create', title: 'Của Hoa' })).j.id
      expect((await staff('event', { action: 'rename', event: own, title: 'Hoa 2' })).status).toBe(200)
      expect((await staff('trash', { event, ids: [id] })).j.count).toBe(1)
      for (const [n, b] of [['shots', { event: wed }], ['zip', { event: wed }], ['trash', { event: wed, ids: shots }], ['event', { action: 'rename', event: wed, title: 'x' }], ['upload-start', { event: wed, name: 'a.jpg', size: 5 }]] as [string, object][]) expect([n, (await staff(n, b)).status]).toEqual([n, 404])
      for (const [n, b] of [['trash'], ['restore', { ids: [id] }], ['purge', { ids: [id] }], ['accounts'], ['accounts', { action: 'create', name: 'moi', password: 'matkhau88', staff: true }]] as [string, object?][]) expect((await staff(n, b)).status).toBe(403)
      expect((await owner('upload-start', { event: wed, name: 'a.jpg', size: 5000 })).status).toBe(409)
      const gt = (await login('khach', 'matkhau88')).j.token
      const guest = as(gt)
      for (const [n, b] of [['event', { action: 'create', title: 'x' }], ['upload-start', { event, name: 'a.jpg', size: 5 }], ['trash', { event, ids: [id] }]] as [string, object][]) expect((await guest(n, b)).status).toBe(403)
      const p = (await staff('upload-start', { event, name: 'moi.jpg', size: big.length, modified: 9 })).j.id
      expect((await put(gt, event, p, 'goc.jpg', 0, big)).status).toBe(403)
      expect((await put('x'.repeat(32), event, p, 'goc.jpg', 0, big)).status).toBe(401)
      expect((await call('POST', '/api/web/event', { ...ron, id: event, title: 'chiếm' })).status).toBe(409)
      await owner('accounts', { action: 'remove', name: 'nv-hoa' })
      expect((await put(st, event, p, 'goc.jpg', 0, big)).status).toBe(401)
    })

    it('link album: khách nhập mật khẩu 123456 để tải tất cả và xoá, đổi được cho từng sự kiện', async () => {
      const ids = [await send(owner, token, event, 'A.jpg', big, t), await send(owner, token, event, 'B.jpg', big, t + 5000), await send(owner, token, event, 'C.jpg', big, t + 9000)]
      const key = (b: object, id = event): Promise<Res> => call('POST', `/e/${id}/key`, b)
      const erase = (b: object, id = event): Promise<Res> => call('POST', `/e/${id}/trash`, b)
      const view = async (): Promise<any> => (await owner('shots', { event })).j
      const html = (await call('GET', `/e/${event}`)).j
      expect(html).toContain('Tải tất cả ảnh')
      expect(html).toContain('id="pick"')
      expect((await view()).event.lock).toBe('default')
      expect((await key({ password: '1234567' })).status).toBe(403)
      const { j } = await key({ password: '123456' })
      expect(j.parts).toMatchObject([{ shots: 3 }])
      expect((await key({ key: j.key, small: true })).j.parts).toMatchObject([{ shots: 3 }])
      expect((await call('GET', `/e/${event}/zip?p=1&m=1&k=${encodeURIComponent(j.key)}`)).status).toBe(200)

      // Điện thoại lưu thẳng từng ảnh gốc: cần chìa khoá mới có tên và cỡ của mọi ảnh, theo thứ tự trong album.
      expect((await key({ items: true })).status).toBe(403)
      expect((await key({ key: j.key, small: true })).j.items).toBeUndefined()
      const whole = (await key({ key: j.key, small: true, items: true })).j.items
      expect(whole.map((x: any) => x.id)).toEqual((await fetch(`${base}/e/${event}/moi?more=60`).then((r) => r.json())).items.map((x: any) => x.id))
      const light = await fetch(`${base}/a/${whole[0].id}/xem.jpg`)
      expect(whole[0].view).toBe((await light.arrayBuffer()).byteLength)
      expect(whole.every((x: any) => x.files.length === 1 && x.files[0].name === 'goc.jpg' && x.files[0].size === big.length)).toBe(true)

      // Chọn vài ảnh để tải: chỉ có đúng các ảnh đó, link chỉ dùng được cho album này.
      expect((await key({ ids: [ids[1]] })).status).toBe(403)
      const some = (await key({ key: j.key, ids: [ids[1], ids[2], shots[0], '../x', 5] })).j
      expect(some.parts).toMatchObject([{ shots: 2 }])
      expect(some.items.map((x: any) => x.files)).toEqual([[{ name: 'goc.jpg', size: big.length }], [{ name: 'goc.jpg', size: big.length }]])
      const part = async (c: string, k = j.key): Promise<globalThis.Response> => fetch(`${base}/e/${event}/zip?p=1&c=${c}&k=${encodeURIComponent(k)}`)
      const zip = Buffer.from(await (await part(some.pick)).arrayBuffer()).toString('latin1')
      expect(['A.jpg', 'B.jpg', 'C.jpg'].map((n) => zip.includes(n))).toEqual([false, true, true])
      expect((await part('')).status).toBe(403)
      expect((await part(some.pick, 'x')).status).toBe(403)
      expect((await key({ key: j.key, ids: [] })).j.parts).toEqual([])

      // Xoá cần chìa khoá, chỉ xoá ảnh của đúng album, vào Thùng rác có ghi là khách xoá.
      expect((await erase({ ids: [ids[0]] })).status).toBe(403)
      expect((await erase({ key: j.key + 'x', ids: [ids[0]] })).status).toBe(403)
      expect((await erase({ key: j.key, ids: 'x' })).j.count).toBe(0)
      expect((await erase({ key: j.key, ids: [ids[0], shots[0], '../../x'] })).j.count).toBe(1)
      expect((await call('GET', `/a/${ids[0]}/goc.jpg`)).status).toBe(404)
      expect((await call('GET', `/a/${shots[0]}`)).status).toBe(200)
      expect((await owner('trash')).j.items).toMatchObject([{ id: ids[0], by: 'khach' }])
      await owner('restore', { ids: [ids[0]] })
      expect((await view()).event.count).toBe(3)

      // Chìa khoá của album này không dùng được cho album khác; album booth không cho khách xoá.
      const other = (await owner('event', { action: 'create', title: 'Khác' })).j.id
      const x = await send(owner, token, other, 'X.jpg', big)
      await call('GET', `/e/${other}`)
      expect((await erase({ key: j.key, ids: [x] }, other)).status).toBe(403)
      expect((await key({ password: '123456' }, wed)).status).toBe(404)
      expect((await erase({ key: j.key, ids: shots }, wed)).status).toBe(404)
      expect((await call('GET', `/e/${wed}`)).j).not.toContain('id="pick"')

      // Nhân viên đổi được, khách thì không; đổi xong chìa khoá và mật khẩu cũ hết dùng.
      await owner('accounts', { action: 'create', name: 'nv-hoa', password: 'matkhau88', staff: true })
      await owner('accounts', { action: 'create', name: 'khach', password: 'matkhau88', events: [event] })
      const staff = as((await login('nv-hoa', 'matkhau88')).j.token)
      const guest = as((await login('khach', 'matkhau88')).j.token)
      expect((await guest('password', { event, password: 'moi-tinh' })).status).toBe(403)
      expect((await staff('password', { event, password: 'abc' })).status).toBe(400)
      expect((await staff('password', { event, password: '' })).status).toBe(400)
      expect((await staff('password', { event: wed, password: 'moi-tinh' })).status).toBe(404)
      expect((await owner('password', { event: wed, password: 'moi-tinh' })).status).toBe(409)
      expect((await staff('password', { event, password: 'moi-tinh' })).status).toBe(200)
      expect((await view()).event.lock).toBe('own')
      expect((await erase({ key: j.key, ids: [ids[1]] })).status).toBe(403)
      expect((await key({ password: '123456' })).status).toBe(403)
      expect((await key({ password: 'moi-tinh' })).status).toBe(200)
      expect((await key({ password: '123456' }, other)).status).toBe(200)

      // Dò mật khẩu bị chặn.
      let last = 0
      for (let i = 0; i < 21; i++) last = (await key({ password: 'x' })).status
      expect(last).toBe(429)
    })

    it('trang album đang mở hỏi được ảnh mới, không đổi thì trả lời trống', async () => {
      const news = async (id: string, q = ''): Promise<{ status: number; j: any }> => {
        const r = await fetch(`${base}/e/${id}/moi?${q}`)
        const text = await r.text()
        return { status: r.status, j: text ? JSON.parse(text) : null }
      }
      expect((await news('A'.repeat(22))).status).toBe(404)
      expect((await news('sai')).status).toBe(404)
      expect((await call('GET', `/e/${'A'.repeat(22)}`)).j).toContain('/moi?')
      const none = await news(event)
      expect(none.j).toMatchObject({ total: 0, items: [] })
      const a = await send(owner, token, event, 'A.jpg', big, t)
      const page = (await call('GET', `/e/${event}`)).j
      const mark = /data-mark="([^"]+)"/.exec(page)![1]
      expect((await news(event, `n=1&t=1&v=${mark}`)).status).toBe(204)
      const b = await send(owner, token, event, 'B.jpg', big, t + 5000)
      const shown = /data-shown="([^"]+)"/.exec(page)![1]
      const next = (await news(event, `n=1&t=1&v=${mark}`)).j
      expect(next).toMatchObject({ total: 2, from: 0, items: [{ id: a }, { id: b, pic: 'thumb.jpg' }] })
      expect(Object.keys(next.items[0])).toEqual(['id', 'pic', 'at', 'r'])
      // Phần đang hiện còn khớp thì chỉ gửi phần thêm; chưa xem tới cuối thì chỉ báo tổng mới; xin thêm thì gửi dù album không đổi.
      expect((await news(event, `n=1&t=1&v=${mark}&s=${shown}`)).j).toMatchObject({ from: 1, items: [{ id: b }], shown: next.shown })
      expect((await news(event, `n=1&t=2&v=x&s=${shown}`)).j).toMatchObject({ total: 2, from: 1, items: [], shown })
      expect((await news(event, `n=1&t=2&v=${next.v}&s=${shown}&more=60`)).j).toMatchObject({ from: 1, items: [{ id: b }] })
      // Trang mở từ bản còn chia trang.
      expect((await news(event, `p=2&n=1&t=1&v=${mark}`)).status).toBe(410)
      await owner('trash', { event, ids: [a] })
      expect((await news(event, `n=2&t=2&v=${next.v}`)).j.items).toMatchObject([{ id: b }])

      // Album booth: ảnh mới lên đầu, trang đầu dài thêm.
      const before = (await news(wed)).j
      await shoot(ron, wed, 'Cưới Lan Minh')
      const after = (await news(wed, `n=${before.total}&t=${before.total}&v=${before.v}`)).j
      expect(after.total).toBe(before.total + 1)
      expect(after.items.slice(1).map((x: any) => x.id)).toEqual(before.items.map((x: any) => x.id))
    })

    it('ẩn, hiện giờ chụp trong link album theo từng sự kiện', async () => {
      const at = Date.UTC(2026, 11, 25, 10, 41)
      await send(owner, token, event, 'A.jpg', big, at)
      const album = async (id: string): Promise<string> => (await call('GET', `/e/${id}`)).j
      expect(await album(event)).toContain('>17:41 25/12</a>')
      expect((await owner('shots', { event })).j.event.time).toBe(true)
      expect((await owner('event', { action: 'time', event, on: false })).status).toBe(200)
      expect(await album(event)).not.toContain('17:41 25/12</a>')
      expect((await owner('shots', { event })).j.event.time).toBe(false)
      // Album booth cũng đổi được; booth đưa thêm ảnh thì vẫn giữ.
      expect((await owner('event', { action: 'time', event: wed, on: false })).status).toBe(200)
      await shoot(ron, wed, 'Cưới Lan Minh')
      expect(await album(wed)).toContain(' notime"')
      expect((await owner('event', { action: 'time', event, on: true })).status).toBe(200)
      expect(await album(event)).toContain('17:41 25/12</a>')
      await owner('accounts', { action: 'create', name: 'khach', password: 'matkhau88', events: [event] })
      await owner('accounts', { action: 'create', name: 'free-b', password: 'matkhau88', staff: true, limited: true, events: [event] })
      for (const n of ['khach', 'free-b']) expect((await as((await login(n, 'matkhau88')).j.token)('event', { action: 'time', event, on: false })).status).toBe(403)
    })

    it('freelancer chỉ thấy và làm việc được với sự kiện được giao', async () => {
      const other = (await owner('event', { action: 'create', title: 'Của người khác' })).j.id
      const hiddenShot = await send(owner, token, other, 'X.jpg', big)
      const make = (over: object): Promise<Res> => owner('accounts', { action: 'create', name: 'free-an', password: 'matkhau88', staff: true, limited: true, events: [event], ...over })
      expect((await make({ events: [] })).status).toBe(400)
      expect((await make({ events: [wed] })).status).toBe(400)
      expect((await make({ events: [event, wed] })).status).toBe(200)
      expect((await owner('accounts')).j.accounts).toMatchObject([{ name: 'free-an', staff: true, limited: true, events: [{ id: event }] }])
      const ft = (await login('free-an', 'matkhau88')).j.token
      const free = as(ft)
      // `staff` vẫn là true, vì app điện thoại dựa vào đó để cho đăng nhập.
      const list = (await free('events')).j
      expect(list).toMatchObject({ owner: false, staff: true, limited: true, events: [{ id: event }] })
      expect(list.events).toHaveLength(1)
      const id = await send(free, ft, event, 'an.jpg', big)
      expect((await free('shots', { event })).j.ids).toEqual([id])
      expect((await free('trash', { event, ids: [id] })).j.count).toBe(1)

      for (const e of [other, wed]) for (const [n, b] of [['shots', {}], ['zip', {}], ['trash', { ids: [hiddenShot] }], ['upload-start', { name: 'a.jpg', size: 5000 }]] as [string, object][]) expect([n, (await free(n, { event: e, ...b })).status]).toEqual([n, 404])
      for (const [n, b] of [['event', { action: 'create', title: 'x' }], ['event', { action: 'rename', event, title: 'x' }], ['event', { action: 'remove', event }], ['password', { event, password: 'moi-tinh' }], ['faces', { event, on: true, agreed: true }], ['accounts'], ['trash']] as [string, object?][]) expect([n, (await free(n, b)).status]).toEqual([n, 403])
      expect((await owner('shots', { event: other })).j.total).toBe(1)

      // Đổi sự kiện được giao: có hiệu lực ngay, kể cả ảnh đang gửi dở và link zip đã tạo.
      const half = (await free('upload-start', { event, name: 'do.jpg', size: big.length, modified: 9 })).j.id
      await send(free, ft, event, 'an2.jpg', big)
      const z = (await free('zip', { event })).j.key
      expect((await owner('accounts', { action: 'update', name: 'free-an', limited: true, events: [other] })).status).toBe(200)
      expect((await free('events')).j.events.map((e: any) => e.id)).toEqual([other])
      expect((await put(ft, event, half, 'goc.jpg', 0, big)).status).toBe(404)
      expect((await fetch(`${base}/anh/zip?k=${z}&p=1`)).status).toBe(403)

      // Chỉ đổi mật khẩu thì vẫn bị giới hạn; chuyển thành nhân viên thì thấy hết sự kiện chụp thường.
      expect((await owner('accounts', { action: 'update', name: 'free-an', password: 'matkhau99' })).status).toBe(200)
      const again = as((await login('free-an', 'matkhau99')).j.token)
      expect((await again('events')).j.events).toHaveLength(1)
      await owner('accounts', { action: 'update', name: 'free-an', limited: false })
      expect((await again('events')).j).toMatchObject({ limited: false })
      expect((await again('events')).j.events).toHaveLength(2)
      expect((await again('shots', { event: wed })).status).toBe(404)
      // Khách không bị biến thành nhân viên qua đường sửa tài khoản.
      await owner('accounts', { action: 'create', name: 'khach', password: 'matkhau88', events: [event] })
      await owner('accounts', { action: 'update', name: 'khach', staff: true, limited: false })
      expect((await owner('accounts')).j.accounts.find((x: any) => x.name === 'khach')).toMatchObject({ staff: false, events: [{ id: event }] })
    })
  })
})
