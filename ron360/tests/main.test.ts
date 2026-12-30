import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import ffmpeg from 'ffmpeg-static'
import { afterAll, beforeAll, expect, test } from 'vitest'
import { Ffmpeg } from '../src/main/ffmpeg'
import { GoPro, goproAddresses } from '../src/main/gopro'
import { PhoneCamera } from '../src/main/phone'
import { LanServer, lanIps } from '../src/main/server'
import { safeName, Store } from '../src/main/store'
import { fakeGopro } from './fake-gopro'

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ron360-test-'))
const bin = ffmpeg as unknown as string
const ff = new Ffmpeg(bin)
const make = (name: string, ...args: string[]): string => {
  const f = path.join(dir, name)
  execFileSync(bin, ['-v', 'error', '-y', ...args, f])
  return f
}
let clip = ''
beforeAll(() => {
  clip = make('ngang.mp4', '-f', 'lavfi', '-i', 'testsrc=s=640x360:r=60:d=2', '-pix_fmt', 'yuv420p')
})
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }))

test('đọc thông tin video, kể cả video quay dọc có cờ xoay', async () => {
  expect(await ff.probe(clip)).toEqual({ duration: 2, fps: 60, width: 640, height: 360, hdr: false })
  const turned = path.join(dir, 'doc.mp4')
  execFileSync(bin, ['-v', 'error', '-display_rotation', '90', '-i', clip, '-c', 'copy', turned])
  expect(await ff.probe(turned)).toMatchObject({ width: 360, height: 640 })
  const text = path.join(dir, 'x.mp4')
  fs.writeFileSync(text, 'không phải video')
  await expect(ff.probe(text)).rejects.toThrow('không phải video')
})

test('tách clip HDR như iPhone quay, ra ảnh đứng đúng cỡ', async () => {
  const hdr = make('hdr.mov', '-f', 'lavfi', '-i', 'testsrc2=s=640x360:r=30:d=1', '-pix_fmt', 'yuv420p10le', '-c:v', 'libx265', '-x265-params',
    'log-level=error:colorprim=bt2020:transfer=arib-std-b67:colormatrix=bt2020nc', '-color_primaries', 'bt2020', '-color_trc', 'arib-std-b67', '-colorspace', 'bt2020nc')
  const info = await ff.probe(hdr)
  expect(info.hdr).toBe(true)
  const out = path.join(dir, 'hdr')
  expect(await ff.extract(hdr, out, info, { width: 270, height: 480, fps: 30, maxSec: 5, rotate: 90 }, () => undefined)).toBe(30)
  expect(await ff.probe(path.join(out, '000001.jpg'))).toMatchObject({ width: 270, height: 480 })
})

test('GoPro: đặt chế độ, quay, lấy đúng file mới, vẫn dừng được khi lệnh dừng bị rớt', async () => {
  const cam = await fakeGopro(clip, { dropStop: 2 })
  const g = new GoPro(cam.address)
  await g.prepare()
  expect(cam.calls).toContain('/gopro/camera/setting?setting=2&option=9')
  expect(cam.calls).toContain('/gopro/camera/setting?setting=3&option=2')
  const f = await g.record(0.2, () => undefined)
  expect(f.key).toBe('100GOPRO/GX010002.MP4')
  const dest = path.join(dir, 'tai.mp4')
  await g.download(f, dest, () => undefined)
  expect(fs.readFileSync(dest).equals(fs.readFileSync(clip))).toBe(true)
  cam.close()
})

test('GoPro: tải đứt giữa chừng thì báo lỗi, không để lại file hỏng', async () => {
  const cam = await fakeGopro(clip, { cut: true })
  const dest = path.join(dir, 'dut.mp4')
  await expect(new GoPro(cam.address).download({ key: '100GOPRO/GX010001.MP4', size: 1 }, dest, () => undefined)).rejects.toThrow()
  expect(fs.existsSync(dest) || fs.existsSync(`${dest}.tai`)).toBe(false)
  cam.close()
})

test('nhận ra GoPro qua Wi-Fi hoặc cáp USB, và không đưa mạng đó vào mã QR', () => {
  const net = (address: string) => [{ address, family: 'IPv4', internal: false } as os.NetworkInterfaceInfo]
  const all = { a: net('10.5.5.100'), b: net('172.24.131.55'), c: net('192.168.1.20') }
  expect(goproAddresses(all)).toEqual(['172.24.131.51:8080', '10.5.5.9:8080'])
  expect(lanIps(all)).toEqual(['192.168.1.20'])
})

