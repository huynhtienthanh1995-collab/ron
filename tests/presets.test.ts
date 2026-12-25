import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { AddressInfo } from 'node:net'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
// @ts-expect-error file .mjs không có kiểu
import { createApp, listen } from '../server/app.mjs'
// @ts-expect-error file .mjs không có kiểu
import { DEFAULT_ACCENT, deepen, INK_VERSION, inkOn } from '../server/accent.mjs'
import { accentVars, inkOn as appInk } from '../src/shared/accent'
import { RemoteClient, type RemoteSession } from '../src/main/remote'
import type { RemoteCommand, RemoteReply, RemoteStatus } from '../src/shared/remote'

// Booth giả lập chỉ giữ sự kiện và khung trong bộ nhớ, nhưng nói chuyện với máy chủ thật bằng đúng phần kết nối của app.

const PW = 'admin12345'
const EMAIL = 'lan@gmail.com'
const { privateKey } = crypto.generateKeyPairSync('ed25519')
const png = (n: number): Buffer => Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), Buffer.from([n])])
let t = 0
let base = ''
let code = ''
let dataDir = ''
let srv: { close(): void; closeAllConnections(): void; address(): AddressInfo }
let clients: RemoteClient[] = []

const call = async (method: string, p: string, body?: object | Buffer): Promise<{ status: number; j: any }> => {
  const r = await fetch(base + p, { method, headers: { authorization: `Bearer ${PW}` }, body: body && (Buffer.isBuffer(body) ? new Uint8Array(body) : JSON.stringify(body)) })
  return { status: r.status, j: await r.json() }
}
const start = async (): Promise<void> => {
  const app = createApp({
    dataDir,
    privateKeyPem: privateKey.export({ type: 'pkcs8', format: 'pem' }),
    adminPassword: PW,
    freeBytes: () => 1e12,
    sendMail: async (_to: string, _s: string, text: string) => void (code = /(\d{6})/.exec(text)![1]),
    now: () => t
  })
  srv = await listen(app, 0)
  base = `http://127.0.0.1:${srv.address().port}`
}
const stop = (): void => {
  srv.closeAllConnections()
  srv.close()
}

class FakeBooth {
  events = [{ id: 'e1', name: 'Tiệc cưới', date: '2026-12-24', templateIds: ['t0'], welcome: '', text: '', color: '#e8505b' }]
  templates = [{ id: 't0', name: 'Khung cũ', png: 0 }]
  current = 'e1'
  version = '0.1.22'
  level = 4
  busy = false
  badFrame = -1
  got: string[] = []
  /** Lệnh đổi gì đó trên booth nhận được lúc khách đang chụp. */
  whileBusy = 0
  session: RemoteSession = { server: base, email: EMAIL, token: '', machineCode: '' }
  client: RemoteClient | null = null

