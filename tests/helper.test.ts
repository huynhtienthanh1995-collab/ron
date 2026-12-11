import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { HelperDriver } from '../src/main/camera/helper'

const fake = path.join(__dirname, 'fake-helper.mjs')

describe('HelperDriver', () => {
  it('kết nối, nhận live view và chụp qua giao thức JSON-lines', async () => {
    const d = new HelperDriver('sony', process.execPath, [fake], 50)
    const st = await d.connect()
    expect(st).toMatchObject({ connected: true, model: 'FAKE-CAM' })
    const frames: Buffer[] = []
    await d.startLiveView((b) => frames.push(b))
    await new Promise((r) => setTimeout(r, 200))
    await d.stopLiveView()
    expect(frames.length).toBeGreaterThan(0)
    const img = await d.capture()
    expect(img[0]).toBe(0xff)
    expect(img.length).toBe(4)
    await d.disconnect()
    expect(d.status().connected).toBe(false)
  })

  it('báo lỗi rõ khi thiếu chương trình helper', async () => {
    const d = new HelperDriver('sony', '/khong/ton/tai.exe')
    const st = await d.connect()
    expect(st.connected).toBe(false)
    expect(st.message).toMatch(/Không tìm thấy/)
  })
})
