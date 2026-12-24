import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { AddressInfo } from 'node:net'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
// @ts-expect-error file .mjs không có kiểu
import { createApp, listen } from '../server/app.mjs'
import { CameraManager } from '../src/main/camera/manager'
import { LiveStream } from '../src/main/live-stream'
import type { RemoteSession } from '../src/main/remote'

const PW = 'admin12345'
const M = 'AAAA-BBBB-CCCC'
const EMAIL = 'lan@gmail.com'
const jpeg = (n: number): Buffer => Buffer.from([0xff, 0xd8, n, 0xff, 0xd9])
const { privateKey } = crypto.generateKeyPairSync('ed25519')
let t = 0
let base = ''
let dataDir = ''
let srv: { close(): void; closeAllConnections(): void; address(): AddressInfo }
let session: RemoteSession
let streams: LiveStream[] = []
let allowed = true

const until = async (f: () => boolean | Promise<boolean>): Promise<void> => {
  for (let i = 0; i < 300; i++) {
    if (await f()) return
    await new Promise((r) => setTimeout(r, 10))
  }
  throw new Error('chờ quá lâu')
}
const post = async (p: string, body: object): Promise<any> =>
  (await fetch(base + p, { method: 'POST', headers: { authorization: `Bearer ${PW}` }, body: JSON.stringify(body) })).json()
const poll = (live: boolean, enabled = true): Promise<any> => post('/api/remote/poll', { ...session, enabled, status: { level: 3, live } })
const view = (after = 0, pw = PW): Promise<Response> =>
  fetch(`${base}/api/admin/booth-live?email=${EMAIL}&machine=${M}&after=${after}`, { headers: { authorization: `Bearer ${pw}` } })
const push = (body: Buffer, s: object = session): Promise<Response> =>
  fetch(`${base}/api/remote/live`, { method: 'POST', headers: { 'x-booth': Buffer.from(JSON.stringify(s)).toString('base64url'), 'x-rotate': '90' }, body: new Uint8Array(body) })

beforeEach(async () => {
  t = Date.UTC(2026, 11, 24)
  allowed = true
  streams = []
  let code = ''
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'live-'))
  srv = await listen(
    createApp({
      dataDir,
      privateKeyPem: privateKey.export({ type: 'pkcs8', format: 'pem' }),
      adminPassword: PW,
      sendMail: async (_to: string, _s: string, text: string) => void (code = /(\d{6})/.exec(text)![1]),
      now: () => t
    }),
    0
  )
  base = `http://127.0.0.1:${srv.address().port}`
  await post('/api/auth/request', { email: EMAIL })
  const v = await post('/api/auth/verify', { email: EMAIL, code, machineCode: M })
  session = { server: base, email: EMAIL, token: v.token, machineCode: M }
})
afterEach(async () => {
  allowed = false
  await until(() => streams.every((s) => !s.watching()))
  srv.closeAllConnections()
  srv.close()
})

describe('hình trực tiếp qua máy chủ', () => {
  it('booth không bật thì không xem được, và máy chủ không nhận hình', async () => {
    await poll(false)
    expect((await view()).status).toBe(404)
    expect(await (await push(jpeg(1))).json()).toEqual({ watch: false })
  })

  it('người xem nhận khung mới nhất kèm góc xoay; không ghi ra ổ đĩa', async () => {
    await poll(true)
    const first = view()
    await until(async () => (await (await push(jpeg(7))).json()).watch)
    const r = await first
    expect(r.status).toBe(200)
    expect(r.headers.get('x-rotate')).toBe('90')
    expect(Buffer.from(await r.arrayBuffer())).toEqual(jpeg(7))
    await push(jpeg(8))
    await push(jpeg(9))
    expect(Buffer.from(await (await view(Number(r.headers.get('x-seq')))).arrayBuffer())).toEqual(jpeg(9))
    expect(fs.readdirSync(dataDir)).toEqual(['db.json'])
  })

  it('không còn ai xem thì báo booth dừng và xoá hình; tắt hỗ trợ từ xa cũng dừng', async () => {
    await poll(true)
    const v = view()
    await until(async () => (await (await push(jpeg(1))).json()).watch)
    await v
    t += 9000
    expect(await (await push(jpeg(2))).json()).toEqual({ watch: false })
    const again = view()
    await until(async () => (await (await push(jpeg(3))).json()).watch)
    await again
    await poll(true, false)
    expect(await (await push(jpeg(4))).json()).toEqual({ watch: false })
    expect((await view()).status).toBe(404)
  })

  it('cần mật khẩu để xem, đúng phiên booth để gửi, chỉ nhận JPEG', async () => {
    await poll(true)
    expect((await view(0, 'sai')).status).toBe(401)
    expect((await push(jpeg(1), { ...session, token: 'sai' })).status).toBe(401)
    expect((await push(Buffer.from('<html>'))).status).toBe(400)
  })
})

