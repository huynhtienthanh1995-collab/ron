export type MotionId = 'ramp' | 'boomerang' | 'freeze' | 'pulse' | 'smooth'
export type LookId = 'natural' | 'vivid' | 'warm' | 'film' | 'cool' | 'mono'
export type FrameId = 'classic' | 'minimal' | 'none'

export const MOTIONS: { id: MotionId; name: string; hint: string }[] = [
  { id: 'ramp', name: 'Nhanh chậm', hint: 'Vút nhanh rồi chậm hẳn, lặp lại' },
  { id: 'boomerang', name: 'Tới lui', hint: 'Chạy tới, tua ngược, chạy tới' },
  { id: 'freeze', name: 'Dừng hình', hint: 'Vút nhanh, khựng lại kèm chớp sáng' },
  { id: 'pulse', name: 'Dồn dập', hint: 'Nhiều nhịp nhanh chậm ngắn' },
  { id: 'smooth', name: 'Chậm mượt', hint: 'Chậm đều từ đầu đến cuối' }
]
export const LOOKS: { id: LookId; name: string }[] = [
  { id: 'natural', name: 'Tự nhiên' },
  { id: 'vivid', name: 'Rực rỡ' },
  { id: 'warm', name: 'Vàng ấm' },
  { id: 'cool', name: 'Xanh lạnh' },
  { id: 'film', name: 'Phim cũ' },
  { id: 'mono', name: 'Đen trắng' }
]
export const FRAMES: { id: FrameId; name: string }[] = [
  { id: 'classic', name: 'Viền tiệc' },
  { id: 'minimal', name: 'Chỉ có chữ' },
  { id: 'none', name: 'Không khung' }
]

export interface Effects {
  /** Nhoè chuyển động ở đoạn nhanh. */
  blur: boolean
  /** Vùng sáng toả mềm. */
  glow: boolean
  /** Chớp sáng và giật nhẹ khung hình lúc đổi nhịp. */
  flash: boolean
  /** Hạt lấp lánh ở đoạn chậm. */
  sparkle: boolean
  /** Tách màu ở mép hình lúc chạy nhanh. */
  rgb: boolean
  /** Vệt sáng màu lướt qua. */
  leak: boolean
  /** Khung hình tiến gần dần. */
  zoom: boolean
  /** Rung khung hình. */
  shake: boolean
  /** Vệt bóng của người còn lưu lại phía sau. */
  ghost: boolean
  /** Hai nửa hình soi gương nhau, thành hai người. */
  mirror: boolean
}
export const NO_EFFECTS: Effects = {
  blur: false, glow: false, flash: false, sparkle: false, rgb: false, leak: false, zoom: false, shake: false, ghost: false, mirror: false
}
export const EFFECTS: { id: keyof Effects; name: string }[] = [
  { id: 'blur', name: 'Nhoè chuyển động' },
  { id: 'glow', name: 'Toả sáng' },
  { id: 'flash', name: 'Chớp sáng đổi nhịp' },
  { id: 'sparkle', name: 'Lấp lánh' },
  { id: 'rgb', name: 'Tách màu' },
  { id: 'leak', name: 'Vệt sáng màu' },
  { id: 'zoom', name: 'Tiến gần' },
  { id: 'shake', name: 'Rung' },
  { id: 'ghost', name: 'Lưu bóng' },
  { id: 'mirror', name: 'Soi gương' }
]

/** Một đoạn của video thành phẩm trong mẫu tự chỉnh. */
export interface Segment {
  /** Đoạn này dài mấy giây trong video thành phẩm. */
  sec: number
  /** 1 là bình thường, 0,5 là chậm một nửa, 0 là đứng hình, số âm là tua ngược. */
  speed: number
  /** Bỏ trống thì theo màu của sự kiện. */
  look?: LookId
  fx: Effects
}
export interface Template {
  id: string
  name: string
  /** Bỏ mấy giây đầu clip gốc, lúc tay quay chưa đủ đà. */
  trim: number
  segments: Segment[]
}
export const LIMITS = { segments: 16, minSec: 0.2, maxSec: 12, minSpeed: 0.1, maxSpeed: 6, total: 60, trim: 10 }

export interface EventConfig {
  id: string
  title: string
  subtitle: string
  /** Kiểu có sẵn, hoặc mã của một mẫu tự chỉnh. */
  motion: string
  look: LookId
  effects: Effects
  frame: FrameId
  /** PNG nền trong 1080x1920, thay cho khung có sẵn. */
  framePng?: string
  logo?: string
  music?: string
  musicStart: number
  /** Số giây quay và số giây của video thành phẩm. */
  recordSec: number
  outputSec: number
  countdown: number
  /** Xoay thêm khi máy quay gắn nghiêng. */
  rotate: 0 | 90 | 180 | 270
}

export function newEvent(id: string, title = 'Year End Party'): EventConfig {
  return {
    id, title, subtitle: '', motion: 'ramp', look: 'vivid',
    effects: { ...NO_EFFECTS, blur: true, glow: true, flash: true },
    frame: 'classic', musicStart: 0, recordSec: 10, outputSec: 12, countdown: 3, rotate: 0
  }
}

export type ClipStatus = 'waiting' | 'working' | 'done' | 'error'
export interface Clip {
  id: string
  eventId: string
  createdAt: number
  source: string
  output?: string
  status: ClipStatus
  progress: number
  note?: string
  error?: string
  /** Kiểu đã dùng cho lần dựng này. */
  motion: string
  look: LookId
}

export type CameraId = 'gopro' | 'phone'
export type RecPhase = 'idle' | 'countdown' | 'recording' | 'transfer'
export interface AppState {
  events: EventConfig[]
  templates: Template[]
  activeEventId: string
  clips: Clip[]
  gopro: { connected: boolean; address?: string; battery?: number; error?: string }
  phone: { connected: boolean; ready: boolean; name?: string; battery?: number; fps?: number }
  /** Máy sẽ quay khi bấm nút. */
  camera: CameraId | null
  rec: { phase: RecPhase; left: number; progress: number; error?: string }
  share: { base?: string; phoneUrl?: string; ip?: string; ips: string[] }
  outputDir: string
}

/** Việc giao cho cửa sổ dựng hình. */
export interface RenderJob {
  id: string
  event: EventConfig
  template?: Template
  frameCount: number
  fps: number
  width: number
  height: number
  outFps: number
  outFrames: number
  framePng?: Uint8Array
  logo?: Uint8Array
}
