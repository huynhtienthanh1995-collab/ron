import { execFile } from 'node:child_process'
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

/**
 * Driver nên dùng cho máy ảnh tìm thấy: Canon dùng EDSDK nếu app có kèm chương trình Canon,
 * Sony dùng Camera Remote SDK nếu có, còn lại qua gphoto2.
 */
export function pickDriver(cam: UsbCamera, has: { canon: boolean; sony: boolean }): CameraDriverKind {
  if (cam.brand === 'canon' && has.canon) return 'canon'
  if (cam.brand === 'sony' && has.sony) return 'sony'
  return 'gphoto2'
}

export function listUsbCameras(): Promise<UsbCamera[]> {
  if (process.platform !== 'darwin') return Promise.resolve([])
  return new Promise((resolve) =>
    execFile('ioreg', ['-p', 'IOUSB', '-l', '-w0'], { timeout: 5000, maxBuffer: 8 * 1024 * 1024 }, (err, out) =>
      resolve(err ? [] : parseIoreg(String(out)))
    )
  )
}
