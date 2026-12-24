import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { AddressInfo } from 'node:net'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
// @ts-expect-error file .mjs không có kiểu
import { createApp, listen } from '../server/app.mjs'
import { RemoteClient, type RemoteSession } from '../src/main/remote'
import { parseCommand, type RemoteCommand, type RemoteReply, type RemoteStatus } from '../src/shared/remote'
import { editEvent, editSettings, editTemplate } from '../src/shared/remote-edit'
import type { BoothEvent, Settings, Template } from '../src/shared/types'

const PW = 'admin12345'
const M = 'AAAA-BBBB-CCCC'
const EMAIL = 'lan@gmail.com'
const { privateKey } = crypto.generateKeyPairSync('ed25519')
let t = 0
let base = ''
let srv: { close(): void; closeAllConnections(): void; address(): AddressInfo }
let session: RemoteSession
let dataDir = ''
let enabled = true
let clients: RemoteClient[] = []

const call = async (method: string, p: string, body?: object, headers: Record<string, string> = {}): Promise<{ status: number; j: any }> => {
  const r = await fetch(base + p, { method, headers: { 'content-type': 'application/json', authorization: `Bearer ${PW}`, ...headers }, body: body && JSON.stringify(body) })
  return { status: r.status, j: await r.json() }
}
const booths = async (): Promise<any[]> => (await call('GET', '/api/admin/booths')).j.booths
const command = (type: string, args: object = {}): ReturnType<typeof call> => call('POST', '/api/admin/booth-command', { email: EMAIL, machine: M, type, args })
const poll = (body: object): ReturnType<typeof call> => call('POST', '/api/remote/poll', { email: EMAIL, token: session.token, machineCode: M, ...body })

const status = (over: Partial<RemoteStatus> = {}): RemoteStatus => ({
  level: 2,
  photos: false,
  live: false,
  albumUrl: '',
  name: 'BOOTH-1',
  version: '0.1.8',
  platform: 'win32',
  event: 'Tiệc cưới',
  printCount: 3,
  printLimit: 0,
  busy: false,
  camera: { driver: 'canon', connected: true, model: 'EOS R50', message: '' },
  printEnabled: true,
  printers: [],
  printerNames: ['DNP RX1'],
  defaultPrinter: '',
  update: { state: 'none', latest: '', progress: 0, error: '' },
  errors: [],
  stats: null,
  ...over
})

const client = (run: (c: RemoteCommand, file: (id: string) => Promise<Buffer>) => Promise<RemoteReply>, s: () => RemoteSession | null = () => session): RemoteClient => {
  const c = new RemoteClient({ session: s, enabled: () => enabled, status: async () => status(), run, wait: () => 10 })
  clients.push(c)
  return c
}
const until = async (f: () => boolean | Promise<boolean>): Promise<void> => {
  for (let i = 0; i < 200; i++) {
    if (await f()) return
    await new Promise((r) => setTimeout(r, 10))
  }
  throw new Error('chờ quá lâu')
}

beforeEach(async () => {
  t = Date.UTC(2026, 11, 24)
  enabled = true
  clients = []
  let code = ''
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'remote-'))
  const app = createApp({
    dataDir,
    privateKeyPem: privateKey.export({ type: 'pkcs8', format: 'pem' }),
    adminPassword: PW,
    sendMail: async (_to: string, _s: string, text: string) => void (code = /(\d{6})/.exec(text)![1]),
    now: () => t
  })
  srv = await listen(app, 0)
  base = `http://127.0.0.1:${srv.address().port}`
  await call('POST', '/api/auth/request', { email: EMAIL })
  const v = await call('POST', '/api/auth/verify', { email: EMAIL, code, machineCode: M })
  session = { server: base, email: EMAIL, token: v.j.token, machineCode: M }
})
afterEach(() => {
  enabled = false
  clients.forEach((c) => c.stop())
  srv.closeAllConnections()
  srv.close()
})

