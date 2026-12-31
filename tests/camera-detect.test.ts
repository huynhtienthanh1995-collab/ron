import { describe, expect, it } from 'vitest'
import { parseIoreg, parsePnputil, pickDriver } from '../src/main/camera/detect'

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
    expect(pickDriver(canon, { canon: true, sony: true, lumix: true })).toBe('canon')
    expect(pickDriver(canon, { canon: false, sony: true, lumix: true }, 'darwin')).toBe('gphoto2')
    expect(pickDriver(canon, { canon: false, sony: true, lumix: true }, 'win32')).toBeNull()
    expect(pickDriver(sony, { canon: true, sony: true, lumix: true })).toBe('sony')
  })
})

const pnputil = [
  'Microsoft PnP Utility',
  '',
  'Instance ID:                USB\\VID_04A9&PID_32D2\\5&1A2B3C&0&4',
  'Device Description:         Canon EOS M50',
  'Class Name:                 WPD',
  'Class GUID:                 {eec5ad98-8080-425f-922a-dabf3de3f69a}',
  'Status:                     Started',
  '',
  'Instance ID:                USB\\VID_04A9&PID_3302\\6&99',
  'Device Description:         USB Printing Support',
  'Class Name:                 USB',
  'Class GUID:                 {36fc9e60-c465-11cf-8056-444553540000}',
  '',
  // Windows tiếng Việt: nhãn khác, thứ tự dòng giữ nguyên
  'ID Phiên bản:               USB\\VID_054C&PID_0D9F\\D1234',
  'Mô tả Thiết bị:             ILCE-7M4',
  'Tên Lớp:                    libusbK',
  'GUID Lớp:                   {ecfb0cfd-74c4-4f52-bbf7-343461cd72ac}'
].join('\r\n')

describe('tự dò máy ảnh trên Windows', () => {
  it('Lumix ở PC(Tether): Windows dùng chương trình Lumix, Mac dùng gphoto2', () => {
    const [cam] = parsePnputil(
      [
        'Instance ID:                USB\\VID_04DA&PID_2382\\0000',
        'Device Description:         DC-S5M2X',
        'Class Name:                 WPD',
        'Class GUID:                 {eec5ad98-8080-425f-922a-dabf3de3f69a}'
      ].join('\r\n')
    )
    expect(cam).toEqual({ brand: 'panasonic', name: 'DC-S5M2X', vendorId: 0x04da })
    const has = { canon: true, sony: true, lumix: true }
    expect(pickDriver(cam, has, 'win32')).toBe('lumix')
    expect(pickDriver(cam, { ...has, lumix: false }, 'win32')).toBeNull()
    expect(pickDriver(cam, has, 'darwin')).toBe('gphoto2')
  })
  it('nhận máy ảnh theo mã hãng và lớp thiết bị, bỏ máy in', () => {
    expect(parsePnputil(pnputil)).toEqual([
      { brand: 'canon', name: 'Canon EOS M50', vendorId: 0x04a9 },
      { brand: 'sony', name: 'ILCE-7M4', vendorId: 0x054c }
    ])
  })
})
