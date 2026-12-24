import { cleanAdjust, type PrintAdjust } from './print-adjust'
import type { CameraDriverKind, PaperKind } from './types'

// Hỗ trợ từ xa: booth tự gọi về máy chủ RonBooth để gửi tình trạng và lấy lệnh.
// Chỉ những lệnh liệt kê ở đây mới chạy được; mọi tham số đều kiểm tra lại trên booth.

/** Bốn ô máy in trong Admin, gọi theo khổ khung: 4x6 là máy in chính, 2x6 là máy in thứ 2. */
export const PAPERS: PaperKind[] = ['4x6', '2x6', '5x7', '6x8']
const DRIVERS: CameraDriverKind[] = ['webcam', 'canon', 'sony', 'gphoto2']

export type RemoteCommand =
  | { type: 'printer.enable'; enabled: boolean }
  | { type: 'printer.select'; paper: PaperKind; name: string }
  | { type: 'printer.adjust'; paper: PaperKind; adjust: PrintAdjust }
  | { type: 'printer.test'; paper: PaperKind }
  /** force: khách đang ở màn chụp thì đưa về màn chào rồi mới làm. */
  | { type: 'camera.reconnect'; force: boolean }
  | { type: 'camera.driver'; driver: CameraDriverKind; force: boolean }
  | { type: 'app.update' }

export interface RemotePrinter {
  paper: PaperKind
  /** Trống = chưa chọn riêng. */
  name: string
  size: string
  /** Có cài đặt driver đã lưu (vd. "2inch cut"); đổi máy in thì mất. */
  driverSaved: boolean
  adjust: PrintAdjust
}

/** Tình trạng booth gửi về. Không có PIN, mật khẩu Wi-Fi hay ảnh của khách. */
export interface RemoteStatus {
  name: string
  version: string
  platform: string
  event: string
  printCount: number
  printLimit: number
  /** Khách đang ở màn chụp. */
  busy: boolean
  camera: { driver: CameraDriverKind; connected: boolean; model: string; message: string }
  printEnabled: boolean
  printers: RemotePrinter[]
  printerNames: string[]
  defaultPrinter: string
  update: { state: string; latest: string; progress: number; error: string }
  errors: { at: number; text: string }[]
}

export interface RemoteResult {
  id: string
  ok: boolean
  message: string
}

/** Trạng thái hỗ trợ từ xa hiện trong Admin của booth. */
export interface RemoteInfo {
  enabled: boolean
  /** Đã đăng nhập bằng email (cần để máy chủ nhận ra booth). */
  signedIn: boolean
  lastContact?: number
  error?: string
  lastAction?: { at: number; text: string; ok: boolean }
}

/** Đọc một lệnh từ máy chủ; trả về null nếu lạ hoặc sai tham số. */
export function parseCommand(raw: unknown): RemoteCommand | null {
  if (!raw || typeof raw !== 'object') return null
  const { type, args } = raw as { type?: unknown; args?: unknown }
  const a = (args && typeof args === 'object' ? args : {}) as Record<string, unknown>
  const paper = PAPERS.find((p) => p === a.paper)
  switch (type) {
    case 'printer.enable':
      return typeof a.enabled === 'boolean' ? { type, enabled: a.enabled } : null
    case 'printer.select':
      return paper && typeof a.name === 'string' && a.name.length <= 200 ? { type, paper, name: a.name } : null
    case 'printer.adjust':
      return paper && a.adjust && typeof a.adjust === 'object' ? { type, paper, adjust: cleanAdjust(a.adjust as Partial<PrintAdjust>) } : null
    case 'printer.test':
      return paper ? { type, paper } : null
    case 'camera.reconnect':
      return { type, force: a.force === true }
    case 'camera.driver': {
      const driver = DRIVERS.find((d) => d === a.driver)
      return driver ? { type, driver, force: a.force === true } : null
    }
    case 'app.update':
      return { type }
    default:
      return null
  }
}
