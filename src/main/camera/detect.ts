import { execFile } from 'node:child_process'
import path from 'node:path'
import type { CameraDriverKind } from '@shared/types'

export interface UsbCamera {
  brand: 'canon' | 'sony' | 'nikon' | 'fujifilm' | 'panasonic' | 'olympus'
  name: string
  vendorId: number
}

const VENDORS: Record<number, UsbCamera['brand']> = {
  0x04a9: 'canon',
  0x054c: 'sony',
  0x04b0: 'nikon',
  0x04cb: 'fujifilm',
  0x04da: 'panasonic',
  0x07b4: 'olympus'
}

/** Thiết bị cùng hãng nhưng không phải máy ảnh (máy in SELPHY, đầu đọc thẻ, tay cầm PlayStation…). */
const NOT_CAMERA = /selphy|printer|pixma|scan|reader|storage|playstation|controller|dualsense|dualshock|headphone|audio|keyboard|mouse|walkman|xperia/i

/** Đọc danh sách máy ảnh từ kết quả `ioreg -p IOUSB -l -w0` (macOS). */
export function parseIoreg(out: string): UsbCamera[] {
  const cams: UsbCamera[] = []
  // Mỗi thiết bị là một khối bắt đầu bằng dòng "+-o Tên@..." trong cây IOUSB.
  for (const block of out.split(/\+-o /).slice(1)) {
    const vid = /"idVendor" = (\d+)/.exec(block)
    if (!vid) continue
    const brand = VENDORS[Number(vid[1])]
    if (!brand) continue
    const name = (/"USB Product Name" = "([^"]*)"/.exec(block)?.[1] ?? block.split('@')[0]).trim()
    if (NOT_CAMERA.test(name)) continue
    cams.push({ brand, name, vendorId: Number(vid[1]) })
  }
  return cams
}

/** Lớp thiết bị Windows dùng cho máy ảnh: WPD (MTP/PTP), Image (PTP đời cũ), libusbK (driver Sony Camera Remote SDK). */
const WIN_CAMERA_CLASSES = ['eec5ad98-8080-425f-922a-dabf3de3f69a', '6bdd1fc6-810f-11d0-bec7-08002be2092f', 'ecfb0cfd-74c4-4f52-bbf7-343461cd72ac']

/**
 * Đọc danh sách máy ảnh từ `pnputil /enum-devices /connected` (Windows 10 1903 trở lên).
 * Nhãn của từng dòng đổi theo ngôn ngữ Windows, nên chỉ dựa vào mã thiết bị, mã lớp và thứ tự dòng:
 * dòng đầu mỗi khối là mã thiết bị, dòng thứ hai là tên.
 */
export function parsePnputil(out: string): UsbCamera[] {
  const cams: UsbCamera[] = []
  for (const block of out.split(/(?:\r?\n){2,}/)) {
    const lines = block.split(/\r?\n/).filter((l) => l.trim())
    const i = lines.findIndex((l) => /USB\\VID_[0-9A-F]{4}/i.test(l))
    if (i < 0) continue
    const vendorId = parseInt(/USB\\VID_([0-9A-F]{4})/i.exec(lines[i])![1], 16)
    const brand = VENDORS[vendorId]
    if (!brand || !WIN_CAMERA_CLASSES.some((c) => block.toLowerCase().includes(c))) continue
    const name = (lines[i + 1] ?? '').replace(/^[^:]*:\s*/, '').trim() || brand
    if (NOT_CAMERA.test(name)) continue
    cams.push({ brand, name, vendorId })
  }
  return cams
}

/**
 * Driver nên dùng cho máy ảnh tìm thấy: Canon dùng EDSDK nếu app có kèm chương trình Canon,
 * Sony dùng Camera Remote SDK nếu có, Lumix trên Windows dùng chương trình Lumix, còn lại qua gphoto2 (không có trên Windows: trả về null).
 */
export function pickDriver(cam: UsbCamera, has: { canon: boolean; sony: boolean; lumix: boolean }, platform: NodeJS.Platform = process.platform): CameraDriverKind | null {
  if (cam.brand === 'canon' && has.canon) return 'canon'
  if (cam.brand === 'sony' && has.sony) return 'sony'
  if (cam.brand === 'panasonic' && has.lumix && platform === 'win32') return 'lumix'
  return platform === 'win32' ? null : 'gphoto2'
}

export function listUsbCameras(): Promise<UsbCamera[]> {
  if (process.platform === 'win32') {
    const pnputil = path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'pnputil.exe')
    return new Promise((resolve) =>
      execFile(pnputil, ['/enum-devices', '/connected'], { timeout: 5000, maxBuffer: 8 * 1024 * 1024, windowsHide: true }, (err, out) =>
        resolve(err ? [] : parsePnputil(String(out)))
      )
    )
  }
  if (process.platform !== 'darwin') return Promise.resolve([])
  return new Promise((resolve) =>
    execFile('ioreg', ['-p', 'IOUSB', '-l', '-w0'], { timeout: 5000, maxBuffer: 8 * 1024 * 1024 }, (err, out) =>
      resolve(err ? [] : parseIoreg(String(out)))
    )
  )
}
