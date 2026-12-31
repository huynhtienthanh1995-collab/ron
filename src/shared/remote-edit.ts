import { FILTERS } from './filters'
import { QR_MM, validateSlots } from './layout'
import type { BoothEvent, GreenScreen, PrintQr, Settings, Slot, Template } from './types'

// Làm sạch phần sửa từ trang quản lý trước khi lưu trên booth: chỉ nhận trường quen, đúng kiểu, trong khoảng cho phép.

type Check = (v: unknown) => unknown
const BAD = Symbol('bad')
const bool: Check = (v) => (typeof v === 'boolean' ? v : BAD)
const text = (max: number): Check => (v) => (typeof v === 'string' && v.length <= max ? v : BAD)
const num = (min: number, max: number, int = true): Check => (v) =>
  typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max && (!int || Number.isInteger(v)) ? v : BAD
const oneOf = (...all: (string | number)[]): Check => (v) => (all.includes(v as string) ? v : BAD)
const color: Check = (v) => (typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v : BAD)
const date: Check = (v) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : BAD)
/** Danh sách mã; null là về mặc định. */
const ids = (max: number): Check => (v) =>
  v === null ? undefined : Array.isArray(v) && v.length <= max && v.every((x) => typeof x === 'string' && /^[a-z0-9-]{1,40}$/.test(x)) ? v : BAD
/** Chuỗi trống nghĩa là bỏ chọn. */
const optional = (max: number): Check => (v) => (v === '' ? undefined : text(max)(v))

const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {})

/** Lấy các trường có mặt trong `raw`; sai kiểu thì báo tên trường để người sửa biết. */
function pick(raw: unknown, spec: Record<string, Check>): Record<string, unknown> {
  const src = obj(raw)
  const out: Record<string, unknown> = {}
  for (const [k, check] of Object.entries(spec)) {
    if (!(k in src)) continue
    const v = check(src[k])
    if (v === BAD) throw new Error(`Giá trị "${k}" không hợp lệ.`)
    out[k] = v
  }
  return out
}

const EVENT = {
  name: text(150),
  welcomeText: text(300),
  welcomeDim: num(0, 80),
  welcomeHideText: bool,
  date,
  countdownSec: num(1, 10),
  copies: num(1, 10),
  printLimit: num(0, 100000),
  accentColor: color,
  phoneUpload: bool,
  guestGallery: bool,
  albumQr: bool,
  reviewSec: num(0, 10, false),
  shootLiveView: bool,
  shootCrop: bool,
  shootFrame: bool,
  thumbPosition: oneOf('bottom', 'top', 'left', 'right'),
  shootFlash: bool,
  shootThumbs: bool,
  shootCancel: bool,
  cheeseText: text(100),
  filterMode: oneOf('off', 'fixed', 'guest'),
  filter: oneOf(...FILTERS.map((f) => f.id)),
  beauty: num(0, 10),
  toneAdjust: bool,
  makeupAdjust: bool,
  zalo: bool,
  airdrop: bool,
  gifMode: bool,
  frameGif: bool,
  boomerangMode: bool,
  aiMode: bool,
  aiFreeText: bool,
  aiTries: num(1, 5),
  aiPick: ids(60),
  aiLabel: bool
}
const GREEN = { enabled: bool, color, tolerance: num(0, 100), smoothness: num(0, 100), pick: oneOf('guest', 'cycle') }
export const GREEN_DEFAULT: GreenScreen = { enabled: false, color: '#3cb043', tolerance: 40, smoothness: 30, backgrounds: [], pick: 'guest' }

/** Độ tối mặc định của hình nền màn chờ, đủ đọc chữ trắng trên ảnh sáng. */
export const WELCOME_DIM = 40

