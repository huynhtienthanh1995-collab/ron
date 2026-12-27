import type { CameraPropKey } from './camera-props'
import type { EventStats } from './event-stats'
import { REMOTE_WHAT } from './remote-allow'
import { cleanAdjust, type PrintAdjust } from './print-adjust'
import type { BoothEvent, CameraDriverKind, PaperKind, RemoteWhat, Template } from './types'

// Hỗ trợ từ xa: booth tự gọi về máy chủ RonBooth để gửi tình trạng và lấy lệnh.
// Chỉ những lệnh liệt kê ở đây mới chạy được; mọi tham số đều kiểm tra lại trên booth.

/** Các ô máy in trong Admin, gọi theo khổ khung: 4x6 là máy in chính, 2x6 là máy in thứ 2. */
export const PAPERS: PaperKind[] = ['4x6', '2x6', '5x7', '6x8', 'A4']
const DRIVERS: CameraDriverKind[] = ['webcam', 'canon', 'sony', 'lumix', 'gphoto2']

export type RemoteCommand =
  | { type: 'printer.enable'; enabled: boolean }
  | { type: 'printer.select'; paper: PaperKind; name: string }
  | { type: 'printer.adjust'; paper: PaperKind; adjust: PrintAdjust }
  | { type: 'printer.test'; paper: PaperKind }
  /** force: khách đang ở màn chụp thì đưa về màn chào rồi mới làm. */
  | { type: 'camera.reconnect'; force: boolean }
  | { type: 'camera.driver'; driver: CameraDriverKind; force: boolean }
  | { type: 'app.update' }
  /** Đọc / đổi thông số chụp (ISO, khẩu độ...). */
  | { type: 'camera.props' }
  | { type: 'camera.set'; key: CameraPropKey; value: string }
  /** Danh sách sự kiện và khung, kèm hình xem trước khung. */
  | { type: 'event.list' }
  | { type: 'event.select'; event: string }
  | { type: 'event.templates'; event: string; templates: string[] }
  | { type: 'event.get'; event: string }
  /** `event` trống = tạo mới; `copyOf` = nhân bản. `value` được kiểm tra lại bằng editEvent. */
  | { type: 'event.save'; event: string; copyOf: string; value: unknown }
  | { type: 'event.image'; event: string; use: 'welcome' | 'cheese' | 'motion' | 'background'; file: string }
  | { type: 'event.resetPrint'; event: string }
  | { type: 'event.remove'; event: string }
  | { type: 'template.get'; template: string }
  | { type: 'template.save'; template: string; copyOf: string; value: unknown }
  | { type: 'template.detect'; template: string }
  | { type: 'template.remove'; template: string }
  | { type: 'printer.sizes'; paper: PaperKind }
  | { type: 'printer.size'; paper: PaperKind; size: string }
  | { type: 'settings.get' }
  | { type: 'settings.save'; value: unknown }
  | { type: 'app.restart'; force: boolean }
  /** Thay ảnh khung, hoặc thêm khung mới vào sự kiện đang chạy nếu `template` trống. `file`: mã file PNG chờ trên máy chủ. */
  | { type: 'template.overlay'; template: string; name: string; file: string }
  /** Bắt đầu gửi hình trực tiếp; tự dừng khi không còn ai xem. */
  | { type: 'live.start' }
  /** Máy chính bật / tắt công tắc hỗ trợ từ xa. Máy chủ kiểm tra người gửi, booth kiểm tra mục đã tự tắt. */
  | { type: 'remote.allow'; what: RemoteWhat; on: boolean }
  /** Báo cáo theo khung, theo giờ. `day` (YYYY-MM-DD, giờ Việt Nam) trống là cả sự kiện. Không cần quyền xem ảnh. */
  | { type: 'report.get'; event: string; day: string }
  | { type: 'album.list'; event: string; page: number }
  /** n = 0: ảnh in; từ 1: ảnh gốc thứ n; sau ảnh gốc cuối cùng là GIF ghép từ khung (nếu có). */
  | { type: 'album.image'; event: string; session: string; n: number }
  /** Xoá các lượt chụp: ảnh vào Thùng rác của booth, bản trên web bị xoá theo. */
  | { type: 'album.remove'; event: string; sessions: string[] }

/** Kết quả một lệnh; `data` là nội dung trả về trang quản lý (danh sách, ảnh), chỉ đi qua bộ nhớ máy chủ. */
export type RemoteReply = string | { message: string; data: unknown }

/** Việc main process nhờ giao diện làm giúp (cần canvas). */
export type RemoteDrawJob =
  | { kind: 'test'; inches: [number, number]; strip: boolean }
  | { kind: 'preview'; template: Template; event: BoothEvent | null }
  | { kind: 'analyze'; overlayPath: string }
  | { kind: 'webcams' }
  /** Một khung hình webcam nhỏ cho người xem từ xa, và lệnh đóng webcam đã mở để xem. */
  | { kind: 'live' }
  | { kind: 'live-stop' }

