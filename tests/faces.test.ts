import crypto from 'node:crypto'
import fs from 'node:fs'
import type { AddressInfo } from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
// @ts-expect-error file .mjs không có kiểu
import { createApp, listen } from '../server/app.mjs'
// @ts-expect-error file .mjs không có kiểu
import { createRunner } from '../server/faces.mjs'

const DAY = 86400000
const { privateKey } = crypto.generateKeyPairSync('ed25519')
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(996)])
type Job = { op: string; files?: string[]; shots?: [string, string, string][] }

let t = 0
let dir = ''
let base = ''
let app: any
let srv: any
/** Bộ nhận mặt giả: mỗi lượt quét ra một mặt, tìm thì trả về điểm định sẵn. */
let scanned: string[] = []
let during: () => unknown = () => {}
let scores: Record<string, number> = {}
let problem = ''
let heat: number | null = null
const faceRunner = {
  async run(job: Job) {
    await during()
    if (job.op === 'scan') {
      scanned.push(...job.files!.map((f) => path.basename(f)))
      return Buffer.alloc(512)
    }
    if (problem) return { problem }
    return { hits: job.shots!.filter(([id, d, f]) => scores[id] && fs.existsSync(path.join(d, f))).map(([id]) => [id, scores[id]]) }
  }
}
const call = async (p: string, body?: unknown, token = ''): Promise<{ status: number; j: any }> => {
  const raw = Buffer.isBuffer(body)
  const r = await fetch(base + p, { method: body ? 'POST' : 'GET', headers: token ? { authorization: `Photos ${token}` } : {}, body: raw ? new Uint8Array(body) : body ? JSON.stringify(body) : undefined })
  const text = await r.text()
  try {
    return { status: r.status, j: JSON.parse(text) }
  } catch {
    return { status: r.status, j: text }
  }
}
let owner = ''
let event = ''
let shots: string[] = []
const api = (name: string, body?: object, token = owner) => call(`/api/photos/${name}`, body, token)
const selfie = (id = event, ok = '?dong-y=1') => call(`/e/${id}/faces${ok}`, JPEG)
const upload = async (name: string): Promise<string> => {
  const s = (await api('upload-start', { event, name, size: JPEG.length, modified: 1, at: ++t })).j
  for (const f of ['xem.jpg', 'thumb.jpg', s.file]) expect((await call(`/api/photos/upload?event=${event}&id=${s.id}&file=${f}&at=0`, JPEG, owner)).status).toBe(200)
  return s.id
}
const stored = (): string[] => shots.filter((id) => fs.existsSync(path.join(dir, 'albums', id, 'faces.bin')))
const settle = async (): Promise<void> => {
  app.faces()
  for (let i = 0; i < 20; i++) await new Promise((r) => setTimeout(r, 2))
}
const turn = (on: boolean, agreed = true) => api('faces', { event, on, agreed })

