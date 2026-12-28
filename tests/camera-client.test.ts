import { afterEach, describe, expect, it } from 'vitest'
// @ts-expect-error file .mjs không có kiểu
import { cameraKit } from '../server/camera-client.mjs'
// @ts-expect-error file .mjs không có kiểu
import { fakeCamera } from './fake-camera.mjs'

const JPEG = 0x3801
const RAW = 0xb101
const photo = (name: string, size: number, format = JPEG): { name: string; format: number; data: Uint8Array } => {
  const data = new Uint8Array(size).map((_, i) => (i * 7 + size) & 255)
  data.set([0xff, 0xd8, 0xff])
  return { name, format, data }
}
const until = async (ok: () => boolean, ms = 4000): Promise<void> => {
  const end = Date.now() + ms
  while (!ok()) {
    if (Date.now() > end) throw new Error('chờ quá lâu')
    await new Promise((r) => setTimeout(r, 2))
  }
}
let kit: any
function start(cam: any, onPhoto?: (f: File) => Promise<void>): { files: File[]; skipped: string[]; states: string[]; last(): any[] } {
  const files: File[] = []
  const skipped: string[] = []
  const states: any[][] = []
  kit = cameraKit({
    usb: cam.usb, wait: (ms: number) => new Promise((r) => setTimeout(r, ms / 50)),
    onState: (...s: any[]) => states.push(s), onSkip: (n: string) => skipped.push(n),
    onPhoto: onPhoto ?? (async (f: File) => void files.push(f))
  })
  return { files, skipped, get states() { return states.map((s) => s[0]) }, last: () => states.at(-1) ?? [] }
}
const same = async (f: File, p: { data: Uint8Array }): Promise<boolean> => Buffer.from(await f.arrayBuffer()).equals(Buffer.from(p.data))
afterEach(() => kit?.stop())