describe('booth gửi hình', () => {
  const stream = (over: object = {}): { s: LiveStream; log: string[]; emit(b: Buffer): void } => {
    const log: string[] = []
    let cb: (b: Buffer) => void = () => {}
    const s = new LiveStream({
      session: () => session,
      allowed: () => allowed,
      busy: () => false,
      native: () => true,
      rotate: () => 0,
      watch: async (f) => (log.push('watch'), void (cb = f)),
      unwatch: async () => void log.push('unwatch'),
      webcam: async () => jpeg(5),
      webcamStop: () => {},
      shrink: (b) => b,
      onWatching: (on) => log.push(on ? 'hiện' : 'ẩn'),
      wait: (ms) => Math.min(ms, 10),
      ...over
    })
    streams.push(s)
    return { s, log, emit: (b) => cb(b) }
  }

  it('gửi khi có người xem, tự dừng và trả máy ảnh khi họ đóng trang', async () => {
    await poll(true)
    const v = view()
    const { s, log, emit } = stream()
    await s.start()
    emit(jpeg(3))
    expect(Buffer.from(await (await v).arrayBuffer())).toEqual(jpeg(3))
    expect(log).toEqual(['watch', 'hiện'])
    t += 9000
    emit(jpeg(4))
    await until(() => !s.watching())
    expect(log).toEqual(['watch', 'hiện', 'unwatch', 'ẩn'])
  })

  it('tắt công tắc trên booth thì dừng ngay; chưa bật thì không chạy', async () => {
    await poll(true)
    const v = view()
    const { s } = stream({ native: () => false })
    await s.start()
    expect((await v).status).toBe(200)
    allowed = false
    await until(() => !s.watching())
    await expect(s.start()).rejects.toThrow('chưa cho xem')
  })

  it('máy ảnh chưa kết nối thì báo lỗi và không treo', async () => {
    const { s } = stream({
      watch: async () => {
        throw new Error('Máy ảnh chưa kết nối.')
      }
    })
    await expect(s.start()).rejects.toThrow('chưa kết nối')
    expect(s.watching()).toBe(false)
  })
})

describe('live view dùng chung giữa màn chụp và người xem từ xa', () => {
  const setup = (): { cam: CameraManager; log: string[]; emit(b: Buffer): void } => {
    const cam = new CameraManager('/x')
    const log: string[] = []
    let cb: ((b: Buffer) => void) | null = null
    const driver = {
      status: () => ({ driver: 'canon', connected: true }),
      startLiveView: async (f: (b: Buffer) => void) => (log.push('start'), void (cb = f)),
      stopLiveView: async () => (log.push('stop'), void (cb = null))
    }
    Object.assign(cam as object, { driver, kind: 'canon' })
    return { cam, log, emit: (b) => cb?.(b) }
  }

  it('khách đang chụp thì xem ké, người xem rời đi không làm tắt hình của khách', async () => {
    const { cam, log, emit } = setup()
    const a: Buffer[] = []
    const b: Buffer[] = []
    await cam.startLiveView((x) => a.push(x))
    await cam.watch((x) => b.push(x))
    emit(jpeg(1))
    expect([a.length, b.length]).toEqual([1, 1])
    await cam.unwatch()
    emit(jpeg(2))
    expect([a.length, b.length]).toEqual([2, 1])
    expect(log).toEqual(['start'])
    await cam.stopLiveView()
    expect(log).toEqual(['start', 'stop'])
  })

  it('khách rời màn chụp thì người xem vẫn có hình, không ai xem nữa mới tắt', async () => {
    const { cam, log, emit } = setup()
    const b: Buffer[] = []
    await cam.watch((x) => b.push(x))
    await cam.startLiveView(() => {})
    await cam.stopLiveView()
    emit(jpeg(1))
    expect(b).toHaveLength(1)
    await cam.unwatch()
    expect(log).toEqual(['start', 'start', 'stop'])
  })
})