  static async make(machineCode: string): Promise<FakeBooth> {
    const b = new FakeBooth()
    await call('POST', '/api/auth/request', { email: EMAIL })
    const v = await call('POST', '/api/auth/verify', { email: EMAIL, code, machineCode })
    b.session = { server: base, email: EMAIL, token: v.j.token, machineCode }
    return b
  }
  async online(): Promise<void> {
    this.session.server = base
    this.client = new RemoteClient({ session: () => this.session, enabled: () => true, status: async () => this.status(), run: (c, f) => this.run(c, f), wait: () => 15 })
    clients.push(this.client)
    await this.client.poke()
  }
  offline(): void {
    this.client?.stop()
    t += 60000
  }
  get ev(): FakeBooth['events'][number] {
    return this.events.find((e) => e.id === this.current)!
  }
  names(): string[] {
    return this.ev.templateIds.map((id) => this.templates.find((x) => x.id === id)!.name)
  }
  private status(): RemoteStatus {
    return { level: this.level, version: this.version, busy: this.busy, name: 'BOOTH', event: this.ev.name, printers: [], camera: {}, update: {} } as unknown as RemoteStatus
  }
  private async run(c: RemoteCommand, file: (id: string) => Promise<Buffer>): Promise<RemoteReply> {
    this.got.push(c.type)
    if (this.busy) this.whileBusy++
    const event = (id: string): FakeBooth['events'][number] => this.events.find((e) => e.id === id)!
    switch (c.type) {
      case 'event.list':
        return { message: '', data: { current: this.current, events: structuredClone(this.events), templates: this.templates.map(({ id, name }) => ({ id, name })) } }
      case 'event.save': {
        const v = c.value as Record<string, any>
        let e = event(c.event)
        if (!e) this.events.push((e = { ...structuredClone(this.ev), id: `e${this.events.length + 1}` }))
        if (v.name) Object.assign(e, { name: v.name, date: v.date })
        if (v.drop?.includes('welcome')) e.welcome = ''
        if (v.welcomeText) e.text = v.welcomeText
        if (v.accentColor) e.color = v.accentColor
        return { message: 'Đã lưu.', data: { id: e.id } }
      }
      case 'event.image':
        event(c.event).welcome = `png${(await file(c.file)).at(-1)}`
        return 'Đã thêm ảnh.'
      case 'event.templates':
        event(c.event).templateIds = c.templates
        return 'Đã chọn khung.'
      case 'event.select':
        this.current = c.event
        return 'Đã chuyển.'
      case 'template.save': {
        const id = c.template || `t${this.templates.length + this.got.length}`
        const name = (c.value as { name: string }).name
        if (c.template) this.templates.find((x) => x.id === id)!.name = name
        else this.templates.push({ id, name, png: -1 })
        return { message: 'Đã tạo khung.', data: { id } }
      }
      case 'template.overlay': {
        const n = (await file(c.file)).at(-1)!
        if (n === this.badFrame) throw new Error('Ảnh khung không có chỗ trong suốt để đặt ảnh.')
        const x = this.templates.find((y) => y.id === c.template)!
        x.png = n
        return `Đã thay ảnh khung "${x.name}": 4x6 dọc, 2 ô ảnh.`
      }
      case 'template.remove':
        this.templates = this.templates.filter((x) => x.id !== c.template)
        return 'Đã xoá.'
      default:
        throw new Error('lệnh lạ')
    }
  }
}

const upload = async (n: number): Promise<string> => (await call('POST', '/api/admin/preset-file', png(n))).j.id
const JOB = { event: null, frames: [], only: true, replace: false, welcome: 'keep', wide: '', tall: '', dim: 40, hide: false, text: '' }
const preset = async (b: FakeBooth, job: object, until = '2026-12-26'): Promise<{ status: number; j: any }> =>
  call('POST', '/api/admin/presets', { booths: [{ email: EMAIL, machine: b.session.machineCode }], job: { ...JOB, ...job }, until })
const view = async (b: FakeBooth): Promise<any> => (await call('GET', '/api/admin/booths')).j.booths.find((x: any) => x.machine === b.session.machineCode)?.preset
const until = async (f: () => boolean | Promise<boolean>): Promise<void> => {
  for (let i = 0; i < 400; i++) {
    if (await f()) return
    await new Promise((r) => setTimeout(r, 20))
  }
  throw new Error('chờ quá lâu')
}
const state = (b: FakeBooth, s: string): Promise<void> => until(async () => (await view(b))?.state === s)

beforeEach(async () => {
  t = Date.UTC(2026, 11, 24, 5)
  clients = []
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'preset-'))
  await start()
})
afterEach(() => {
  clients.forEach((c) => c.stop())
  stop()
})