describe('đọc ảnh từ máy ảnh qua WebUSB', () => {
  it('Sony: nối đúng thứ tự, chuyển sang lưu cả thẻ và điện thoại, lấy từng tấm nguyên vẹn', async () => {
    const cam = fakeCamera('sony')
    const s = start(cam)
    await kit.choose()
    await until(() => s.last()[0] === 'ready')
    expect(s.last()).toEqual(['ready', 'Sony ILCE-7M4', ''])
    expect(cam.target).toBe(17)
    // Cỡ tròn gói USB (12 byte đầu + dữ liệu chia hết cho 512) là chỗ hay kẹt.
    const shots = [photo('DSC00001.JPG', 3_000_000), photo('DSC00002.JPG', 512 * 1024 - 12), photo('DSC00003.JPG', 1024 * 1024 * 2 - 12), photo('DSC00004.JPG', 500)]
    for (const p of shots) cam.shoot([p])
    await until(() => s.files.length === 4)
    expect(s.files.map((f) => f.name)).toEqual(shots.map((p) => p.name))
    for (const [i, p] of shots.entries()) expect(await same(s.files[i], p)).toBe(true)
    expect(cam.errors).toEqual([])
  })

  it('RAW+JPEG: bỏ RAW, vẫn lấy được JPEG đứng sau', async () => {
    for (const kind of ['sony', 'lumix']) {
      const cam = fakeCamera(kind)
      const s = start(cam)
      await kit.choose()
      await until(() => s.last()[0] === 'ready')
      cam.shoot([photo('A.ARW', 1_500_000, RAW), photo('A.JPG', 40_000)])
      await until(() => s.files.length === 1)
      expect([s.skipped, s.files[0].name, cam.errors]).toEqual([['A.ARW'], 'A.JPG', []])
      await kit.stop()
    }
  })

  it('Sony: bảng thông số có kiểu lạ thì ảnh vẫn về', async () => {
    const cam = fakeCamera('sony', { odd: true, target: 17 })
    const s = start(cam)
    await kit.choose()
    await until(() => s.last()[0] === 'ready')
    cam.shoot([photo('B.JPG', 1000)])
    await until(() => s.files.length === 1)
    expect(cam.errors).toEqual([])
  })

  it('chờ cất xong ảnh trước rồi mới lấy ảnh sau', async () => {
    const cam = fakeCamera('sony', { target: 17 })
    let go = (): void => {}
    let n = 0
    const s = start(cam, () => new Promise((r) => { n++; go = r }))
    await kit.choose()
    await until(() => s.last()[0] === 'ready')
    cam.shoot([photo('1.JPG', 100), photo('2.JPG', 200)])
    await until(() => n === 1)
    await new Promise((r) => setTimeout(r, 30))
    expect([n, cam.queue.length]).toEqual([1, 1])
    go()
    await until(() => n === 2)
    go()
  })

  it('Lumix: lưu cả thẻ và điện thoại, trả lại cài đặt cũ khi dừng', async () => {
    const cam = fakeCamera('lumix')
    const s = start(cam)
    await kit.choose()
    await until(() => s.last()[0] === 'ready')
    expect([cam.target, s.last()[2]]).toEqual([2, ''])
    cam.shoot([photo('P1000001.JPG', 70_000)])
    await until(() => s.files.length === 1)
    await kit.stop()
    expect([cam.target, cam.errors]).toEqual([0, []])

    const bare = fakeCamera('lumix', { hasCard: false })
    const t = start(bare)
    await kit.choose()
    await until(() => t.last()[0] === 'ready')
    expect(bare.target).toBe(2)
    expect(t.last()[2]).toContain('đã lắp thẻ')
  })

  it('Lumix báo sai là không có thẻ: vẫn lưu cả vào thẻ, không để máy ở mức chỉ gửi ra ngoài', async () => {
    const cam = fakeCamera('lumix', { blind: true, target: 1 })
    cam.shoot([photo('CU.JPG', 900)])
    const s = start(cam)
    await kit.choose()
    await until(() => s.last()[0] === 'ready')
    expect([cam.target, s.last()[2]]).toEqual([2, ''])
    await kit.stop()
    expect(cam.target).toBe(2)
  })

  it('Lumix: hàng đợi không có ảnh thì lấy ảnh mới trên thẻ, không lấy ảnh cũ', async () => {
    const cam = fakeCamera('lumix')
    cam.noQueue = true
    cam.shoot([photo('CU.JPG', 900)])
    const s = start(cam)
    await kit.choose()
    await until(() => s.last()[0] === 'ready')
    cam.shoot([photo('MOI.JPG', 1200)])
    await until(() => s.files.length === 1, 9000)
    expect(s.files[0].name).toBe('MOI.JPG')
  }, 12000)

  it('rút cáp rồi cắm lại thì tự nối tiếp', async () => {
    const cam = fakeCamera('sony', { target: 17 })
    const s = start(cam)
    await kit.choose()
    await until(() => s.last()[0] === 'ready')
    cam.unplug()
    await until(() => s.last()[0] === 'lost')
    await new Promise((r) => setTimeout(r, 20))
    cam.plug()
    await until(() => s.last()[0] === 'ready')
    cam.shoot([photo('SAU.JPG', 3000)])
    await until(() => s.files.length === 1)
    expect(cam.errors).toEqual([])
  })

  it('trang vừa tải lại: tự nối máy đã cho phép, bỏ gói cũ còn kẹt', async () => {
    const cam = fakeCamera('sony', { known: true, target: 17 })
    cam.stale()
    const s = start(cam)
    expect(await kit.resume()).toBe(true)
    await until(() => s.last()[0] === 'ready')
    cam.shoot([photo('C.JPG', 3000)])
    await until(() => s.files.length === 1)
  })

  it('sai chế độ USB hoặc app khác giữ máy: nói rõ phải làm gì, không thử mãi', async () => {
    for (const [kind, opts, words] of [['sony', { mode: false }, 'Remote Shooting'], ['sony', { storage: true }, 'Remote Shooting'], ['lumix', { mode: false }, 'PC(Tether)'], ['lumix', { held: true }, 'Đóng app Files']] as const) {
      const cam = fakeCamera(kind, opts)
      const s = start(cam)
      await kit.choose()
      await until(() => s.last()[0] === 'error')
      expect(s.last()[1]).toContain(words)
      expect(s.states.filter((x) => x === 'connecting')).toHaveLength(1)
      await kit.stop()
    }
  })
})
