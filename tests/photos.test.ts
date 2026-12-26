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
    dataDir: dir, privateKeyPem: privateKey.export({ type: 'pkcs8', format: 'pem' }), adminPassword: 'admin12345', now: () => t, freeBytes: () => 1e12, guestHosts: ['san.ron.vn'],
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
})
