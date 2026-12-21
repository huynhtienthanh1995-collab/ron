import { describe, expect, it } from 'vitest'
import { parseIoreg, pickDriver } from '../src/main/camera/detect'

const out = `+-o Root  <class IORegistryEntry>
  +-o USB2.1 Hub@05400000  <class IOUSBHostDevice>
  |   "idVendor" = 3034
  |   "USB Product Name" = "USB2.1 Hub"
  | +-o Canon Digital Camera@05410000  <class IOUSBHostDevice>
  |   "idVendor" = 1193
  |   "USB Product Name" = "Canon Digital Camera"
  +-o SELPHY CP1500@01100000  <class IOUSBHostDevice>
      "idVendor" = 1193
      "USB Product Name" = "SELPHY CP1500"
  +-o ILCE-7M4@01200000  <class IOUSBHostDevice>
      "idVendor" = 1356
      "USB Product Name" = "ILCE-7M4"`

describe('tự dò máy ảnh', () => {
  it('nhận máy ảnh, bỏ máy in và hub', () => {
    const cams = parseIoreg(out)
    expect(cams.map((c) => `${c.brand}:${c.name}`)).toEqual(['canon:Canon Digital Camera', 'sony:ILCE-7M4'])
  })
  it('chọn driver theo hãng', () => {
    const [canon, sony] = parseIoreg(out)
    expect(pickDriver(canon, { canon: true, sony: true })).toBe('canon')
    expect(pickDriver(canon, { canon: false, sony: true })).toBe('gphoto2')
    expect(pickDriver(sony, { canon: true, sony: true })).toBe('sony')
  })
})