describe('hỗ trợ từ xa', () => {
  it('booth báo tình trạng, nhận lệnh và trả kết quả', async () => {
    const got: RemoteCommand[] = []
    const c = client(async (cmd) => {
      got.push(cmd)
      return 'Đã gửi lệnh in thử.'
    })
    await c.poke()
    const [b] = await booths()
    expect(b).toMatchObject({ online: true, machine: M, status: { name: 'BOOTH-1', camera: { model: 'EOS R50' }, printerNames: ['DNP RX1'] } })
    expect((await command('printer.test', { paper: '4x6' })).status).toBe(200)
    await until(async () => (await booths())[0].log[0].state === 'done')
    expect(got).toEqual([{ type: 'printer.test', paper: '4x6' }])
    expect((await booths())[0].log[0].message).toBe('Đã gửi lệnh in thử.')
    expect(c.info()).toMatchObject({ enabled: true, signedIn: true, lastAction: { ok: true } })
  })

  it('lệnh lỗi trên booth thì báo lại đúng câu lỗi', async () => {
    const c = client(async () => {
      throw new Error('Khách đang ở màn chụp nên chưa làm.')
    })
    await c.poke()
    await command('camera.reconnect')
    await until(async () => (await booths())[0].log[0].state === 'failed')
    expect((await booths())[0].log[0].message).toContain('Khách đang ở màn chụp')
  })

  it('mỗi lệnh chỉ giao một lần, lệnh trùng đang chạy thì từ chối', async () => {
    await poll({ enabled: true, status: status() })
    await command('printer.test', { paper: '4x6' })
    expect((await command('printer.test', { paper: '4x6' })).status).toBe(409)
    expect((await poll({ enabled: true, status: status() })).j.commands).toHaveLength(1)
    expect((await poll({ enabled: true, status: status() })).j.commands).toHaveLength(0)
    t += 4 * 60000
    expect((await booths())[0].log[0].state).toBe('unknown')
  })

  it('booth mất kết nối: không gửi được lệnh, lệnh đang chờ bị huỷ', async () => {
    await poll({ enabled: true, status: status() })
    await command('printer.test', { paper: '4x6' })
    t += 3 * 60000
    expect((await booths())[0].online).toBe(false)
    expect((await command('app.update')).status).toBe(409)
    const r = await poll({ enabled: true, status: status() })
    expect(r.j.commands).toHaveLength(0)
    expect((await booths())[0].log[0].state).toBe('expired')
  })

  it('tắt trên booth thì biến khỏi danh sách và không nhận lệnh', async () => {
    const c = client(async () => 'ok')
    await c.poke()
    enabled = false
    await c.signOff()
    expect(await booths()).toHaveLength(0)
    expect((await command('printer.test', { paper: '4x6' })).status).toBe(404)
  })

  it('dừng giữa lúc đang gọi máy chủ thì không gọi tiếp nữa', async () => {
    let n = 0
    let release = (): void => {}
    const c = new RemoteClient({
      session: () => session,
      enabled: () => enabled,
      status: () => (n++, new Promise((r) => (release = () => r(status())))),
      run: async () => 'ok',
      wait: () => 5
    })
    clients.push(c)
    const going = c.poke()
    c.stop()
    release()
    await going
    await new Promise((r) => setTimeout(r, 50))
    expect(n).toBe(1)
  })

  it('chưa bật hoặc chưa đăng nhập thì không gửi gì', async () => {
    enabled = false
    await client(async () => 'ok').poke()
    enabled = true
    await client(async () => 'ok', () => null).poke()
    expect(await booths()).toHaveLength(0)
  })

  it('sai phiên thì bị từ chối, booth hiện lý do', async () => {
    const c = client(async () => 'ok', () => ({ ...session, token: 'sai' }))
    await c.poke()
    expect(c.info().error).toContain('đăng nhập lại')
    expect(await booths()).toHaveLength(0)
  })

  it('trang quản lý phải đúng mật khẩu; sai 8 lần thì khoá 15 phút riêng địa chỉ đó', async () => {
    const bad = (ip: string, pw = 'sai'): ReturnType<typeof call> => call('GET', '/api/admin/booths', undefined, { authorization: `Bearer ${pw}`, 'x-forwarded-for': ip })
    for (let i = 0; i < 8; i++) expect((await bad('1.1.1.1')).status).toBe(401)
    expect((await bad('1.1.1.1', PW)).status).toBe(429)
    // Tự ghi thêm địa chỉ giả ở đầu không thoát được khoá.
    expect((await bad('9.9.9.9, 1.1.1.1', PW)).status).toBe(429)
    expect((await bad('2.2.2.2', PW)).status).toBe(200)
    t += 16 * 60000
    expect((await bad('1.1.1.1', PW)).status).toBe(200)
  })

  it('chỉ nhận lệnh trong danh sách, tham số được kiểm tra ở cả hai đầu', async () => {
    await poll({ enabled: true, status: status() })
    expect((await command('shell', { cmd: 'dir' })).status).toBe(400)
    expect((await command('printer.select', { paper: 'A3', name: 'x' })).status).toBe(400)
    expect(parseCommand({ type: 'shell', args: {} })).toBeNull()
    expect(parseCommand({ type: 'printer.adjust', args: { paper: '2x6', adjust: { scale: 500, x: -99, y: 1, gap: 2 } } })).toEqual({
      type: 'printer.adjust',
      paper: '2x6',
      adjust: { scale: 110, x: -8, y: 1, gap: 2 }
    })
  })
})

