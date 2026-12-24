import { describe, expect, it, vi } from 'vitest'
import { MjpegSplitter, friendlyError, liveViewArgs, parseAutoDetect } from '../src/main/camera/gphoto'

const jpg = (n: number): Buffer => Buffer.from([0xff, 0xd8, n, n, n, 0xff, 0xd9])

describe('MjpegSplitter', () => {
  it('tách ảnh khi dữ liệu đến từng mảnh và có rác ở giữa', () => {
    const frames: Buffer[] = []
    const s = new MjpegSplitter((f) => frames.push(f))
    const stream = Buffer.concat([Buffer.from('rac'), jpg(1), jpg(2), Buffer.from([0x00]), jpg(3)])
    for (let i = 0; i < stream.length; i += 3) s.push(stream.subarray(i, i + 3))
    expect(frames.map((f) => f[2])).toEqual([1, 2, 3])
    expect(frames[0]).toEqual(jpg(1))
  })

  it('không giữ bộ đệm vô hạn khi không có điểm kết thúc', () => {
    const frames: Buffer[] = []
    const s = new MjpegSplitter((f) => frames.push(f), 10)
    s.push(Buffer.concat([Buffer.from([0xff, 0xd8]), Buffer.alloc(20)]))
    s.push(jpg(9))
    expect(frames.map((f) => f[2])).toEqual([9])
  })
})

describe('gphoto2', () => {
  it('máy Canon xem trước khung lớn, máy khác giữ nguyên', () => {
    expect(liveViewArgs('Canon EOS M50')).toEqual(['--set-config', 'liveviewsize=0', '--capture-movie', '--stdout'])
    expect(liveViewArgs('Panasonic DC-S1M2')).toEqual(['--capture-movie', '--stdout'])
    expect(liveViewArgs(undefined)).toEqual(['--capture-movie', '--stdout'])
  })

  it('đọc kết quả --auto-detect', () => {
    const out = 'Model                          Port\n----------------------------------------------------------\nPanasonic DC-S1M2              usb:020,005\n'
    expect(parseAutoDetect(out)).toEqual([{ model: 'Panasonic DC-S1M2', port: 'usb:020,005' }])
    expect(parseAutoDetect('Model  Port\n------\n')).toEqual([])
  })

  it('đổi lỗi USB sang lời dễ hiểu', () => {
    expect(friendlyError('*** Error: Could not claim the USB device ***')).toMatch(/phần mềm khác giữ/)
  })
})

describe('GPhotoDriver với gphoto2 giả lập', async () => {
  const path = await import('node:path')
  const { GPhotoDriver } = await import('../src/main/camera/gphoto')
  const fake = path.join(__dirname, 'fake-gphoto2.mjs')

  it('kết nối, live view, chụp rồi tự bật lại live view', async () => {
    const d = new GPhotoDriver(process.execPath, 30, 'linux', 10, [fake])
    expect(await d.connect()).toMatchObject({ connected: true, model: 'Panasonic DC-S1M2' })
    const frames: Buffer[] = []
    await d.startLiveView((f) => frames.push(f))
    await vi.waitFor(() => expect(frames.length).toBeGreaterThan(2), 4000)
    const img = await d.capture()
    expect(img[2]).toBe(0x42)
    const before = frames.length
    await vi.waitFor(() => expect(frames.length).toBeGreaterThan(before), 4000) // live view chạy lại sau khi chụp
    await d.disconnect()
  })

  it('thử chụp lại khi lần đầu lỗi', async () => {
    const fs = await import('node:fs')
    const os = await import('node:os')
    const flag = path.join(os.tmpdir(), `rb-fail-once-${Date.now()}`)
    fs.writeFileSync(flag, '1')
    process.env.FAKE_GPHOTO_FAIL_ONCE = flag
    try {
      const d = new GPhotoDriver(process.execPath, 30, 'linux', 10, [fake])
      const img = await d.capture()
      expect(img[2]).toBe(0x42)
      expect(fs.existsSync(flag)).toBe(false)
    } finally {
      delete process.env.FAKE_GPHOTO_FAIL_ONCE
    }
  })

  it('nhận ảnh dù gphoto2 báo lỗi xoá ảnh trên thẻ', async () => {
    process.env.FAKE_GPHOTO_DELETE_FAILS = '1'
    try {
      const d = new GPhotoDriver(process.execPath, 30, 'linux', 10, [fake])
      expect((await d.capture())[2]).toBe(0x42)
    } finally {
      delete process.env.FAKE_GPHOTO_DELETE_FAILS
    }
  })

  it('báo cần cài gphoto2 khi không có', async () => {
    const d = new GPhotoDriver('/khong/co/gphoto2', 15, 'linux')
    const st = await d.connect()
    expect(st.connected).toBe(false)
    expect(st.message).toMatch(/brew install gphoto2/)
  })
})