describe('đặt sẵn cho nhiều booth', { timeout: 15000 }, () => {
  it('booth mất mạng: giữ qua lần khởi động lại máy chủ, có mạng thì tự áp dụng, sự kiện cũ giữ nguyên', async () => {
    const b = await FakeBooth.make('AAAA-AAAA-AAAA')
    await b.online()
    b.offline()
    const r = await preset(b, { event: { name: 'Vinamilk', date: '2026-12-25' }, frames: [{ file: await upload(1), name: 'Xanh' }, { file: await upload(2), name: 'Hồng' }], welcome: 'set', wide: await upload(3), text: 'Xin chào' })
    expect(r.status).toBe(200)
    expect(await view(b)).toMatchObject({ state: 'waiting', text: expect.stringContaining('Đang chờ booth có mạng') })
    stop()
    await start()
    expect((await view(b)).state).toBe('waiting')
    await b.online()
    await state(b, 'done')
    expect(b.ev).toMatchObject({ name: 'Vinamilk', date: '2026-12-25', welcome: 'png3', text: 'Xin chào' })
    expect(b.names()).toEqual(['Xanh', 'Hồng'])
    expect(b.events[0]).toMatchObject({ name: 'Tiệc cưới', templateIds: ['t0'], welcome: '' })
    expect(b.templates).toHaveLength(3)
    expect((await view(b)).text).toContain('Xanh (4x6 dọc, 2 ô ảnh)')

    // Đặt lại y như cũ: dùng lại sự kiện và khung, không thêm trùng.
    await preset(b, { event: { name: 'Vinamilk', date: '2026-12-25' }, frames: [{ file: await upload(1), name: 'Xanh' }] })
    await state(b, 'done')
    expect(b.names()).toEqual(['Xanh'])
    expect(b.templates).toHaveLength(3)
    expect(b.events).toHaveLength(2)
  })

  it('khách đang chụp thì không gửi lệnh nào, kể cả khi khách vào giữa chừng', async () => {
    const b = await FakeBooth.make('AAAA-AAAA-AAAA')
    b.busy = true
    await b.online()
    await preset(b, { frames: [{ file: await upload(1), name: 'Xanh' }] })
    await new Promise((r) => setTimeout(r, 400))
    expect(b.got).toEqual([])
    b.busy = false
    await until(() => b.got.includes('template.save'))
    b.busy = true
    const sofar = b.whileBusy
    await new Promise((r) => setTimeout(r, 800))
    // Tối đa một lệnh đã lên đường trước khi máy chủ biết khách vào.
    expect(b.whileBusy - sofar).toBeLessThanOrEqual(1)
    expect(b.names()).toEqual(['Khung cũ'])
    b.busy = false
    await state(b, 'done')
    expect(b.names()).toEqual(['Xanh'])
  })

  it('cài đặt mới thay cái đang chờ; huỷ thì booth không đổi gì', async () => {
    const b = await FakeBooth.make('AAAA-AAAA-AAAA')
    await b.online()
    b.offline()
    await preset(b, { text: 'Cũ' })
    await preset(b, { text: 'Mới' })
    await b.online()
    await state(b, 'done')
    expect(b.ev.text).toBe('Mới')
    b.offline()
    await preset(b, { text: 'Bỏ' })
    expect((await call('POST', '/api/admin/preset-cancel', { email: EMAIL, machine: b.session.machineCode })).status).toBe(200)
    b.got = []
    await b.online()
    await new Promise((r) => setTimeout(r, 300))
    expect(b.got).toEqual([])
    expect(await view(b)).toMatchObject({ state: 'cancelled', text: 'Đã huỷ.' })
  })

  it('booth về muộn: quá hạn thì bỏ, đã sang sự kiện khác thì không đổi', async () => {
    const b = await FakeBooth.make('AAAA-AAAA-AAAA')
    await b.online()
    b.offline()
    expect((await preset(b, { text: 'A' }, '2026-12-23')).status).toBe(400)
    await preset(b, { text: 'A' }, '2026-12-24')
    t = Date.UTC(2026, 11, 24, 17, 0, 1) // 0 giờ ngày 25 ở Việt Nam
    b.got = []
    await b.online()
    await state(b, 'expired')
    b.offline()
    await preset(b, { text: 'A' })
    b.events.push({ ...b.ev, id: 'e2', name: 'Generali' })
    b.current = 'e2'
    await b.online()
    await state(b, 'failed')
    expect((await view(b)).text).toContain('sang "Generali"')
    expect(b.events.map((e) => e.text)).toEqual(['', ''])
  })

  it('app bản cũ: làm khung trước, hình nền chờ tới khi cập nhật app', async () => {
    const b = await FakeBooth.make('AAAA-AAAA-AAAA')
    b.version = '0.1.10'
    b.level = 2
    await b.online()
    await preset(b, { frames: [{ file: await upload(1), name: 'Xanh' }], welcome: 'set', tall: await upload(3) })
    await until(async () => b.names()[0] === 'Xanh' && (await view(b)).state === 'waiting')
    expect((await view(b)).text).toMatch(/^Xong.*Còn hình nền chờ booth cập nhật app lên 0\.1\.22/)
    expect(b.ev.welcome).toBe('')
    b.offline()
    b.version = '0.1.22'
    b.got = []
    await b.online()
    await state(b, 'done')
    expect(b.ev.welcome).toBe('png3')
    expect(b.got).toEqual(['event.list', 'event.image', 'event.save'])
  })

  it('màu chủ đạo: đúng màu trên app mới, app cũ được làm đậm để chữ trắng đọc được', async () => {
    const b = await FakeBooth.make('AAAA-AAAA-AAAA')
    b.version = INK_VERSION
    await b.online()
    expect((await preset(b, { accent: 'red;x' })).status).toBe(400)
    await preset(b, { accent: '#FFD400' })
    await state(b, 'done')
    expect(b.ev.color).toBe('#ffd400')
    expect(b.got).toEqual(['event.list', 'event.save'])
    b.offline()
    b.version = '0.1.10'
    b.level = 2
    await preset(b, { accent: '#ffd400' })
    await b.online()
    await state(b, 'done')
    expect(b.ev.color).toBe(deepen('#ffd400'))
    expect(b.ev.color).not.toBe('#ffd400')
  })

  it('chữ trên nút: app và máy chủ tính giống nhau, màu đậm giữ nguyên', () => {
    for (const c of ['#ffffff', '#ffd400', '#e8505b', '#000000', '#7fd1ae', '#1e88ff', '#f25500']) {
      expect(inkOn(c)).toBe(appInk(c))
      expect(inkOn(deepen(c))).toBe('#fff')
      if (inkOn(c) === '#fff') expect(deepen(c)).toBe(c)
    }
    expect(accentVars(undefined)).toEqual({ '--accent': DEFAULT_ACCENT, '--ink': '#fff' })
  })

  it('khung hỏng: báo lỗi, sự kiện đang chạy giữ nguyên, thử lại được', async () => {
    const b = await FakeBooth.make('AAAA-AAAA-AAAA')
    b.badFrame = 2
    await b.online()
    await preset(b, { event: { name: 'Vinamilk', date: '2026-12-25' }, frames: [{ file: await upload(1), name: 'Xanh' }, { file: await upload(2), name: 'Hồng' }] })
    await state(b, 'failed')
    expect(await view(b)).toMatchObject({ text: 'Khung "Hồng": Ảnh khung không có chỗ trong suốt để đặt ảnh.', retry: true })
    expect(b.current).toBe('e1')
    expect(b.names()).toEqual(['Khung cũ'])
    expect(b.templates.map((x) => x.name)).toEqual(['Khung cũ', 'Xanh'])
    b.badFrame = -1
    await call('POST', '/api/admin/preset-retry', { email: EMAIL, machine: b.session.machineCode })
    await state(b, 'done')
    expect(b.names()).toEqual(['Xanh', 'Hồng'])
    expect(b.templates).toHaveLength(3)
  })

  it('chặn khi thiếu mật khẩu, file lạ, ảnh không có trên máy chủ', async () => {
    const b = await FakeBooth.make('AAAA-AAAA-AAAA')
    await b.online()
    for (const p of ['presets', 'preset-file', 'preset-cancel', 'preset-retry']) expect((await fetch(`${base}/api/admin/${p}`, { method: 'POST', body: '{}' })).status).toBe(401)
    expect((await call('POST', '/api/admin/preset-file', Buffer.from('<html>'))).status).toBe(400)
    expect((await preset(b, { frames: [{ file: '../db.json', name: 'x' }] })).status).toBe(400)
    expect((await preset(b, {})).status).toBe(400)
  })
})
