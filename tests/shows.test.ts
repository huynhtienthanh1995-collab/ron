import crypto from 'node:crypto'
import fs from 'node:fs'
import type { AddressInfo } from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
// @ts-expect-error file .mjs không có kiểu
import { createApp, listen } from '../server/app.mjs'

const { privateKey } = crypto.generateKeyPairSync('ed25519')
type Res = { status: number; j: any }
let t = 0
let dir = ''
let base = ''
let srv: { close(): void; closeAllConnections(): void; address(): AddressInfo }

const start = async (): Promise<void> => {
  srv = await listen(createApp({ dataDir: dir, privateKeyPem: privateKey.export({ type: 'pkcs8', format: 'pem' }), adminPassword: 'admin12345', now: () => t, sendMail: async () => {} }), 0)
  base = `http://127.0.0.1:${srv.address().port}`
}
const stop = (): void => {
  srv.closeAllConnections()
  srv.close()
}
const call = async (token: string, p: string, body?: object): Promise<Res> => {
  const r = await fetch(base + p, { method: body ? 'POST' : 'GET', headers: { authorization: `Photos ${token}` }, body: body && JSON.stringify(body) })
  return { status: r.status, j: await r.json() }
}
const login = async (name: string, password: string): Promise<string> => (await call('', '/api/photos/login', { name, password })).j.token
const file = (): string => path.join(dir, 'so-show', 'so-show.json')
let owner = ''
const show = (name: string, body?: object): Promise<Res> => call(owner, `/api/show/${name}`, body)
const all = async (): Promise<any> => (await show('all')).j

/** Tài khoản khách phải có một sự kiện để xem. */
const asGuest = async (name: string, password = 'matkhau123'): Promise<string> => {
  const { id } = (await call(owner, '/api/photos/event', { action: 'create', title: 'Cưới' })).j
  expect((await call(owner, '/api/photos/accounts', { action: 'create', name, password, events: [id] })).status).toBe(200)
  return login(name, password)
}

beforeEach(async () => {
  t = Date.UTC(2026, 11, 20)
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'show-'))
  await start()
  owner = await login('admin', 'admin12345')
})
afterEach(() => {
  stop()
  fs.rmSync(dir, { recursive: true, force: true })
})