beforeEach(async () => {
  t = Date.parse('2026-12-25T03:00:00Z')
  heat = null
  ;[scanned, scores, problem, during] = [[], {}, '', () => {}]
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ron-mat-'))
  app = createApp({ dataDir: dir, privateKeyPem: privateKey.export({ type: 'pkcs8', format: 'pem' }), adminPassword: 'admin12345', now: () => t, freeBytes: () => 1e12, guestHosts: ['san.ron.vn'], sendMail: async () => {}, cpuTemp: () => heat, faceRunner })
  srv = await listen(app, 0)
  base = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`
  owner = (await api('login', { name: 'admin', password: 'admin12345' })).j.token
  event = (await api('event', { action: 'create', title: 'Cưới' })).j.id
  shots = [await upload('a.jpg'), await upload('b.jpg'), await upload('c.jpg')]
})
afterEach(() => {
  srv.close()
  srv.closeAllConnections()
  fs.rmSync(dir, { recursive: true, force: true })
})

describe('tìm ảnh theo khuôn mặt', () => {
  it('mặc định tắt: không quét, không hiện nút, không nhận selfie', async () => {
    await settle()
    expect(scanned).toEqual([])
    expect((await call(`/e/${event}`)).j).not.toContain('Tìm ảnh có mặt bạn')
    expect((await selfie()).status).toBe(404)
  })

  it('NAS đang nóng thì chưa quét, khách vẫn tìm được', async () => {
    heat = 85
    await turn(true)
    await settle()
    expect(scanned).toEqual([])
    expect((await api('events')).j.calm).toMatchObject({ hot: true, temp: 85 })
    expect((await selfie()).status).toBe(200)
  })

  it('chỉ tài khoản chính bật được, phải xác nhận khách đồng ý', async () => {
    await api('accounts', { action: 'create', name: 'nhanvien', password: 'matkhau88', staff: true })
    await api('accounts', { action: 'create', name: 'khach', password: 'matkhau88', events: [event] })
    for (const name of ['nhanvien', 'khach']) {
      const token = (await api('login', { name, password: 'matkhau88' })).j.token
      expect((await api('faces', { event, on: true, agreed: true }, token)).status).toBe(403)
    }
    expect((await turn(true, false)).status).toBe(400)
    expect(stored()).toEqual([])
    expect((await turn(true)).status).toBe(200)
    await settle()
    expect(stored()).toEqual(shots)
    expect(scanned).toEqual(['xem.jpg', 'xem.jpg', 'xem.jpg'])
    expect((await api('shots', { event })).j.faces).toMatchObject({ on: true, total: 3, done: 3 })
  })

  it('khách phải đồng ý mới tìm được; trả về ảnh chắc chắn trước, selfie không nằm lại trên ổ đĩa', async () => {
    await turn(true)
    await settle()
    scores = { [shots[0]]: 0.42, [shots[2]]: 0.7 }
    expect((await call(`/e/${event}`)).j).toContain('dữ liệu cá nhân nhạy cảm')
    expect((await selfie(event, '')).status).toBe(400)
    const files = (): number => fs.readdirSync(dir, { recursive: true }).length
    const before = files()
    const { status, j } = await selfie()
    expect(status).toBe(200)
    expect(j.items.map((x: any) => [x.id, x.sure])).toEqual([[shots[2], true], [shots[0], false]])
    expect(j.items[0].files).toEqual([{ name: 'goc.jpg', size: JPEG.length }])
    expect(files()).toBe(before)
    problem = 'many'
    expect((await selfie()).status).toBe(422)
    expect((await call(`/a/${shots[0]}/faces.bin`)).status).toBe(404)
  })

  it('xoá ảnh là xoá dữ liệu khuôn mặt, lấy lại ảnh thì quét lại', async () => {
    await turn(true)
    await settle()
    await api('trash', { event, ids: [shots[1]] })
    expect(stored()).toEqual([shots[0], shots[2]])
    await api('restore', { ids: [shots[1]] })
    await settle()
    expect(stored()).toEqual(shots)
  })

  it('tắt là xoá hết; tắt hoặc xoá ảnh đúng lúc đang quét cũng không để sót', async () => {
    await turn(true)
    await settle()
    await turn(false)
    expect(stored()).toEqual([])
    expect((await selfie()).status).toBe(404)
    let n = 0
    during = async () => {
      if (++n === 2) await turn(false)
    }
    await turn(true)
    await new Promise((r) => setTimeout(r, 200))
    expect(n).toBe(2)
    expect(stored()).toEqual([])
    during = async () => {
      during = () => {}
      await api('trash', { event, ids: [shots[0]] })
    }
    await turn(true)
    await new Promise((r) => setTimeout(r, 200))
    expect(stored()).toEqual([shots[1], shots[2]])
  })

  it('tự tắt và xoá dữ liệu sau 30 ngày', async () => {
    await turn(true)
    await settle()
    t += 30 * DAY
    expect((await selfie()).status).toBe(404)
    await settle()
    expect(stored()).toEqual([])
  })

  it('tiến trình phụ hỏng thì chỉ báo lỗi, máy chủ vẫn chạy', async () => {
    const file = path.join(dir, 'hong.mjs')
    fs.writeFileSync(file, 'process.exit(3)')
    const runner = createRunner(file)
    await expect(runner.run({ op: 'scan', files: [] })).rejects.toMatchObject({ broken: true })
    fs.writeFileSync(file, "process.on('message', (m) => process.send({ out: m.n * 2 })); process.send({ ready: true })")
    expect(await Promise.all([runner.run({ n: 1 }), runner.run({ n: 2 })])).toEqual([2, 4])
    runner.stop()
  })

  it('link chung của khách hàng: thấy mọi sự kiện của họ, selfie một lần chỉ tìm trong các sự kiện đang bật', async () => {
    await api('event', { action: 'rename', event, title: 'Cưới', customer: 'Công ty ABC' })
    const first = event
    const second = (await api('event', { action: 'create', title: 'Tiệc', customer: 'công ty abc' })).j.id
    const other = (await api('event', { action: 'create', title: 'Người khác', customer: 'XYZ' })).j.id
    event = second
    const b = await upload('d.jpg')
    event = other
    const c = await upload('e.jpg')
    event = first
    scores = { [shots[0]]: 0.9, [b]: 0.8, [c]: 0.9 }
    const list = (await api('events')).j.events
    const link = list.find((e: any) => e.id === first).customer
    expect(list.find((e: any) => e.id === second).customer).toEqual(link)
    expect(link.name).toBe('Công ty ABC')
    const page = await call(`/k/${link.id}`)
    expect(page.status).toBe(200)
    for (const id of [first, second]) expect(page.j).toContain(`/e/${id}`)
    expect(page.j).not.toContain(other)
    expect(page.j).not.toContain('id="fask"')
    const search = (ok = '?dong-y=1') => call(`/k/${link.id}/faces${ok}`, JPEG)
    expect((await search()).status).toBe(404)
    await turn(true)
    await settle()
    expect((await search('')).status).toBe(400)
    expect((await search()).j.items.map((x: any) => x.id)).toEqual([shots[0]])
    expect((await call(`/k/${link.id}`)).j).toContain('1 trong 2 sự kiện')
    await api('faces', { event: second, on: true, agreed: true })
    await api('faces', { event: other, on: true, agreed: true })
    await settle()
    expect((await search()).j.items.map((x: any) => [x.id, x.event])).toEqual(expect.arrayContaining([[shots[0], 'Cưới'], [b, 'Tiệc']]))
    expect((await search()).j.items).toHaveLength(2)
    expect((await call('/k/AAAAAAAAAAAAAAAAAAAAAA')).status).toBe(404)
    // Đổi tên thì link giữ nguyên; bỏ khỏi nhóm thì không còn trong link chung.
    expect((await api('customer', { id: link.id, name: 'XYZ' })).status).toBe(409)
    expect((await api('customer', { id: link.id, name: 'ABC mới' })).status).toBe(200)
    await api('event', { action: 'rename', event: second, title: 'Tiệc', customer: '' })
    const after = await call(`/k/${link.id}`)
    expect(after.j).toContain('ABC mới')
    expect(after.j).not.toContain(second)
  })

  it('freelancer và khách có tài khoản không thấy link chung', async () => {
    await api('event', { action: 'rename', event, title: 'Cưới', customer: 'ABC' })
    await api('accounts', { action: 'create', name: 'tudo', password: 'matkhau123', staff: true, limited: true, events: [event] })
    await api('accounts', { action: 'create', name: 'khach1', password: 'matkhau123', events: [event] })
    for (const name of ['tudo', 'khach1']) {
      const token = (await api('login', { name, password: 'matkhau123' }, '')).j.token
      const { events } = (await api('events', undefined, token)).j
      expect(events).toHaveLength(1)
      expect(events[0].customer).toBeUndefined()
    }
  })
})
