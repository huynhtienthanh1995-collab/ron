import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { AddressInfo } from 'node:net'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
// @ts-expect-error file .mjs không có kiểu
import { createApp, listen } from '../server/app.mjs'
import { RemoteClient, type RemoteSession } from '../src/main/remote'
import { parseCommand, type RemoteCommand, type RemoteStatus } from '../src/shared/remote'

const PW = 'admin12345'
const M = 'AAAA-BBBB-CCCC'
const EMAIL = 'lan@gmail.com'
const { privateKey } = crypto.generateKeyPairSync('ed25519')
let t = 0
let base = ''
let srv: { close(): void; closeAllConnections(): void; address(): AddressInfo }
let session: RemoteSession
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
  ...over
})

const client = (run: (c: RemoteCommand) => Promise<string>, s: () => RemoteSession | null = () => session): RemoteClient => {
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
  const app = createApp({
    dataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'remote-')),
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
    expect((await command('printer.select', { paper: 'A4', name: 'x' })).status).toBe(400)
    expect(parseCommand({ type: 'shell', args: {} })).toBeNull()
    expect(parseCommand({ type: 'printer.adjust', args: { paper: '2x6', adjust: { scale: 500, x: -99, y: 1, gap: 2 } } })).toEqual({
      type: 'printer.adjust',
      paper: '2x6',
      adjust: { scale: 110, x: -8, y: 1, gap: 2 }
    })
  })
})