describe('sổ show', () => {
  it('chỉ tài khoản chính sửa được, tài khoản khách và người lạ không mở được', async () => {
    await call(owner, '/api/photos/accounts', { action: 'create', name: 'nhanvien', password: 'matkhau123', staff: true })
    const staff = await login('nhanvien', 'matkhau123')
    const guest = await asGuest('khach')
    // Nhân viên chưa được gắn tên thì vào được nhưng không thấy show nào.
    expect((await call(staff, '/api/show/all')).j).toEqual({ owner: false, name: '', login: 'nhanvien', shows: [] })
    for (const [who, code] of [[staff, 403], [guest, 403], ['', 401], ['x'.repeat(32), 401]] as const) {
      expect((await call(who, '/api/show/show', { date: '2026-12-20', title: 'A' })).status).toBe(code)
      expect((await call(who, '/api/show/import', { what: 'thu', rows: [] })).status).toBe(code)
      expect((await call(who, '/api/show/crew', { action: 'update', login: 'nhanvien', name: 'Huy' })).status).toBe(code)
    }
    expect((await call(guest, '/api/show/all')).status).toBe(403)
    expect((await call('', '/api/show/login', { name: 'khach', password: 'matkhau123' })).status).toBe(403)
    expect((await all()).shows).toEqual([])
    expect((await fetch(`${base}/show`)).status).toBe(200)
    expect((await (await fetch(`${base}/show/app.json`)).json()).start_url).toBe('/show')
  })

  it('tạo nhiều ngày, sửa, xoá, lấy lại và còn nguyên sau khi khởi động lại', async () => {
    const x = { date: '2026-12-31', title: 'Tiệc', type: 'Booth 360', price: 5000000, paid: 2000000, staff: [{ name: ' Huy ', pay: 800000 }, { name: '' }], costs: [{ kind: 'Giấy in', amount: 300000 }] }
    const { ids } = (await show('show', { ...x, days: 2 })).j
    let s = (await all()).shows
    expect(s.map((y: any) => [y.date, y.paid])).toEqual([['2026-12-31', 2000000], ['2027-01-01', 0]])
    expect(s[0].staff).toEqual([{ name: 'Huy', pay: 800000 }])
    expect((await show('show', { ...x, id: ids[0], rev: 1, price: 6000000 })).status).toBe(200)
    expect((await show('show', { ...x, id: ids[0], rev: 1, price: 1 })).status).toBe(409)
    await show('show', { action: 'remove', id: ids[1] })
    expect((await all()).shows).toHaveLength(1)
    await show('show', { action: 'restore', id: ids[1] })
    await show('collect', { ids })
    stop()
    await start()
    s = (await all()).shows
    expect(s.map((y: any) => [y.price, y.paid])).toEqual([[6000000, 6000000], [5000000, 5000000]])
  })

  it('nhân sự chỉ thấy lịch của mình, không có số tiền, và không gọi được việc khác', async () => {
    const x = { date: '2026-12-21', start: '08:00', end: '12:00', title: 'Tiệc', type: 'Booth 360', place: 'Quận 1', contact: 'Chị Hoa', brief: 'Mang nilon', customer: 'BIMATKHACH', note: 'BIMATGHICHU', price: 7654321, paid: 1234567, staff: [{ name: 'Huy', pay: 765432 }, { name: 'An', pay: 654321 }], costs: [{ kind: 'BIMATCHI', amount: 543210 }] }
    await show('show', x)
    await show('show', { ...x, title: 'Của An', staff: [{ name: 'An' }] })
    await show('show', { ...x, title: 'Đã huỷ', status: 'huy' })
    expect((await show('crew', { action: 'create', login: 'admin', name: 'Huy', password: 'matkhau123' })).status).toBe(409)
    expect((await show('crew', { action: 'create', login: 'huy', name: 'Huy', password: 'ngan' })).status).toBe(400)
    expect((await show('crew', { action: 'create', login: 'huy', name: 'huy', password: 'matkhau123' })).status).toBe(200)
    expect(JSON.stringify(await all())).not.toMatch(/"pw"|sessions/)
    // Tạo ở RonManager cũng là tài khoản trang ảnh: freelancer chưa được giao sự kiện nào.
    expect((await show('crew', { action: 'create', login: 'huy', name: 'An', password: 'matkhau123' })).status).toBe(409)
    expect((await call('', '/api/show/login', { name: 'huy', password: 'saimatkhau' })).status).toBe(401)
    const { token, owner: isOwner } = (await call('', '/api/show/login', { name: 'Huy', password: 'matkhau123' })).j
    expect(isOwner).toBe(false)
    const mine = (await call(token, '/api/show/all')).j
    expect(mine.shows.map((s: any) => s.title)).toEqual(['Tiệc'])
    expect(Object.keys(mine.shows[0]).sort()).toEqual(['brief', 'contact', 'createdAt', 'date', 'end', 'id', 'place', 'staff', 'start', 'status', 'title', 'type'])
    expect(JSON.stringify(mine)).not.toMatch(/BIMAT|7654321|1234567|765432|654321|543210|pay|price|paid|costs|goal/)
    for (const p of ['show', 'collect', 'cost', 'goal', 'import', 'crew', 'mine']) expect((await call(token, `/api/show/${p}`, { name: 'An' })).status).toBe(403)
    const me = (await call(token, '/api/photos/events')).j
    expect([me.person, me.limited, me.events]).toEqual(['huy', true, []])
    // Đổi mật khẩu ở trang ảnh giữ nguyên tên trong lịch, và máy đang đăng nhập phải vào lại ở cả hai trang.
    expect((await call(owner, '/api/photos/accounts', { action: 'update', name: 'huy', password: 'matkhaumoi1', limited: true, events: [] })).status).toBe(200)
    expect((await call(token, '/api/show/all')).status).toBe(401)
    const again = await login('huy', 'matkhaumoi1')
    expect((await call(again, '/api/show/all')).j.shows).toHaveLength(1)
    await show('crew', { action: 'update', login: 'huy', name: 'An' })
    expect((await call(again, '/api/show/all')).j.shows).toHaveLength(2)
    await show('crew', { action: 'remove', login: 'huy' })
    expect((await call(again, '/api/show/all')).j.shows).toEqual([])
    expect((await call(again, '/api/photos/events')).status).toBe(200)
    expect((await call('', '/api/show/login', { name: 'admin', password: 'admin12345' })).j.owner).toBe(true)
  })

  it('tài khoản tạo riêng trong RonManager trước đây chuyển sang trang ảnh, không đụng tài khoản khách trùng tên', async () => {
    await show('crew', { action: 'create', login: 'mau', name: 'Mẫu', password: 'matkhau123' })
    await show('show', { date: '2026-12-21', title: 'Tiệc', staff: [{ name: 'Huy' }, { name: 'An' }] })
    await asGuest('huy', 'matkhaukhach')
    stop()
    const pw = JSON.parse(fs.readFileSync(path.join(dir, 'db.json'), 'utf8')).photos.accounts.mau.pw
    const old = JSON.parse(fs.readFileSync(file(), 'utf8'))
    fs.writeFileSync(file(), JSON.stringify({ ...old, crew: { huy: { name: 'Huy', pw, sessions: [] }, an: { name: 'An', pw, sessions: [] } } }))
    await start()
    const enter = async (name: string, password: string): Promise<Res> => call('', '/api/show/login', { name, password })
    expect((await enter('huy', 'matkhaukhach')).status).toBe(403)
    for (const name of ['huy-lich', 'an']) expect((await call((await enter(name, 'matkhau123')).j.token, '/api/show/all')).j.shows).toHaveLength(1)
    expect(JSON.parse(fs.readFileSync(file(), 'utf8')).crew).toBeUndefined()
  })

  it('từ chối ngày sai, tiền sai và mã lạ', async () => {
    for (const b of [{ date: '2026-02-30', title: 'A' }, { date: '2026-02-20' }, { date: '2026-02-20', title: 'A', price: -1 }, { date: '2026-02-20', title: 'A', staff: [{ name: 'B', pay: 'abc' }] }]) expect((await show('show', b)).status).toBe(400)
    expect((await show('show', { date: '2026-02-20', title: 'A', id: '__proto__', rev: 1 })).status).toBe(404)
    expect((await show('cost', { date: '2026-02-20', amount: 5, id: 'constructor' })).status).toBe(404)
    expect((await show('cost', { date: '2026-02-20', amount: 0 })).status).toBe(400)
    expect((await all()).shows).toEqual([])
  })

  it('nhập lại cùng bảng không bị trùng, hai dòng giống nhau vẫn là hai show', async () => {
    const r = { date: '2026-01-10', type: 'Booth 360', title: 'Tiệc', price: 100, paid: 0, staff: [], costs: [] }
    expect((await show('import', { what: 'thu', rows: [r, r, { ...r, price: null }] })).j).toEqual({ added: 3, old: 0 })
    expect((await show('import', { what: 'thu', rows: [r, r, { ...r, price: null }, { ...r, date: '2026-01-11' }] })).j).toEqual({ added: 1, old: 3 })
    expect((await show('import', { what: 'thu', rows: [{ ...r, title: 'Mới' }, { ...r, date: 'x' }] })).status).toBe(400)
    expect((await all()).shows).toHaveLength(4)
    await show('import', { what: 'chi', rows: [{ date: '2026-01-10', kind: 'Tiền điện', amount: 9 }] })
    expect((await all()).costs[0]).toMatchObject({ kind: 'Tiền điện', amount: 9 })
  })

  it('giữ bản cũ mỗi ngày, và file hỏng thì không ghi đè', async () => {
    await show('goal', { goal: 1 })
    t += 20 * 3600000
    await show('goal', { goal: 2 })
    expect(JSON.parse(fs.readFileSync(path.join(dir, 'so-show', 'cu-2026-12-21.json'), 'utf8')).goal).toBe(1)
    stop()
    fs.writeFileSync(file(), '{hỏng')
    await start()
    expect((await show('all')).status).toBe(500)
    expect((await show('goal', { goal: 3 })).status).toBe(500)
    expect(fs.readFileSync(file(), 'utf8')).toBe('{hỏng')
  })
})