test('trang tải video: phát từng đoạn cho Safari, nhận clip từ điện thoại, chặn mã sai', async () => {
  const got: string[] = []
  const srv = new LanServer({ uploadDir: path.join(dir, 'up'), phone: new PhoneCamera(() => undefined), onPreview: () => undefined, onLateClip: () => undefined, onClip: (f) => got.push(f), find: (id) => (id === 'clip12345' ? { file: clip, title: '<b>Tiệc</b>' } : null) }, 'ma-bi-mat')
  await srv.start(38600)
  const base = `http://127.0.0.1:${srv.port}`
  const size = fs.statSync(clip).size
  const r = await fetch(`${base}/v/clip12345.mp4`, { headers: { Range: 'bytes=0-1' } })
  expect([r.status, r.headers.get('content-range'), (await r.arrayBuffer()).byteLength]).toEqual([206, `bytes 0-1/${size}`, 2])
  expect((await fetch(`${base}/v/clip12345.mp4`, { headers: { Range: `bytes=${size}-` } })).status).toBe(416)
  expect(await (await fetch(`${base}/v/clip12345`)).text()).not.toContain('<b>Tiệc')
  expect((await fetch(`${base}/v/..%2f..%2fetc`)).status).toBe(404)
  const send = (code: string) => fetch(`${base}/gui/${code}`, { method: 'POST', body: fs.readFileSync(clip), headers: { 'X-Name': 'IMG_1.MOV' } })
  expect((await send('sai')).status).toBe(405)
  expect((await send('ma-bi-mat')).status).toBe(200)
  expect(got).toHaveLength(1)
  expect(fs.statSync(got[0]).size).toBe(size)
  srv.stop()
})

test('tên thư mục an toàn trên Windows, file cài đặt hỏng không làm mất dữ liệu', () => {
  expect(safeName('Tiệc: A/B?')).toBe('Tiệc A B')
  expect(safeName('CON')).toBe('Su kien CON')
  const d = path.join(dir, 'st')
  const s = new Store(d, dir)
  s.data.events[0].title = 'Gala'
  s.save()
  expect(new Store(d, dir).event.title).toBe('Gala')
  fs.writeFileSync(path.join(d, 'ron360.json'), '{hỏng')
  new Store(d, dir)
  expect(fs.readdirSync(d).some((f) => f.includes('.hong-'))).toBe(true)
})

test('iPhone: nhận lệnh quay, clip tự sang, gửi trùng không tạo thêm clip, clip muộn vẫn được nhận', async () => {
  const cam = new PhoneCamera(() => undefined, { poll: 300, lost: 200, start: 500, stall: 400 })
  const late: string[] = []
  const previews: Buffer[] = []
  const srv = new LanServer({ uploadDir: path.join(dir, 'ip'), phone: cam, onPreview: (b) => previews.push(b), onLateClip: (id) => late.push(id), onClip: () => undefined, find: () => null }, 'ma-bi-mat')
  await srv.start(38700)
  const base = `http://127.0.0.1:${srv.port}/may/ma-bi-mat`
  const poll = async () => (await (await fetch(`${base}/cho?ten=iPhone&san=1&fps=120&pin=80`)).json()) as { cmd: string; id: string; giay: number }
  const post = (p: string, body?: BodyInit) => fetch(`${base}/${p}`, { method: 'POST', body })
  const bytes = fs.readFileSync(clip)

  expect((await fetch(`http://127.0.0.1:${srv.port}/may/sai/cho`)).status).toBe(404)
  await expect(cam.record(1, 'chua-noi-1', () => undefined, () => undefined)).rejects.toThrow('chưa sẵn sàng')
  expect((await poll()).cmd).toBe('nghi')

  let started = 0
  const wait = poll()
  await expect.poll(() => cam.connected).toBe(true)
  const file = cam.record(0.1, 'lan-quay-1', () => started++, () => undefined)
  expect(await wait).toEqual({ cmd: 'quay', id: 'lan-quay-1', giay: 0.1 })
  await post('bat-dau?id=lan-quay-1')
  await post('hinh', new Uint8Array([0xff, 0xd8, 1]))
  expect((await post('clip?id=lan-quay-1', bytes)).status).toBe(200)
  expect(fs.readFileSync(await file).equals(bytes)).toBe(true)
  expect((await post('clip?id=lan-quay-1', bytes)).status).toBe(200)
  expect([started, previews.length, late.length, fs.readdirSync(path.join(dir, 'ip')).length]).toEqual([1, 1, 0, 1])

  const mute = cam.record(0.1, 'lan-quay-2', () => undefined, () => undefined)
  await expect(mute).rejects.toThrow('không trả lời')
  expect((await poll()).cmd).toBe('nghi')

  const w3 = poll()
  await expect.poll(() => cam.connected).toBe(true)
  const slow = cam.record(0.1, 'lan-quay-3', () => undefined, () => undefined)
  const failed = expect(slow).rejects.toThrow('tự gửi lại')
  await w3
  await post('bat-dau?id=lan-quay-3')
  await failed
  await post('clip?id=lan-quay-3', bytes)
  expect(late).toEqual(['lan-quay-3'])
  await expect.poll(() => cam.connected, { timeout: 2000 }).toBe(false)
  srv.stop()
})
