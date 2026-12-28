import crypto from 'node:crypto'
import fs from 'node:fs'
import type { AddressInfo } from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { PhoneAlbum, SignedOut } from '../src/main/phone-album'
// @ts-expect-error file .mjs không có kiểu
import { createApp, listen } from '../server/app.mjs'

const { privateKey } = crypto.generateKeyPairSync('ed25519')
const jpeg = (n: number): Buffer => Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(996, n)])

let dir = ''
let base = ''
let srv: { close(): void; closeAllConnections(): void; address(): AddressInfo }
let phone = ''
let event = ''
let at = Date.parse('2026-12-28T03:00:00Z')

const api = async (name: string, body?: object | Buffer): Promise<any> => {
  const raw = Buffer.isBuffer(body)
  const r = await fetch(`${base}/api/photos/${name}`, { method: body ? 'POST' : 'GET', headers: { authorization: `Photos ${phone}`, 'content-type': 'application/json' }, body: raw ? new Uint8Array(body) : body && JSON.stringify(body) })
  return r.json()
}
/** Gửi một ảnh như app điện thoại: ảnh vừa và ảnh nhỏ trước, ảnh gốc sau. */
const start = async (n: number): Promise<{ id: string; finish(): Promise<void> }> => {
  const s = await api('upload-start', { event, name: `IMG_${n}.jpg`, size: 1000, modified: at, at: (at += 1000) })
  for (const f of ['xem.jpg', 'thumb.jpg']) await api(`upload?event=${event}&id=${s.id}&file=${f}&at=0`, jpeg(100 + n))
  return { id: s.id, finish: () => api(`upload?event=${event}&id=${s.id}&file=${s.file}&at=0`, jpeg(n)) }
}
const make = (server = base): PhoneAlbum =>
  new PhoneAlbum({ dataDir: dir, server: () => server, lock: (t) => Buffer.from(t).toString('hex'), unlock: (t) => Buffer.from(t, 'hex').toString() })

beforeEach(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ron-ban-in-'))
  srv = await listen(createApp({ dataDir: path.join(dir, 'nas'), privateKeyPem: privateKey.export({ type: 'pkcs8', format: 'pem' }), adminPassword: 'admin12345', freeBytes: () => 1e12, sendMail: async () => undefined }), 0)
  base = `http://127.0.0.1:${srv.address().port}`
  phone = (await api('login', { name: 'admin', password: 'admin12345' })).token
  event = (await api('event', { action: 'create', title: 'Cưới Lan Minh' })).id
})
afterEach(() => {
  srv.close()
  srv.closeAllConnections()
  fs.rmSync(dir, { recursive: true, force: true })
})

describe('ảnh từ app điện thoại trên máy tính', () => {
  it('đăng nhập, nhớ phiên đã khoá, thấy sự kiện của điện thoại', async () => {
    const a = make()
    expect(await a.login('admin', 'sai-mat-khau')).toMatch(/Sai tên đăng nhập/)
    expect(a.status().signedIn).toBe(false)
    await expect(a.events()).rejects.toBeInstanceOf(SignedOut)
    expect(await a.login('admin', 'admin12345')).toBeNull()
    expect(await a.events()).toEqual([{ id: event, title: 'Cưới Lan Minh', count: 0 }])
    a.choose(event)
    // Mở lại app vẫn còn đăng nhập và nhớ sự kiện; đổi máy chủ thì không dùng phiên cũ.
    expect(make().status()).toEqual({ signedIn: true, name: 'admin', event })
    expect(make('http://127.0.0.1:1').status().signedIn).toBe(false)
  })

  it('ảnh mới tự có, có ảnh vừa trước rồi tới ảnh gốc, ảnh xoá thì mất', async () => {
    const a = make()
    await a.login('admin', 'admin12345')
    expect(await a.shots(event, 60)).toEqual({ title: 'Cưới Lan Minh', total: 0, items: [] })
    const one = await start(1)
    expect((await a.shots(event, 60)).items).toMatchObject([{ id: one.id, name: 'IMG_1.jpg', full: false }])
    // Chưa có ảnh gốc vẫn in được bằng ảnh vừa.
    expect((await a.image(one.id, 'full')).equals(jpeg(101))).toBe(true)
    await one.finish()
    const two = await start(2)
    await two.finish()
    expect((await a.shots(event, 60)).items.map((x) => [x.name, x.full])).toEqual([['IMG_2.jpg', true], ['IMG_1.jpg', true]])
    expect((await a.image(one.id, 'full')).equals(jpeg(1))).toBe(true)
    expect((await a.image(one.id, 'view')).equals(jpeg(101))).toBe(true)
    await api('trash', { event, ids: [one.id] })
    expect((await a.shots(event, 60)).items.map((x) => x.id)).toEqual([two.id])
    await expect(a.image(one.id, 'full')).rejects.toThrow(/không còn/)
  })

  it('sự kiện nhiều ảnh: chỉ lấy đủ số cần hiện', async () => {
    const a = make()
    await a.login('admin', 'admin12345')
    for (let n = 0; n < 130; n++) await (await start(n % 90)).finish()
    const few = await a.shots(event, 60)
    expect([few.total, few.items.length]).toEqual([130, 60])
    const all = await a.shots(event, 200)
    expect(all.items.length).toBe(130)
    expect(all.items.map((x) => x.at)).toEqual([...all.items.map((x) => x.at)].sort((x, y) => y - x))
  }, 60000)

  it('hết phiên thì báo đăng nhập lại, mất mạng thì vẫn giữ phiên', async () => {
    const a = make()
    await a.login('admin', 'admin12345')
    const { token } = JSON.parse(fs.readFileSync(path.join(dir, 'phone-album.json'), 'utf8'))
    phone = Buffer.from(token, 'hex').toString()
    await api('logout', {})
    await expect(a.shots(event, 60)).rejects.toBeInstanceOf(SignedOut)
    expect(a.status()).toMatchObject({ signedIn: false, name: 'admin' })
    await a.login('admin', 'admin12345')
    srv.close()
    srv.closeAllConnections()
    await expect(a.shots(event, 60)).rejects.toThrow('Không kết nối được máy chủ ảnh.')
    expect(a.status().signedIn).toBe(true)
  })
})