describe('sửa khung, sự kiện, xem ảnh từ xa', () => {
  const result = async (id: string): Promise<any> => {
    let r: any
    await until(async () => !['queued', 'sent'].includes((r = (await call('GET', `/api/admin/booth-result?id=${id}`)).j).state))
    return r
  }
  const db = (): string => fs.readFileSync(path.join(dataDir, 'db.json'), 'utf8')

  it('dữ liệu booth trả về tới được trang quản lý, tiếng Việt không vỡ', async () => {
    const big = 'Tiệc cưới Lan & Minh '.repeat(20000)
    await client(async () => ({ message: 'Đã xem.', data: { big } })).poke()
    const { j } = await command('album.list', { event: 'ev-1', page: 0 })
    const r = await result(j.id)
    expect(r).toMatchObject({ state: 'done', message: 'Đã xem.' })
    expect(r.data.big === big).toBe(true)
  })

  it('nội dung lệnh và ảnh không ghi xuống ổ đĩa của máy chủ', async () => {
    const got: RemoteCommand[] = []
    await client(async (c) => (got.push(c), { message: 'ok', data: { image: 'ANH-CUA-KHACH' } })).poke()
    await result((await command('settings.save', { value: { adminPin: '736251', share: { wifiPassword: 'wifi-bi-mat' } } })).j.id)
    await result((await command('album.image', { event: 'ev-1', session: 's-1', n: 0 })).j.id)
    expect(got[0]).toMatchObject({ type: 'settings.save', value: { adminPin: '736251' } })
    expect(db()).toContain('settings.save')
    expect(db()).not.toMatch(/736251|wifi-bi-mat|ANH-CUA-KHACH/)
    // Xem từng ảnh không ghi nhật ký cho đỡ rối, mở album thì có.
    expect((await booths())[0].log.map((c: any) => c.type)).toEqual(['settings.save'])
  })

  it('file tải lên chỉ booth đó lấy được, và chỉ trong vài phút', async () => {
    const png = Buffer.from([0x89, 0x50, 0, 255, 10, 13])
    let file: Buffer | null = null
    const c = client(async (cmd, get) => {
      if (cmd.type === 'template.overlay') file = await get(cmd.file)
      return 'ok'
    })
    await c.poke()
    const up = await fetch(`${base}/api/admin/booth-file?email=${encodeURIComponent(EMAIL)}&machine=${M}`, { method: 'POST', headers: { authorization: `Bearer ${PW}` }, body: png })
    const { id } = (await up.json()) as { id: string }
    expect((await result((await command('template.overlay', { template: '', name: 'Khung', file: id })).j.id)).state).toBe('done')
    expect(file).toEqual(png)

    const as = (s: object): Promise<Response> => fetch(`${base}/api/remote/file?id=${id}`, { headers: { 'x-booth': Buffer.from(JSON.stringify(s)).toString('base64url') } })
    expect((await as({ email: EMAIL, token: 'sai', machineCode: M })).status).toBe(401)
    t += 6 * 60000
    await poll({ enabled: true, status: status() })
    expect((await as({ email: EMAIL, token: session.token, machineCode: M })).status).toBe(404)
  })

  it('tải file lên, xem kết quả đều cần mật khẩu quản lý', async () => {
    await poll({ enabled: true, status: status() })
    const no = { authorization: 'Bearer sai' }
    expect((await call('GET', '/api/admin/booth-result?id=x', undefined, no)).status).toBe(401)
    expect((await call('POST', `/api/admin/booth-file?email=${EMAIL}&machine=${M}`, {}, no)).status).toBe(401)
  })

  const ev = { id: 'ev-1', name: 'Cưới', welcomeText: '', date: '2026-12-24', templateIds: ['t'], countdownSec: 3, copies: 1, printLimit: 0, printCount: 7, accentColor: '#ff7a1a', phoneUpload: false, createdAt: 1, cheeseImagePath: '/a.png' } as unknown as BoothEvent
  const tpl: Template = { id: 't', name: 'Khung', paper: '4x6', orientation: 'portrait', background: '#ffffff', slots: [{ x: 0, y: 0, w: 1, h: 1 }], showCaption: true, overlayPath: '/k.png' }

  it('sửa sự kiện: chỉ đổi trường cho phép, không đụng đường dẫn file hay số tờ đã in', () => {
    const r = editEvent(ev, { name: 'Tiệc', copies: 2, printCount: 0, id: 'x', cheeseImagePath: 'C:/secret.png', templateIds: [] })
    expect(r).toMatchObject({ id: 'ev-1', name: 'Tiệc', copies: 2, printCount: 7, cheeseImagePath: '/a.png', templateIds: ['t'] })
    expect(editEvent(ev, { drop: ['cheese'] }).cheeseImagePath).toBeUndefined()
    expect(() => editEvent(ev, { copies: 500 })).toThrow('copies')
    expect(() => editEvent(ev, { name: '  ' })).toThrow('tên')
    expect(() => editEvent(ev, { albumUrl: 'javascript:alert(1)' })).toThrow('Link')
  })

  it('sửa khung: ô ảnh phải nằm trong khung, không nhận đường dẫn ảnh từ xa', () => {
    const slots = [{ x: 0.1, y: 0.1, w: 0.5, h: 0.3 }]
    expect(editTemplate(tpl, { slots, overlayPath: '/etc/passwd' })).toMatchObject({ slots, overlayPath: '/k.png' })
    expect(() => editTemplate(tpl, { slots: [] })).toThrow()
    expect(() => editTemplate(tpl, { slots: [{ x: 0.9, y: 0, w: 0.5, h: 0.5 }] })).toThrow()
    expect(editTemplate(tpl, { paper: '2x6', orientation: 'landscape' }).orientation).toBe('portrait')
    expect(editTemplate(tpl, { paper: 'A4', orientation: 'landscape' })).toMatchObject({ paper: 'A4', orientation: 'landscape' })
    expect(parseCommand({ type: 'printer.test', args: { paper: 'A4' } })).toEqual({ type: 'printer.test', paper: 'A4' })
    expect(editTemplate(tpl, { dropOverlay: true }).overlayPath).toBeUndefined()
  })

  it('sửa cài đặt: không tự bật được hỗ trợ từ xa hay cho xem ảnh', () => {
    const s = { camera: { driver: 'canon' }, share: { enabled: false, port: 8088, wifiPassword: 'cu' }, album: { originals: false, folders: ['/a'] } } as unknown as Settings
    const r = editSettings(s, { remote: { enabled: true, photos: true }, album: { originals: true, folders: ['/x'] }, share: { enabled: true }, camera: { driver: 'sony', rotate: 90 } })
    expect(r).toEqual({ camera: { driver: 'canon', rotate: 90 }, share: { enabled: true, port: 8088, wifiPassword: 'cu' }, album: { originals: true, folders: ['/a'] } })
    expect(() => editSettings(s, { adminPin: '12' })).toThrow('PIN')
  })
})

