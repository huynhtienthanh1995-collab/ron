import crypto from 'node:crypto'
import fs from 'node:fs'
import type { AddressInfo } from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
// @ts-expect-error file .mjs không có kiểu
import { createApp, listen } from '../server/app.mjs'

const DAY = 86400000
const { privateKey } = crypto.generateKeyPairSync('ed25519')
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(996)])
const OWNER = 'Bearer admin12345'
type Res = { status: number; j: any }
type Booth = { email: string; token: string; machineCode: string }

let t = 0
let dir = ''
let base = ''
let code = ''
let app: { sweep(): Promise<void> }
let srv: { close(): void; closeAllConnections(): void; address(): AddressInfo }

const call = async (method: string, p: string, body?: unknown, authorization = '', headers: Record<string, string> = {}): Promise<Res> => {
  const raw = Buffer.isBuffer(body)
  const r = await fetch(base + p, { method, headers: { 'content-type': 'application/json', ...(authorization ? { authorization } : {}), ...headers }, body: raw ? new Uint8Array(body) : body === undefined ? undefined : JSON.stringify(body) })
  const text = await r.text()
  let j: any = text
  try {
    j = JSON.parse(text)
  } catch {
    /* ảnh hoặc trống */
  }
  return { status: r.status, j }
}
const owner = (p: string, body?: object): Promise<Res> => call(body ? 'POST' : 'GET', p, body, OWNER)
const verify = async (email: string, machineCode: string): Promise<Res> => {
  t += 61000
  await call('POST', '/api/auth/request', { email })
  return call('POST', '/api/auth/verify', { email, code, machineCode })
}
const booth = async (email: string, machineCode: string): Promise<Booth> => ({ email, machineCode, token: (await verify(email, machineCode)).j.token })
const xBooth = (b: Booth): Record<string, string> => ({ 'x-booth': Buffer.from(JSON.stringify(b)).toString('base64url') })
const poll = (b: Booth, over: object = {}): Promise<Res> => call('POST', '/api/remote/poll', { ...b, enabled: true, status: { level: 4, photos: true, live: true, version: '0.1.23', name: `May ${b.machineCode}` }, ...over })
const newId = (): string => crypto.randomBytes(16).toString('base64url')
/** Booth đưa một lượt chụp lên web; trả về mã album sự kiện. */
const shoot = async (b: Booth, title: string, event = newId()): Promise<{ event: string; put: Res; open: Res }> => {
  const id = newId()
  const open = await call('POST', '/api/web/album', { ...b, id, files: ['ronbooth.jpg'], title, event: { id: event, title } })
  const put = open.status === 200 ? await call('POST', `/api/web/file?id=${id}&name=ronbooth.jpg`, JPEG, '', xBooth(b)) : open
  return { event, put, open }
}
const company = async (name: string, adminEmail: string, email: string, over: object = {}): Promise<{ id: string; auth: string; temp: string }> => {
  const { j } = await owner('/api/admin/company-create', { name, adminEmail, maxMachines: 2, quotaGb: 1, ...over })
  await owner('/api/admin/company-update', { id: j.id, addAccount: email })
  const first = await call('POST', '/api/company/login', { email: adminEmail, password: j.password })
  const next = await call('POST', '/api/company/password', { old: j.password, password: `mat-khau-${name}` }, `Company ${first.j.token}`)
  return { id: j.id, temp: j.password, auth: `Company ${next.j.token}` }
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

let A: { id: string; auth: string; temp: string }
let B: typeof A
let boothA: Booth
let boothB: Booth
let boothRon: Booth
const at = (b: Booth): { email: string; machine: string } => ({ email: b.email, machine: b.machineCode })
const query = (b: Booth): string => `email=${encodeURIComponent(b.email)}&machine=${encodeURIComponent(b.machineCode)}`

beforeEach(async () => {
  t = Date.parse('2026-12-25T03:00:00Z')
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ron-cty-'))
  await start()
  A = await company('Cong ty A', 'sep@a.vn', 'booth@a.vn')
  B = await company('Cong ty B', 'sep@b.vn', 'booth@b.vn')
  boothA = await booth('booth@a.vn', 'AAAA-1')
  boothB = await booth('booth@b.vn', 'BBBB-1')
  boothRon = await booth('ron@ron.vn', 'RRRR-1')
  await owner('/api/admin/update', { email: 'ron@ron.vn', company: true })
  for (const b of [boothA, boothB, boothRon]) await poll(b)
})
afterEach(() => {
  stop()
  fs.rmSync(dir, { recursive: true, force: true })
})

describe('công ty chỉ thấy dữ liệu của mình', () => {
  it('danh sách booth và album được lọc, chủ phần mềm vẫn thấy hết', async () => {
    await shoot(boothA, 'Cưới A')
    await shoot(boothB, 'Cưới B')
    await shoot(boothRon, 'Cưới Ron')
    const list = await call('GET', '/api/admin/booths', undefined, A.auth)
    expect(list.j.booths.map((b: any) => b.email)).toEqual(['booth@a.vn'])
    expect(list.j.idle).toEqual([])
    const web = await call('GET', '/api/admin/web-events', undefined, A.auth)
    expect(web.j.events.map((e: any) => e.title)).toEqual(['Cưới A'])
    expect(web.j).not.toHaveProperty('free')
    const me = await call('GET', '/api/company/me', undefined, A.auth)
    expect(JSON.stringify(me.j)).not.toMatch(/b\.vn|ron@/)
    expect(JSON.stringify(me.j)).not.toMatch(/scrypt|"pw"|sessions/)
    expect((await owner('/api/admin/booths')).j.booths).toHaveLength(3)
    expect((await owner('/api/admin/web-events')).j.events).toHaveLength(3)
  })

  it('đổi mã sang booth, album, lệnh của công ty khác thì không được, ở mọi đường', async () => {
    const { event } = await shoot(boothB, 'Cưới B')
    const cmd = await call('POST', '/api/admin/booth-command', { ...at(boothB), type: 'album.list', args: { event: 'x', page: 0 } }, B.auth)
    expect(cmd.status).toBe(200)
    const [given] = (await poll(boothB)).j.commands
    await call('POST', `/api/remote/data?id=${given.id}`, Buffer.from('{"items":["riêng tư"]}'), '', xBooth(boothB))
    await poll(boothB, { results: [{ id: given.id, ok: true }] })

    const until = '2026-12-27'
    const job = { welcome: 'keep', text: 'Xin chào' }
    const tries: [string, string, unknown?][] = [
      ['POST', '/api/admin/booth-command', { ...at(boothB), type: 'camera.reconnect' }],
      ['POST', '/api/admin/booth-name', { ...at(boothB), name: 'x' }],
      ['POST', '/api/admin/booth-command', { email: 'BOOTH@B.VN ', machine: 'BBBB-1', type: 'live.start' }],
      // Email của mình kèm máy của người khác, và ngược lại.
      ['POST', '/api/admin/booth-command', { email: 'booth@a.vn', machine: 'BBBB-1', type: 'live.start' }],
      ['POST', '/api/admin/booth-command', { email: 'booth@b.vn', machine: 'AAAA-1', type: 'live.start' }],
      ['POST', '/api/admin/booth-command', { email: '__proto__', machine: 'constructor', type: 'live.start' }],
      ['GET', `/api/admin/booth-result?id=${cmd.j.id}`],
      ['GET', '/api/admin/booth-result?id=khong-co'],
      ['GET', `/api/admin/booth-live?${query(boothB)}`],
      ['POST', `/api/admin/booth-file?${query(boothB)}`, JPEG],
      ['POST', '/api/admin/web-password', { id: event, password: 'doimatkhau' }],
      ['POST', '/api/admin/presets', { booths: [at(boothB)], job, until }],
      ['POST', '/api/admin/presets', { booths: [at(boothA), at(boothB)], job, until }],
      ['POST', '/api/admin/presets', { booths: { every: 1 }, job, until }],
      ['POST', '/api/admin/preset-cancel', at(boothB)],
      ['POST', '/api/admin/preset-retry', at(boothRon)]
    ]
    for (const [m, p, body] of tries) expect([p, (await call(m, p, body, A.auth)).status]).toEqual([p, 404])
    // Chính chủ thì được.
    expect((await call('GET', `/api/admin/booth-result?id=${cmd.j.id}`, undefined, B.auth)).j.data.items).toEqual(['riêng tư'])
    expect((await call('POST', '/api/admin/web-password', { id: event, password: 'matkhauB' }, B.auth)).status).toBe(200)
    expect((await call('POST', '/api/admin/presets', { booths: [at(boothA)], job, until }, A.auth)).status).toBe(200)
  })

  it('ảnh khung công ty khác đã tải lên thì không dùng được', async () => {
    const up = await call('POST', '/api/admin/preset-file', JPEG, B.auth)
    const mine = await call('POST', '/api/admin/preset-file', JPEG, A.auth)
    expect(up.j.id).not.toBe(mine.j.id)
    const set = (file: string, auth: string, b: Booth): Promise<Res> => call('POST', '/api/admin/presets', { booths: [at(b)], job: { frames: [{ file, name: 'K' }] }, until: '2026-12-27' }, auth)
    expect((await set(up.j.id, A.auth, boothA)).status).toBe(400)
    expect((await set(mine.j.id, A.auth, boothA)).status).toBe(200)
    expect((await set(mine.j.id.split('.')[1], A.auth, boothA)).status).toBe(400)
  })

  it('hình trực tiếp chỉ tới người của công ty đó', async () => {
    const watch = call('GET', `/api/admin/booth-live?${query(boothB)}`, undefined, B.auth)
    await new Promise((r) => setTimeout(r, 100))
    expect((await call('POST', '/api/remote/live', JPEG, '', xBooth(boothB))).j.watch).toBe(true)
    expect((await watch).status).toBe(200)
    expect((await call('GET', `/api/admin/booth-live?${query(boothB)}`, undefined, A.auth)).status).toBe(404)
  })

  it('mọi đường quản lý khác đều bị chặn, kể cả đường thêm sau này', async () => {
    const src = fs.readFileSync(path.join(__dirname, '../server/app.mjs'), 'utf8')
    const may = new Set([...src.split('const COMPANY_MAY = {')[1].split('\n  }')[0].matchAll(/'((?:GET|POST) [^']+)':/g)].map((m) => m[1]))
    const all = new Set([...src.matchAll(/async '((?:GET|POST) \/api\/admin\/[^']+)'/g)].map((m) => m[1]))
    const closed = [...all].filter((r) => !may.has(r))
    expect(may.size).toBe(14)
    expect(closed).toEqual(expect.arrayContaining(['GET /api/admin/customers', 'POST /api/admin/update', 'GET /api/admin/companies', 'POST /api/admin/company-update', 'POST /api/admin/company-admin', 'POST /api/admin/booth-allow', 'POST /api/admin/smtp']))
    for (const r of closed) {
      const [m, p] = r.split(' ')
      expect([r, (await call(m, p, m === 'POST' ? { id: A.id, email: 'booth@a.vn', licenseDays: 365, maxMachines: 99 } : undefined, A.auth)).status]).toEqual([r, 403])
    }
    expect((await owner('/api/admin/companies')).j.companies.find((c: any) => c.id === A.id)).toMatchObject({ maxMachines: 2, licenseEnd: null })
  })

  it('phiên của công ty không dùng ké được quyền máy chính, và không vào được bằng kiểu mật khẩu quản lý', async () => {
    await owner('/api/admin/update', { email: 'ron@ron.vn', machine: 'RRRR-1', manager: true })
    expect((await call('GET', '/api/admin/customers', undefined, '', xBooth(boothRon))).status).toBe(200)
    expect((await call('GET', '/api/admin/customers', undefined, A.auth, xBooth(boothRon))).status).toBe(403)
    expect((await call('GET', '/api/admin/booths', undefined, A.auth.replace('Company', 'Bearer'))).status).toBe(401)
    expect((await call('GET', '/api/admin/booths', undefined, 'Company x')).status).toBe(401)
    // Booth của công ty mua không thành máy chính hay máy của chủ phần mềm được.
    expect((await owner('/api/admin/update', { email: 'booth@a.vn', machine: 'AAAA-1', manager: true })).status).toBe(409)
    expect((await owner('/api/admin/update', { email: 'booth@a.vn', company: true })).status).toBe(409)
  })

  it('nút dùng trang web cho mọi booth chỉ đụng booth của người bấm', async () => {
    expect((await call('POST', '/api/admin/web-all', {}, A.auth)).j.booths.map((b: any) => b.name)).toEqual(['May AAAA-1'])
    expect((await owner('/api/admin/web-all', {})).j.booths.map((b: any) => b.name)).toEqual(['May RRRR-1'])
  })
})

describe('đăng nhập của công ty', () => {
  it('mật khẩu tạm phải đổi trước, đổi xong mật khẩu và phiên cũ hết dùng', async () => {
    const r = (await owner('/api/admin/company-admin', { id: A.id, email: 'sep@a.vn', action: 'reset' })).j
    expect((await call('GET', '/api/admin/booths', undefined, A.auth)).status).toBe(401)
    const { j } = await call('POST', '/api/company/login', { email: 'SEP@a.vn', password: r.password })
    expect(j.must).toBe(true)
    const s = `Company ${j.token}`
    expect((await call('GET', '/api/admin/booths', undefined, s)).j.must).toBe(true)
    expect((await call('GET', '/api/company/me', undefined, s)).status).toBe(403)
    expect((await call('POST', '/api/company/password', { old: r.password, password: 'ngan' }, s)).status).toBe(400)
    const next = await call('POST', '/api/company/password', { old: r.password, password: 'mat-khau-moi-1' }, s)
    expect((await call('GET', '/api/admin/booths', undefined, s)).status).toBe(401)
    expect((await call('GET', '/api/admin/booths', undefined, `Company ${next.j.token}`)).status).toBe(200)
    expect((await call('POST', '/api/company/login', { email: 'sep@a.vn', password: r.password })).status).toBe(401)
    // Không có mật khẩu hay mã phiên nào nằm nguyên chữ trên ổ đĩa.
    const db = fs.readFileSync(path.join(dir, 'db.json'), 'utf8')
    for (const secret of [r.password, 'mat-khau-moi-1', next.j.token, A.temp]) expect(db).not.toContain(secret)
  })

  it('sai nhiều lần thì khoá, không khoá lây sang chủ phần mềm', async () => {
    for (let i = 0; i < 8; i++) expect((await call('POST', '/api/company/login', { email: 'sep@a.vn', password: 'sai' })).status).toBe(401)
    expect((await call('POST', '/api/company/login', { email: 'sep@a.vn', password: 'mat-khau-Cong ty A' })).status).toBe(429)
    expect((await owner('/api/admin/companies')).status).toBe(200)
    // Đổi địa chỉ mạng liên tục vẫn bị khoá theo tài khoản.
    for (let i = 0; i < 22; i++) await call('POST', '/api/company/login', { email: 'sep@a.vn', password: 'sai' }, '', { 'x-forwarded-for': `10.0.0.${i}` })
    const ok = (): Promise<Res> => call('POST', '/api/company/login', { email: 'sep@a.vn', password: 'mat-khau-Cong ty A' }, '', { 'x-forwarded-for': '10.0.1.1' })
    expect((await ok()).status).toBe(429)
    t += 16 * 60000
    expect((await ok()).status).toBe(200)
  })

  it('email không có tài khoản trả lời giống hệt sai mật khẩu', async () => {
    const a = await call('POST', '/api/company/login', { email: 'sep@a.vn', password: 'sai' })
    const b = await call('POST', '/api/company/login', { email: 'khong@co.vn', password: 'sai' })
    expect(b).toEqual(a)
  })

  it('phiên hết hạn sau một ngày, thoát là hết ngay, vẫn còn khi máy chủ khởi động lại', async () => {
    stop()
    await start()
    expect((await call('GET', '/api/company/me', undefined, A.auth)).status).toBe(200)
    expect((await call('POST', '/api/company/logout', undefined, A.auth)).status).toBe(200)
    expect((await call('GET', '/api/company/me', undefined, A.auth)).status).toBe(401)
    t += DAY + 1
    expect((await call('GET', '/api/company/me', undefined, B.auth)).status).toBe(401)
  })

  it('tên miền của khách không mở trang của công ty', async () => {
    const http = await import('node:http')
    const get = (p: string): Promise<number> => new Promise((done) => http.get(base + p, { headers: { host: 'san.ron.vn' } }, (r) => { r.resume(); done(r.statusCode!) }))
    expect(await get('/cong-ty')).toBe(404)
    expect((await call('GET', '/cong-ty')).status).toBe(200)
  })
})

describe('chủ phần mềm quản lý công ty', () => {
  const end = (key: string): number => JSON.parse(Buffer.from(key.split('.')[1], 'base64url').toString()).e
  const refresh = (b: Booth): Promise<Res> => call('POST', '/api/license/refresh', b)

  it('hạn và số máy tính chung cho cả công ty', async () => {
    await owner('/api/admin/company-update', { id: A.id, licenseDays: 30 })
    expect(end((await refresh(boothA)).j.key)).toBe(t + 30 * DAY)
    await owner('/api/admin/company-update', { id: A.id, addAccount: 'booth2@a.vn' })
    expect((await verify('booth2@a.vn', 'AAAA-2')).status).toBe(200)
    expect((await verify('booth2@a.vn', 'AAAA-3')).status).toBe(403)
    expect((await verify('booth@a.vn', 'AAAA-3')).status).toBe(403)
    await owner('/api/admin/company-update', { id: A.id, maxMachines: 3 })
    expect((await verify('booth@a.vn', 'AAAA-3')).status).toBe(200)
    for (const bad of [{ licenseDays: 'abc' }, { licenseDays: -5 }, { maxMachines: 0 }, { quotaGb: 1.5 }]) expect((await owner('/api/admin/company-update', { id: A.id, ...bad })).status).toBe(400)
  })

  it('khoá công ty: thoát người quản trị, chặn booth, link ảnh của khách vẫn mở', async () => {
    const { event } = await shoot(boothA, 'Cưới A')
    await owner('/api/admin/company-update', { id: A.id, disabled: true })
    expect((await call('GET', '/api/admin/booths', undefined, A.auth)).status).toBe(401)
    expect((await call('POST', '/api/company/login', { email: 'sep@a.vn', password: 'mat-khau-Cong ty A' })).status).toBe(403)
    expect((await refresh(boothA)).status).toBe(403)
    expect((await poll(boothA)).status).toBe(403)
    expect((await refresh(boothB)).status).toBe(200)
    expect((await call('GET', `/e/${event}`)).status).toBe(200)
    await owner('/api/admin/company-update', { id: A.id, disabled: false })
    expect((await refresh(boothA)).status).toBe(200)
  })

  it('khách đang dùng gắn vào công ty giữ hạn cũ, bỏ ra thì công ty thôi thấy, không chuyển sang công ty khác được', async () => {
    const old = await booth('cu@khach.vn', 'CCCC-1')
    await owner('/api/admin/update', { email: old.email, licenseDays: 100 })
    const before = end((await refresh(old)).j.key)
    expect((await owner('/api/admin/company-update', { id: A.id, addAccount: old.email })).status).toBe(200)
    expect(end((await refresh(old)).j.key)).toBe(before)
    await poll(old)
    expect((await call('GET', '/api/admin/booths', undefined, A.auth)).j.booths).toHaveLength(2)
    expect((await owner('/api/admin/company-update', { id: B.id, addAccount: old.email })).status).toBe(409)
    await owner('/api/admin/company-update', { id: A.id, removeAccount: old.email })
    expect((await call('GET', '/api/admin/booths', undefined, A.auth)).j.booths).toHaveLength(1)
    expect((await owner('/api/admin/company-update', { id: B.id, addAccount: old.email })).status).toBe(409)
    expect(end((await refresh(old)).j.key)).toBe(before)
    expect((await owner('/api/admin/company-update', { id: A.id, addAccount: 'ron@ron.vn' })).status).toBe(409)
  })

  it('album và nhật ký có từ trước khi vào công ty thì ẩn, trừ khi chủ phần mềm cho xem', async () => {
    const used = await booth('daco@ron.vn', 'DDDD-1')
    await owner('/api/admin/update', { email: used.email, company: true })
    await poll(used)
    const { event } = await shoot(used, 'Khách riêng của Ron')
    await owner('/api/admin/booth-command', { ...at(used), type: 'camera.reconnect' })
    await owner('/api/admin/update', { email: used.email, company: false })
    t += 1000
    const add = { id: A.id, addAccount: used.email }
    expect((await owner('/api/admin/company-update', add)).j).toEqual({ ok: false, oldAlbums: 1 })
    expect((await call('GET', '/api/admin/booths', undefined, A.auth)).j.booths).toHaveLength(1)
    await owner('/api/admin/company-update', { ...add, withOld: false })
    const titles = async (): Promise<string[]> => (await call('GET', '/api/admin/web-events', undefined, A.auth)).j.events.map((e: any) => e.title)
    expect(await titles()).toEqual([])
    expect((await call('POST', '/api/admin/web-password', { id: event, password: 'doimatkhau' }, A.auth)).status).toBe(404)
    expect((await call('GET', '/api/admin/booths', undefined, A.auth)).j.booths.find((b: any) => b.email === used.email).log).toEqual([])
    // Đổi link album cũ không biến nó thành album mới.
    const moved = newId()
    await call('POST', '/api/web/event', { ...used, id: moved, old: event, title: 'Khách riêng của Ron' })
    expect(await titles()).toEqual([])
    await shoot(used, 'Tiệc mới')
    expect(await titles()).toEqual(['Tiệc mới'])
    await owner('/api/admin/company-update', { id: A.id, removeAccount: used.email })
    expect(await titles()).toEqual([])
    await owner('/api/admin/company-update', { ...add, withOld: true })
    expect(await titles()).toHaveLength(2)
  })

  it('gỡ máy cũ thì công ty vẫn thấy album của máy đó, nhưng không điều khiển được nữa', async () => {
    await shoot(boothA, 'Cưới A')
    await owner('/api/admin/update', { email: 'booth@a.vn', removeMachine: 'AAAA-1' })
    expect((await call('GET', '/api/admin/web-events', undefined, A.auth)).j.events).toHaveLength(1)
    expect((await call('POST', '/api/admin/booth-command', { ...at(boothA), type: 'live.start' }, A.auth)).status).toBe(404)
  })

  it('khoá công ty giữa lúc yêu cầu đang gửi dở thì yêu cầu đó bị chặn', async () => {
    const http = await import('node:http')
    const body = JSON.stringify({ ...at(boothA), type: 'camera.reconnect' })
    const done = new Promise<number>((ok) => {
      const r = http.request(`${base}/api/admin/booth-command`, { method: 'POST', headers: { authorization: A.auth, 'content-length': body.length } }, (x) => { x.resume(); ok(x.statusCode!) })
      r.write(body.slice(0, 10))
      setTimeout(async () => {
        await owner('/api/admin/company-update', { id: A.id, disabled: true })
        r.end(body.slice(10))
      }, 100)
    })
    expect(await done).toBe(401)
  })

  it('máy chính không tạo công ty hay cấp lại mật khẩu được', async () => {
    await owner('/api/admin/update', { email: 'ron@ron.vn', machine: 'RRRR-1', manager: true })
    const app_ = (p: string, body: object): Promise<Res> => call('POST', p, body, '', xBooth(boothRon))
    expect((await app_('/api/admin/company-admin', { id: A.id, email: 'sep@a.vn', action: 'reset' })).status).toBe(403)
    expect((await app_('/api/admin/company-create', { name: 'X', adminEmail: 'x@x.vn' })).status).toBe(403)
    expect((await app_('/api/admin/company-update', { id: A.id, licenseDays: 30 })).status).toBe(200)
  })
})

describe('dung lượng và nhật ký', () => {
  it('hết dung lượng thì chỉ công ty đó ngừng nhận ảnh mới, đếm lại đúng sau khi khởi động lại', async () => {
    const { event, put } = await shoot(boothA, 'Cưới A')
    expect(put.status).toBe(200)
    const used = async (): Promise<number> => (await call('GET', '/api/admin/disk', undefined, A.auth)).j.used
    expect(await used()).toBe(1000)
    stop()
    await start()
    expect(await used()).toBe(0)
    await app.sweep()
    expect(await used()).toBe(1000)
    // Giả một file 1 GB (file rỗng ruột, không tốn ổ đĩa).
    const [first] = fs.readdirSync(path.join(dir, 'albums'))
    fs.truncateSync(path.join(dir, 'albums', first, 'ronbooth.jpg'), 1e9)
    await app.sweep()
    expect((await call('GET', '/api/admin/disk', undefined, A.auth)).j).toMatchObject({ low: true, full: true })
    expect((await shoot(boothA, 'Cưới A', event)).open.status).toBe(507)
    expect((await shoot(boothB, 'Cưới B')).put.status).toBe(200)
    expect((await shoot(boothRon, 'Cưới Ron')).put.status).toBe(200)
    // Xoá lượt chụp tại booth thì có chỗ lại.
    await call('POST', '/api/web/remove', { ...boothA, id: first })
    expect((await shoot(boothA, 'Cưới A', event)).put.status).toBe(200)
  })

  it('dung lượng 0 là không cho đưa ảnh lên', async () => {
    await owner('/api/admin/company-update', { id: A.id, quotaGb: 0 })
    expect((await call('POST', '/api/web/status', boothA)).status).toBe(403)
  })

  it('ảnh khách gửi của công ty nằm thư mục riêng dù trùng tên sự kiện', async () => {
    const small = Buffer.from('ffd8ffc0000b080010001001011100ffd9', 'hex')
    for (const b of [boothA, boothB, boothRon]) {
      const id = newId()
      await call('POST', '/api/web/inbox', { ...b, id, need: 1, title: 'Cưới' })
      expect((await call('POST', `/u/${id}?k=1`, small)).status).toBe(200)
    }
    const root = path.join(dir, 'khach-gui')
    expect(fs.readdirSync(path.join(root, 'Cưới'))).toHaveLength(1)
    const orgs = fs.readdirSync(path.join(root, 'Công ty mua'))
    expect(orgs).toHaveLength(2)
    for (const o of orgs) expect(fs.readdirSync(path.join(root, 'Công ty mua', o, 'Cưới'))).toHaveLength(1)
  })

  it('chủ phần mềm mở ảnh của công ty thì công ty đó thấy trong nhật ký', async () => {
    const { event } = await shoot(boothA, 'Cưới A')
    await owner('/api/admin/web-open', { id: event })
    await owner('/api/admin/booth-command', { ...at(boothA), type: 'album.list', args: { page: 0 } })
    await call('POST', '/api/admin/booth-command', { ...at(boothA), type: 'settings.save', args: { value: { adminPin: '987654' } } }, A.auth)
    const { log } = (await call('GET', '/api/company/me', undefined, A.auth)).j
    expect(log.slice(0, 3)).toMatchObject([
      { by: 'sep@a.vn', what: 'May AAAA-1: settings.save' },
      { by: 'owner', what: 'May AAAA-1: album.list' },
      { by: 'owner', what: 'Album "Cưới A": mở xem' }
    ])
    expect(JSON.stringify(log)).not.toContain('987654')
    expect(JSON.stringify((await call('GET', '/api/company/me', undefined, B.auth)).j.log)).not.toContain('AAAA-1')
  })
})