/** Lần cập nhật giao thức: 2 = có khung, thông số máy ảnh, album; 3 = có hình trực tiếp; 4 = máy chính bật được công tắc; 5 = xoá được ảnh; 6 = xem được báo cáo. */
export const REMOTE_LEVEL = 6
export const ALBUM_PAGE = 24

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
  level: number
  /** Booth cho xem ảnh đã chụp từ xa. */
  photos: boolean
  /** Booth cho xem hình máy ảnh trực tiếp. */
  live: boolean
  byMain: RemoteWhat[]
  refused: RemoteWhat[]
  /** Link album Google Drive... của sự kiện đang chạy. */
  albumUrl: string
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
  /** Số lượt chụp, ảnh, tờ in theo sự kiện; null là chưa đọc được. */
  stats: EventStats[] | null
}

export interface RemoteResult {
  id: string
  ok: boolean
  message: string
}

/** Trạng thái hỗ trợ từ xa hiện trong Admin của booth. */
export interface RemoteInfo {
  enabled: boolean
  photos: boolean
  live: boolean
  /** Máy chính bật thay được (cùng tài khoản, hoặc tài khoản là máy của công ty). */
  main: boolean
  byMain: RemoteWhat[]
  refused: RemoteWhat[]
  /** Đã đăng nhập bằng email (cần để máy chủ nhận ra booth). */
  signedIn: boolean
  lastContact?: number
  error?: string
  lastAction?: { at: number; text: string; ok: boolean }
}

const PROP_KEYS: CameraPropKey[] = ['iso', 'av', 'tv', 'ev', 'wb', 'kelvin', 'tint']
const isId = (v: unknown): v is string => typeof v === 'string' && /^[\w-]{1,80}$/.test(v)
const isNewOrId = (v: unknown): v is string => v === '' || isId(v)
const isIndex = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 0 && (v as number) < 10000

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
    case 'live.start':
    case 'camera.props':
    case 'event.list':
    case 'settings.get':
      return { type }
    case 'camera.set': {
      const key = PROP_KEYS.find((k) => k === a.key)
      return key && typeof a.value === 'string' && a.value.length <= 100 ? { type, key, value: a.value } : null
    }
    case 'event.select':
    case 'event.get':
    case 'event.resetPrint':
    case 'event.remove':
      return isId(a.event) ? { type, event: a.event } : null
    case 'event.save':
      return isNewOrId(a.event) && isNewOrId(a.copyOf ?? '') ? { type, event: a.event, copyOf: (a.copyOf as string) ?? '', value: a.value } : null
    case 'event.image': {
      const use = (['welcome', 'cheese', 'motion', 'background'] as const).find((u) => u === a.use)
      return isId(a.event) && isId(a.file) && use ? { type, event: a.event, file: a.file, use } : null
    }
    case 'template.get':
    case 'template.detect':
    case 'template.remove':
      return isId(a.template) ? { type, template: a.template } : null
    case 'template.save':
      return isNewOrId(a.template) && isNewOrId(a.copyOf ?? '') ? { type, template: a.template, copyOf: (a.copyOf as string) ?? '', value: a.value } : null
    case 'printer.sizes':
      return paper ? { type, paper } : null
    case 'printer.size':
      return paper && typeof a.size === 'string' && a.size.length <= 200 ? { type, paper, size: a.size } : null
    case 'settings.save':
      return { type, value: a.value }
    case 'app.restart':
      return { type, force: a.force === true }
    case 'remote.allow': {
      const what = REMOTE_WHAT.find((w) => w === a.what)
      return what && typeof a.on === 'boolean' ? { type, what, on: a.on } : null
    }
    case 'event.templates':
      return isId(a.event) && Array.isArray(a.templates) && a.templates.length > 0 && a.templates.length <= 200 && a.templates.every(isId)
        ? { type, event: a.event, templates: a.templates }
        : null
    case 'template.overlay':
      return (a.template === '' || isId(a.template)) && isId(a.file) && typeof a.name === 'string'
        ? { type, template: a.template, file: a.file, name: a.name.slice(0, 80) }
        : null
    case 'report.get':
      return isId(a.event) && typeof a.day === 'string' && /^(\d{4}-\d\d-\d\d)?$/.test(a.day) ? { type, event: a.event, day: a.day } : null
    case 'album.list':
      return isId(a.event) && isIndex(a.page) ? { type, event: a.event, page: a.page } : null
    case 'album.image':
      return isId(a.event) && isId(a.session) && isIndex(a.n) ? { type, event: a.event, session: a.session, n: a.n } : null
    case 'album.remove':
      return isId(a.event) && Array.isArray(a.sessions) && a.sessions.length > 0 && a.sessions.length <= ALBUM_PAGE && a.sessions.every(isId)
        ? { type, event: a.event, sessions: a.sessions }
        : null
    default:
      return null
  }
}