describe('máy chính mở trang quản lý trong app', () => {
  const via = (s: object = {}): Record<string, string> => ({
    authorization: '',
    'x-booth': Buffer.from(JSON.stringify({ email: EMAIL, token: session.token, machineCode: M, ...s })).toString('base64url')
  })
  const mark = (manager: boolean, machine = M): ReturnType<typeof call> => call('POST', '/api/admin/update', { email: EMAIL, machine, manager })
  const refresh = async (): Promise<any> => (await call('POST', '/api/license/refresh', { email: EMAIL, token: session.token, machineCode: M })).j.account

  it('tài khoản thường không vào được, dù gửi đúng phiên của mình', async () => {
    expect((await call('GET', '/api/admin/customers', undefined, via())).status).toBe(401)
    expect((await call('GET', '/api/setup', undefined, via())).j.viaApp).toBe(false)
    expect((await call('POST', '/api/admin/update', { email: EMAIL, machine: M, manager: true }, via())).status).toBe(401)
    expect((await refresh()).manager).toBe(false)
  })

  it('đặt làm máy chính thì vào được không cần mật khẩu, bỏ quyền thì chặn ngay', async () => {
    expect((await mark(true)).status).toBe(200)
    expect((await refresh()).manager).toBe(true)
    expect((await call('GET', '/api/setup', undefined, via())).j.viaApp).toBe(true)
    const r = await call('GET', '/api/admin/customers', undefined, via())
    expect(r.status).toBe(200)
    expect(r.j.customers[0].machines[0]).toMatchObject({ code: M, manager: true })
    expect(JSON.stringify(r.j)).not.toContain('tokenHash')
    expect((await call('GET', '/api/admin/booths', undefined, via())).status).toBe(200)
    // Sai phiên hoặc máy khác của cùng tài khoản thì không.
    expect((await call('GET', '/api/admin/customers', undefined, via({ token: 'sai' }))).status).toBe(401)
    expect((await call('GET', '/api/admin/customers', undefined, via({ machineCode: 'XXXX-XXXX-XXXX' }))).status).toBe(401)
    await mark(false)
    expect((await call('GET', '/api/admin/customers', undefined, via())).status).toBe(401)
  })

  it('khoá tài khoản thì mất quyền', async () => {
    await mark(true)
    await call('POST', '/api/admin/update', { email: EMAIL, disabled: true })
    expect((await call('GET', '/api/admin/customers', undefined, via())).status).toBe(401)
  })

  it('đổi mật khẩu, Gmail, chọn máy chính vẫn cần mật khẩu', async () => {
    await mark(true)
    expect((await call('POST', '/api/admin/password', { password: 'chiem-quyen' }, via())).status).toBe(403)
    expect((await call('POST', '/api/admin/smtp', { user: 'a@b.vn', pass: '12345678' }, via())).status).toBe(403)
    expect((await call('GET', '/api/admin/settings', undefined, via())).status).toBe(403)
    expect((await call('POST', '/api/admin/update', { email: EMAIL, machine: M, manager: false }, via())).status).toBe(403)
    expect((await mark(true, 'constructor')).status).toBe(404)
  })

  it('địa chỉ đang bị khoá vì sai mật khẩu thì máy chính vẫn vào được', async () => {
    await mark(true)
    for (let i = 0; i < 8; i++) await call('GET', '/api/admin/booths', undefined, { authorization: 'Bearer sai' })
    expect((await call('GET', '/api/admin/booths')).status).toBe(429)
    expect((await call('GET', '/api/admin/booths', undefined, via())).status).toBe(200)
  })

  it('nhận số liệu sự kiện, giữ lại khi booth mất kết nối, booth bản cũ thì để trống', async () => {
    const ev = { id: 'x', name: 'Cưới <b>', date: '2026-12-24', current: true, sessions: 5, phone: 1, gifs: 0, photos: 12, prints: 7, printLimit: 100, lastAt: 1 }
    await poll({ enabled: true, status: status({ stats: [ev, { ...ev, prints: -4, sessions: 'x' as unknown as number }] }) })
    t += 10 * 60000
    const [b] = await booths()
    expect(b.online).toBe(false)
    expect(b.status.stats[0]).toMatchObject({ name: 'Cưới <b>', sessions: 5, photos: 12, prints: 7 })
    expect(b.status.stats[1]).toMatchObject({ prints: 0, sessions: 0 })
    await poll({ enabled: true, status: { ...status(), stats: undefined } })
    expect((await booths())[0].status.stats).toBeNull()
  })
})
