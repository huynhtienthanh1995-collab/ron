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
import { parseLink } from '../server/drive.mjs'

const { privateKey } = crypto.generateKeyPairSync('ed25519')
const jpeg = (n: number) => Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(996, n)])
const KEY = 'AIzaKhoaGiaDeKiemThu_123'
const ROOT = 'thu-muc-goc-123'
const SUB = 'thu-muc-con-456'
const link = `https://drive.google.com/drive/folders/${ROOT}?usp=drive_link`
type File = { id: string; name: string; mimeType: string; size?: string; modifiedTime?: string; body?: Buffer; imageMediaMetadata?: object }

/** Google Drive giả. */
let folders: Record<string, File[]> = {}
let downloads: string[] = []
const names: Record<string, string> = { 'thu-muc-hai-789': 'Tiệc cuối năm' }
let hold: Promise<void> | null = null
let broken = ''
let denied = false
/** Số lần tải nữa sẽ bị Google coi là máy tự động. */
let robots = 0
/** Số ảnh đang được tải cùng lúc, và mức cao nhất. */
let now = 0
let most = 0
let slow = 0
const sa = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 })
const photo = (id: string, name: string, n: number): File => ({ id, name, mimeType: 'image/jpeg', size: '1000', modifiedTime: '2026-12-20T01:00:00Z', body: jpeg(n), imageMediaMetadata: { time: '2026:12:20 18:30:00' } })
const google = http.createServer(async (req, res) => {
  const url = new URL(req.url!, 'http://x')
  const id = url.pathname.slice('/files/'.length)
  const say = (status: number, body: object) => res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body))
  if (url.pathname === '/token') {
    let body = ''
    for await (const c of req) body += c
    const [h, p, sig] = new URLSearchParams(body).get('assertion')!.split('.')
    const claim = JSON.parse(Buffer.from(p, 'base64url').toString())
    const ok = crypto.verify('sha256', Buffer.from(`${h}.${p}`), sa.publicKey, Buffer.from(sig, 'base64url')) && claim.iss === 'nas@du-an.iam' && claim.scope.endsWith('drive.readonly')
    return ok ? say(200, { access_token: 'ma-tam', expires_in: 3600 }) : say(400, { error: 'invalid_grant' })
  }
  if (req.headers.authorization !== 'Bearer ma-tam' && req.headers['x-goog-api-key'] !== KEY) return say(400, { error: { message: 'API key not valid', details: [{ reason: 'API_KEY_INVALID' }] } })
  if (denied) return say(403, { error: { errors: [{ reason: 'userRateLimitExceeded' }] } })
  if (url.searchParams.has('q')) {
    const files = folders[/^'([\w-]+)'/.exec(url.searchParams.get('q')!)![1]] ?? []
    const from = Number(url.searchParams.get('pageToken') ?? 0)
    return say(200, { files: files.slice(from, from + 2).map(({ body: _b, ...f }) => f), ...(from + 2 < files.length ? { nextPageToken: String(from + 2) } : {}) })
  }
  if (url.searchParams.get('alt') === 'media') {
    if (robots > 0) {
      robots--
      return res.writeHead(403, { 'content-type': 'text/html' }).end('<html><title>Sorry...</title>We\'re sorry... but your computer or network may be sending automated queries.</html>')
    }
    downloads.push(id)
    most = Math.max(most, ++now)
    if (slow) await new Promise((r) => setTimeout(r, slow))
    if (hold) await hold
    now--
    const f = Object.values(folders).flat().find((x) => x.id === id)
    return res.writeHead(200).end(id === broken ? f!.body!.subarray(0, 500) : f!.body)
  }
  return folders[id] ? say(200, { id, name: names[id] ?? 'Cưới Lan Minh', mimeType: 'application/vnd.google-apps.folder' }) : say(404, { error: { errors: [{ reason: 'notFound' }] } })
})