/** Áp phần sửa vào sự kiện. Ảnh kèm theo chỉ bỏ được ở đây (`drop`), thêm thì qua lệnh tải ảnh. */
export function editEvent(ev: BoothEvent, raw: unknown): BoothEvent {
  const r = obj(raw)
  const out = { ...ev, ...pick(r, EVENT) } as BoothEvent
  if (!out.name.trim()) throw new Error('Sự kiện cần có tên.')
  if ('albumUrl' in r) {
    const url = String(r.albumUrl ?? '').trim()
    if (url && !/^https?:\/\/\S{1,500}$/.test(url)) throw new Error('Link album không hợp lệ.')
    if (url !== (ev.albumUrl ?? '')) Object.assign(out, { albumUrl: url || undefined, albumAuto: false })
  }
  if ('greenScreen' in r) out.greenScreen = { ...GREEN_DEFAULT, ...ev.greenScreen, ...pick(r.greenScreen, GREEN) }
  const drop = Array.isArray(r.drop) ? r.drop : []
  if (drop.includes('welcome')) out.welcomeImagePath = undefined
  if (drop.includes('cheese')) out.cheeseImagePath = undefined
  if (drop.includes('motion')) out.motionOverlayPath = undefined
  if (drop.includes('backgrounds') && out.greenScreen) out.greenScreen = { ...out.greenScreen, backgrounds: [] }
  return out
}

const TEMPLATE = {
  name: text(80),
  paper: oneOf('4x6', '2x6', '5x7', '6x8', 'A4'),
  orientation: oneOf('portrait', 'landscape'),
  background: color,
  showCaption: bool,
  printerName: optional(200),
  cupsPageSize: optional(200)
}

function editQr(raw: unknown): PrintQr {
  const q = pick(raw, { x: num(0, 1, false), y: num(0, 1, false), mm: num(QR_MM.min, QR_MM.max, false) })
  if (Object.keys(q).length !== 3) throw new Error('Vị trí mã QR không hợp lệ.')
  return q as unknown as PrintQr
}

/** Áp phần sửa vào khung. Ô ảnh gồm x, y, w, h theo tỉ lệ 0..1. */
export function editTemplate(t: Template, raw: unknown): Template {
  const r = obj(raw)
  const out = { ...t, ...pick(r, TEMPLATE) } as Template
  if (!out.name.trim()) throw new Error('Khung cần có tên.')
  if (out.paper === '2x6') out.orientation = 'portrait'
  if ('slots' in r) {
    if (!Array.isArray(r.slots) || r.slots.length > 20) throw new Error('Danh sách ô ảnh không hợp lệ.')
    out.slots = r.slots.map((s): Slot => {
      const v = obj(s)
      const [x, y, w, h] = [v.x, v.y, v.w, v.h].map(Number)
      if (![x, y, w, h].every(Number.isFinite)) throw new Error('Ô ảnh không hợp lệ.')
      return { x, y, w, h }
    })
  }
  const err = validateSlots(out.slots)
  if (err) throw new Error(err)
  // null là tắt mã QR in trên ảnh.
  if ('qr' in r) out.qr = r.qr === null ? undefined : editQr(r.qr)
  if (r.dropOverlay === true) out.overlayPath = undefined
  return out
}

const CAMERA = { mirrorLiveView: bool, rotate: oneOf(0, 90, 180, 270), autoDetect: bool, webcamDeviceId: optional(300) }
const SHARE = { enabled: bool, port: num(1024, 65535), wifiName: text(64), wifiPassword: text(64), qrSource: oneOf('local', 'drive', 'web'), webKeepDays: num(0, 3650) }
const GENERAL = { idleResetSec: num(15, 3600), kiosk: bool }

/** Phần cài đặt chung được sửa từ xa. Hỗ trợ từ xa, thư mục album và bản quyền không sửa được ở đây. */
export function editSettings(s: Settings, raw: unknown): Partial<Settings> {
  const r = obj(raw)
  const out: Partial<Settings> = pick(r, GENERAL)
  if ('camera' in r) out.camera = { ...s.camera, ...pick(r.camera, CAMERA) }
  if ('share' in r) out.share = { ...s.share, ...pick(r.share, SHARE) }
  if ('album' in r) out.album = { ...s.album, ...pick(r.album, { originals: bool }) }
  if ('adminPin' in r) {
    if (typeof r.adminPin !== 'string' || !/^\d{4,8}$/.test(r.adminPin)) throw new Error('Mã PIN cần 4 đến 8 chữ số.')
    out.adminPin = r.adminPin
  }
  return out
}