let dir = ''
let srv: any
let app: any
let base = ''
let owner = ''
let event = ''
let room = 1e12
const call = async (name: string, body?: object, token = owner): Promise<{ status: number; j: any }> => {
  const r = await fetch(`${base}/api/photos/${name}`, { method: body ? 'POST' : 'GET', headers: token ? { authorization: `Photos ${token}` } : {}, body: body && JSON.stringify(body) })
  return { status: r.status, j: await r.json() }
}
const start = async (wait = 1) => {
  app = createApp({
    dataDir: dir, privateKeyPem: privateKey.export({ type: 'pkcs8', format: 'pem' }), adminPassword: 'admin12345', freeBytes: () => room, sendMail: async () => {}, cpuTemp: () => null,
    faceRunner: { run: async () => ({ 'xem.jpg': jpeg(1), 'thumb.jpg': jpeg(2) }) }, driveApi: `http://127.0.0.1:${(google.address() as AddressInfo).port}/files`, driveToken: `http://127.0.0.1:${(google.address() as AddressInfo).port}/token`, driveWait: wait
  })
  srv = await listen(app, 0)
  base = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`
  return app
}
const info = async (id = event) => (await call('shots', { event: id })).j.drive
const settle = async (id = event) => {
  for (let i = 0; i < 300; i++) {
    const d = await info(id)
    if (!['run', 'wait', 'pause'].includes(d.state)) return d
    await new Promise((r) => setTimeout(r, 5))
  }
  throw new Error('chưa xong')
}

beforeEach(async () => {
  folders = {
    [ROOT]: [photo('anh-mot-00001', 'a.jpg', 1), { id: 'phim-0000001', name: 'b.mp4', mimeType: 'video/mp4', size: '5' }, { id: SUB, name: 'Tiệc', mimeType: 'application/vnd.google-apps.folder' }],
    [SUB]: [photo('anh-hai-00002', 'a.jpg', 2), photo('anh-ba-000003', 'khong-duoi', 3)]
  }
  folders[SUB][0].modifiedTime = '2026-12-20T02:00:00Z'
  ;[downloads, hold, broken, denied, room, robots, now, most, slow] = [[], null, '', false, 1e12, 0, 0, 0, 0]
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ron-drive-'))
  if (!google.listening) await new Promise<void>((r) => google.listen(0, '127.0.0.1', r))
  await start()
  owner = (await call('login', { name: 'admin', password: 'admin12345' }, '')).j.token
  event = (await call('event', { action: 'create', title: 'Cưới' })).j.id
})
afterEach(async () => {
  srv.closeAllConnections()
  await new Promise((r) => srv.close(r))
  google.closeAllConnections()
  await new Promise((r) => google.close(r))
  fs.rmSync(dir, { recursive: true, force: true })
})

describe('lấy ảnh từ Google Drive', () => {
  it('đọc link thư mục, từ chối link lạ', () => {
    expect(parseLink(link)).toEqual({ id: ROOT, rk: '' })
    expect(parseLink(`https://drive.google.com/drive/u/1/folders/${ROOT}?resourcekey=0-ab_c`)).toEqual({ id: ROOT, rk: '0-ab_c' })
    expect(parseLink(`https://drive.google.com/open?id=${ROOT}`)?.id).toBe(ROOT)
    for (const bad of ['', 'abc', `http://drive.google.com/drive/folders/${ROOT}`, `https://evil.com/drive/folders/${ROOT}`, 'https://drive.google.com/file/d/abcdefghijkl/view']) expect(parseLink(bad)).toBeNull()
  })

  it('khoá sai thì không lưu; khoá đúng thì tải cả thư mục con, giữ file gốc và giờ chụp', async () => {
    expect((await call('drive', { event, link })).status).toBe(409)
    expect((await call('drive-key', { key: 'AIzaKhoaSaiHoanToan_999' })).status).toBe(400)
    expect((await info()).ready).toBe(false)
    expect((await call('drive-key', { key: KEY })).status).toBe(200)
    expect((await call('drive', { event, link })).j).toMatchObject({ ok: true, total: 3 })
    expect(await settle()).toMatchObject({ state: 'done', name: 'Cưới Lan Minh', total: 3, added: 3, skipped: 1, failed: 0 })
    const { items } = (await call('shots', { event })).j
    expect(items).toHaveLength(3)
    expect(items.every((x: any) => x.at === Date.parse('2026-12-20T18:30:00+07:00'))).toBe(true)
    const got = items.map((x: any) => fs.readFileSync(path.join(dir, 'albums', x.id, 'goc.jpg'))[10]).sort()
    expect(got).toEqual([1, 2, 3])
    expect(JSON.stringify((await call('shots', { event })).j)).not.toContain(KEY)
  })

  it('lấy lại chỉ tải ảnh mới, không đưa ảnh trong Thùng rác trở lại', async () => {
    await call('drive-key', { key: KEY })
    await call('drive', { event, link })
    await settle()
    const { items } = (await call('shots', { event })).j
    await call('trash', { event, ids: [items[0].id] })
    folders[SUB].push(photo('anh-bon-00004', 'd.jpg', 4))
    downloads = []
    await call('drive', { event })
    expect(await settle()).toMatchObject({ state: 'done', added: 1, old: 2, trash: 1 })
    expect(downloads).toEqual(['anh-bon-00004'])
  })

  it('ảnh tải thiếu thì báo lỗi, lần sau tải lại được', async () => {
    await call('drive-key', { key: KEY })
    broken = 'anh-hai-00002'
    await call('drive', { event, link })
    expect(await settle()).toMatchObject({ state: 'done', added: 2, failed: 1 })
    broken = ''
    await call('drive', { event })
    expect(await settle()).toMatchObject({ added: 1, old: 2, failed: 0 })
  })

  it('Google tạm chặn: tự đợi rồi tải tiếp, không mất ảnh nào; đang đợi vẫn bấm Dừng được', async () => {
    await call('drive-key', { key: KEY })
    robots = 2
    await call('drive', { event, link })
    expect(await settle()).toMatchObject({ state: 'done', added: 3, failed: 0 })
    const id = (await call('event', { action: 'create', title: 'Hai' })).j.id
    robots = 1e9
    await call('drive', { event: id, link })
    let d = await info(id)
    for (let i = 0; i < 100 && d.state !== 'pause'; i++) d = await info(id)
    expect(d.state).toBe('pause')
    expect(d.until).toBeGreaterThan(Date.now() - 5000)
    await call('drive', { event: id, action: 'stop' })
    expect((await settle(id)).state).toBe('stop')
  })

  it('đổi khoá thì sự kiện đang đợi tải tiếp ngay, cả hàng phía sau cũng chạy', async () => {
    srv.closeAllConnections()
    await new Promise((r) => srv.close(r))
    await start(2000)
    await call('drive-key', { key: KEY })
    folders['thu-muc-hai-789'] = [photo('anh-nam-00005', 'e.jpg', 5)]
    robots = 1
    const { made } = (await call('drive-many', { links: `${link}\nhttps://drive.google.com/drive/folders/thu-muc-hai-789` })).j
    let list: any[] = []
    for (let i = 0; i < 200 && !list.some((e) => e.drive?.state === 'pause'); i++) list = (await call('events')).j.events
    const of = (id: string) => list.find((e) => e.id === id).drive
    expect(of(made[0].id)).toMatchObject({ state: 'pause', until: expect.any(Number) })
    expect(of(made[0].id).until).toBeGreaterThan(Date.now() + 60000)
    expect(of(made[1].id).state).toBe('wait')
    await call('drive-key', { key: JSON.stringify({ client_email: 'nas@du-an.iam', private_key: sa.privateKey.export({ type: 'pkcs8', format: 'pem' }) }) })
    for (let i = 0; i < 100 && (await info(made[1].id)).state !== 'done'; i++) await new Promise((r) => setTimeout(r, 100))
    expect(await info(made[0].id)).toMatchObject({ state: 'done', added: 3, failed: 0, kind: 'account' })
    expect(await info(made[1].id)).toMatchObject({ state: 'done', added: 1 })
  }, 20000)

  it('khoá JSON tải hai ảnh cùng lúc, API key từng ảnh; bị chặn thì chậm lại mà không mất hay trùng ảnh', async () => {
    const all = Array.from({ length: 24 }, (_, i) => photo(`anh-nhieu-000${i}`, `n${i}.jpg`, i))
    // Hai file giống hệt tên, cỡ và ngày là một ảnh.
    folders[ROOT] = [...all, { ...all[0], id: 'anh-trung-0001' }]
    slow = 10
    await call('drive-key', { key: KEY })
    await call('drive', { event, link })
    expect(await settle()).toMatchObject({ state: 'done', added: 24, old: 1, failed: 0, left: 0 })
    expect(most).toBe(1)
    await call('drive-key', { key: JSON.stringify({ client_email: 'nas@du-an.iam', private_key: sa.privateKey.export({ type: 'pkcs8', format: 'pem' }) }) })
    const hai = (await call('event', { action: 'create', title: 'Hai' })).j.id
    ;[most, downloads] = [0, []]
    await call('drive', { event: hai, link })
    expect(await settle(hai)).toMatchObject({ state: 'done', done: 25, added: 24, old: 1, failed: 0 })
    expect(most).toBe(2)
    const ba = (await call('event', { action: 'create', title: 'Ba' })).j.id
    ;[most, downloads, robots] = [0, [], 3]
    await call('drive', { event: ba, link })
    const d = await settle(ba)
    expect(d).toMatchObject({ state: 'done', done: 25, added: 24, old: 1, failed: 0 })
    expect(most).toBe(1)
    expect(Object.keys(d)).not.toContain('recent')
    expect((await call('shots', { event: ba })).j.items).toHaveLength(24)
  })

  it('tạm dừng tất cả thì không tải gì, chạy tiếp thì tải nốt; nhân viên không bấm được', async () => {
    await call('drive-key', { key: KEY })
    await call('calm', { hold: true })
    await call('drive', { event, link })
    await new Promise((r) => setTimeout(r, 60))
    expect(await info()).toMatchObject({ state: 'calm', done: 0 })
    expect(downloads).toEqual([])
    expect((await call('events')).j.calm).toMatchObject({ held: true, hot: false, temp: null })
    await call('accounts', { action: 'create', name: 'nhanvien', password: 'matkhau123', staff: true })
    const staff = (await call('login', { name: 'nhanvien', password: 'matkhau123' }, '')).j.token
    expect((await call('calm', { hold: false }, staff)).status).toBe(403)
    expect((await call('events', undefined, staff)).j.calm).toBeUndefined()
    // Đang tạm dừng vẫn bấm Dừng được.
    const hai = (await call('event', { action: 'create', title: 'Hai' })).j.id
    await call('drive', { event: hai, link })
    await call('drive', { event: hai, action: 'stop' })
    await call('calm', { hold: false })
    for (let i = 0; i < 200 && (await info()).state !== 'done'; i++) await new Promise((r) => setTimeout(r, 5))
    expect(await info()).toMatchObject({ state: 'done', added: 3 })
    expect((await settle(hai)).state).toBe('stop')
  })

  it('danh sách sự kiện bị khôi phục bản cũ: ảnh đã tải được đưa lại vào album, ảnh trong Thùng rác thì không', async () => {
    await call('drive-key', { key: KEY })
    const files = path.join(dir, 'album-events')
    const old = fs.readdirSync(files).map((f) => [f, fs.readFileSync(path.join(files, f))] as const)
    await call('drive', { event, link })
    await settle()
    const { items } = (await call('shots', { event })).j
    await call('trash', { event, ids: [items[0].id] })
    for (const [f, b] of old) fs.writeFileSync(path.join(files, f), b)
    expect((await call('shots', { event })).j.items).toHaveLength(0)
    await app.sweep()
    await app.sweep()
    const ids = (await call('shots', { event })).j.items.map((x: any) => x.id).sort()
    expect(ids).toEqual([items[1].id, items[2].id].sort())
  })

  it('thư mục chỉ có video thì nói rõ ngay ở danh sách', async () => {
    await call('drive-key', { key: KEY })
    folders['thu-muc-hai-789'] = [{ id: 'phim-0000001', name: 'b.mp4', mimeType: 'video/mp4', size: '5' }]
    const { made } = (await call('drive-many', { links: 'https://drive.google.com/drive/folders/thu-muc-hai-789' })).j
    await settle(made[0].id)
    expect((await call('events')).j.events.find((e: any) => e.id === made[0].id).drive).toMatchObject({ state: 'error', error: expect.stringContaining('chỉ có video (1 file)') })
  })

  it('nhận file JSON của service account, từ chối file sai, không lộ khoá', async () => {
    const json = (pem: string, email = 'nas@du-an.iam') => JSON.stringify({ type: 'service_account', client_email: email, private_key: pem, token_uri: 'https://evil.example/token' })
    const pem = sa.privateKey.export({ type: 'pkcs8', format: 'pem' }) as string
    expect((await call('drive-key', { key: json('abc') })).status).toBe(400)
    expect((await call('drive-key', { key: json(pem, 'khac@du-an.iam') })).j.error).toContain('không đúng')
    expect((await call('drive-key', { key: json(pem) })).status).toBe(200)
    await call('drive', { event, link })
    expect(await settle()).toMatchObject({ state: 'done', added: 3, kind: 'account' })
    expect(JSON.stringify((await call('shots', { event })).j)).not.toContain('PRIVATE')
  })

  it('thư mục chưa chia sẻ, Google giới hạn, NAS hết chỗ: báo ngay', async () => {
    await call('drive-key', { key: KEY })
    expect((await call('drive', { event, link: link.replace(ROOT, 'thu-muc-rieng-tu') })).j.error).toContain('Bất kỳ ai có đường liên kết')
    denied = true
    expect((await call('drive', { event, link })).j.error).toContain('giới hạn')
    denied = false
    room = 1
    expect((await call('drive', { event, link })).j.error).toContain('NAS chỉ còn chỗ')
    expect((await info()).state).toBeUndefined()
  })

  it('bấm Dừng thì dừng; máy chủ khởi động lại thì làm tiếp phần dở', async () => {
    await call('drive-key', { key: KEY })
    let go = () => {}
    hold = new Promise((r) => (go = r))
    await call('drive', { event, link })
    expect((await call('drive', { event, link })).status).toBe(409)
    const file = path.join(dir, 'album-events')
    const running = fs.readdirSync(file).map((f) => [f, fs.readFileSync(path.join(file, f), 'utf8')]).find(([, s]) => s.includes('"running":true'))!
    await call('drive', { event, action: 'stop' })
    go()
    hold = null
    expect(await settle()).toMatchObject({ state: 'stop' })
    await new Promise((r) => setTimeout(r, 50))
    await new Promise((r) => srv.close(r))
    const now = JSON.parse(fs.readFileSync(path.join(file, running[0]), 'utf8'))
    expect(now.drive.running).toBe(false)
    fs.writeFileSync(path.join(file, running[0]), JSON.stringify({ ...now, drive: { ...now.drive, running: true } }))
    await start()
    app.drive()
    await new Promise((r) => setTimeout(r, 50))
    expect((await settle()).state).toBe('done')
    expect((await call('shots', { event })).j.items).toHaveLength(3)
  })

  const HAI = 'thu-muc-hai-789'
  const linkTo = (id: string) => `https://drive.google.com/drive/folders/${id}`

  it('nhiều link: mỗi link một sự kiện mang tên thư mục, link hỏng báo riêng, dán lại không tạo trùng', async () => {
    await call('drive-key', { key: KEY })
    folders[HAI] = [photo('anh-nam-00005', 'e.jpg', 5)]
    const links = [linkTo(ROOT), linkTo(HAI), linkTo('thu-muc-rieng-tu'), linkTo(HAI)].join('\n')
    const { status, j } = await call('drive-many', { links })
    expect(status).toBe(200)
    expect(j.made.map((x: any) => x.title)).toEqual(['Cưới Lan Minh', 'Tiệc cuối năm'])
    expect(j.failed).toEqual([{ link: linkTo('thu-muc-rieng-tu'), error: expect.stringContaining('Bất kỳ ai') }])
    expect(await settle(j.made[1].id)).toMatchObject({ state: 'done', added: 1 })
    expect(await settle(j.made[0].id)).toMatchObject({ state: 'done', added: 3 })
    const again = (await call('drive-many', { links: linkTo(HAI) })).j
    expect(again.made).toEqual([])
    expect(again.failed[0].error).toContain('Tiệc cuối năm')
    expect((await call('drive-many', { links: `${linkTo(HAI)} abc` })).j.error).toContain('abc')
    expect((await call('events')).j.events).toHaveLength(3)
  })

  it('nhiều link của một khách hàng nằm chung một nhóm', async () => {
    await call('drive-key', { key: KEY })
    folders[HAI] = [photo('anh-nam-00005', 'e.jpg', 5)]
    const { made } = (await call('drive-many', { links: `${linkTo(ROOT)}\n${linkTo(HAI)}`, customer: 'Công ty ABC' })).j
    for (const x of made) await settle(x.id)
    const got = (await call('events')).j.events.filter((e: any) => e.customer)
    expect(got).toHaveLength(2)
    expect(new Set(got.map((e: any) => e.customer.link)).size).toBe(1)
  })

  it('gộp nhiều link vào một sự kiện, Lấy lại đọc mọi thư mục', async () => {
    await call('drive-key', { key: KEY })
    folders[HAI] = [photo('anh-nam-00005', 'e.jpg', 5)]
    const { j } = await call('drive-many', { links: `${linkTo(ROOT)}\n${linkTo(HAI)}\n${linkTo('thu-muc-rieng-tu')}`, title: 'Gộp' })
    expect(j.made).toHaveLength(1)
    const id = j.made[0].id
    expect(await settle(id)).toMatchObject({ state: 'done', added: 4, unread: [linkTo('thu-muc-rieng-tu')], name: 'Cưới Lan Minh và 1 thư mục khác' })
    folders[HAI].push(photo('anh-sau-00006', 'f.jpg', 6))
    await call('drive', { event: id })
    expect(await settle(id)).toMatchObject({ added: 1, old: 4 })
    // Mọi link đều hỏng thì không để lại sự kiện trống.
    expect((await call('drive-many', { links: linkTo('thu-muc-rieng-tu'), title: 'Hỏng' })).status).toBe(400)
    expect((await call('events')).j.events).toHaveLength(2)
  })

  it('tải lần lượt; dừng một sự kiện đang chờ thì sự kiện khác vẫn chạy', async () => {
    await call('drive-key', { key: KEY })
    folders[HAI] = [photo('anh-nam-00005', 'e.jpg', 5)]
    let go = () => {}
    hold = new Promise((r) => (go = r))
    const { made } = (await call('drive-many', { links: `${linkTo(ROOT)}\n${linkTo(HAI)}` })).j
    expect((await info(made[1].id)).state).toBe('wait')
    await call('drive', { event: made[1].id, action: 'stop' })
    go()
    hold = null
    expect((await settle(made[0].id)).state).toBe('done')
    expect((await settle(made[1].id)).state).toBe('stop')
    expect(downloads).not.toContain('anh-nam-00005')
  })

  it('nhân viên dùng được sau khi chủ cài khoá, freelancer thì không', async () => {
    await call('accounts', { action: 'create', name: 'nhanvien', password: 'matkhau123', staff: true })
    await call('accounts', { action: 'create', name: 'tudo', password: 'matkhau123', staff: true, limited: true, events: [event] })
    const staff = (await call('login', { name: 'nhanvien', password: 'matkhau123' }, '')).j.token
    const free = (await call('login', { name: 'tudo', password: 'matkhau123' }, '')).j.token
    expect((await call('drive-key', { key: KEY }, staff)).status).toBe(403)
    await call('drive-key', { key: KEY })
    expect((await call('drive', { event, link }, free)).status).toBe(403)
    expect((await call('drive-many', { links: link }, free)).status).toBe(403)
    expect((await call('drive', { event, link }, staff)).status).toBe(200)
    await settle()
  })
})
