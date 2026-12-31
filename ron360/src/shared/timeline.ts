import { LIMITS, LOOKS, NO_EFFECTS, type Effects, type LookId, type MotionId, type Segment, type Template } from './types'

/**
 * Mỗi kiểu nhịp là các điểm [phần thời gian video thành phẩm, phần thời gian clip gốc].
 * Đường dốc là chạy nhanh, đường thoải là chạy chậm, đường đi xuống là tua ngược.
 */
export const CURVES: Record<MotionId, [number, number][]> = {
  ramp: [[0, 0], [0.08, 0.3], [0.46, 0.48], [0.54, 0.79], [1, 1]],
  boomerang: [[0, 0], [0.07, 0.28], [0.3, 0.42], [0.38, 0.1], [0.6, 0.26], [0.69, 0.64], [0.8, 0.72], [0.88, 0.45], [1, 0.54]],
  freeze: [[0, 0], [0.08, 0.27], [0.18, 0.27], [0.38, 0.38], [0.46, 0.66], [0.56, 0.66], [0.76, 0.76], [0.83, 0.94], [1, 1]],
  pulse: [[0, 0], [0.05, 0.16], [0.2, 0.22], [0.25, 0.38], [0.4, 0.45], [0.45, 0.61], [0.6, 0.68], [0.65, 0.84], [1, 1]],
  smooth: [[0, 0], [1, 1]]
}

function piecewise(points: [number, number][], x: number): number {
  if (x <= 0) return points[0][1]
  for (let i = 1; i < points.length; i++) {
    const [x1, y1] = points[i]
    if (x <= x1) {
      const [x0, y0] = points[i - 1]
      return y0 + ((y1 - y0) * (x - x0)) / (x1 - x0)
    }
  }
  return points[points.length - 1][1]
}

export interface Timeline {
  duration: number
  /** Giây trong clip gốc ứng với giây t của thành phẩm. */
  at(t: number): number
  /** Tốc độ tại t: 1 là bình thường, âm là tua ngược. */
  speed(t: number): number
  /** Thời điểm vừa hết đoạn nhanh, chỗ đặt chớp sáng. */
  hits: number[]
  slowest: number
}

/** Bề rộng cửa sổ làm mượt, để nhịp đổi êm thay vì gãy khúc. */
const EASE = 0.3
const TAPS = 24

/** Các điểm tính bằng giây: [giây thành phẩm, giây clip gốc]. */
function fromPoints(pts: [number, number][], sourceSec: number, hits: number[]): Timeline {
  const outSec = pts[pts.length - 1][0]
  const at = (t: number): number => {
    // Thu cửa sổ lại ở hai đầu để vẫn bắt đầu và kết thúc đúng chỗ.
    const w = Math.min(EASE, 2 * Math.max(0, t), 2 * Math.max(0, outSec - t))
    let sum = 0
    for (let i = 0; i < TAPS; i++) sum += piecewise(pts, t + ((i + 0.5) / TAPS - 0.5) * w)
    return Math.min(sourceSec, Math.max(0, sum / TAPS))
  }
  const moving = slopes(pts).map(Math.abs).filter((v) => v > 1e-6)
  return {
    duration: outSec,
    at,
    speed: (t) => (at(Math.min(outSec, t + 1 / 60)) - at(Math.max(0, t - 1 / 60))) * 30,
    hits,
    slowest: moving.length ? Math.min(...moving) : 1
  }
}
const slopes = (pts: [number, number][]): number[] => pts.slice(1).map((p, i) => (p[1] - pts[i][1]) / (p[0] - pts[i][0]))

export function makeTimeline(motion: MotionId, sourceSec: number, outSec: number): Timeline {
  const pts = CURVES[motion].map(([x, y]): [number, number] => [x * outSec, y * sourceSec])
  const speeds = slopes(pts)
  const hits = speeds.slice(1).flatMap((v, i) => (Math.abs(speeds[i]) > 1.6 * Math.abs(v) ? [pts[i + 1][0]] : []))
  return fromPoints(pts, sourceSec, hits)
}

// ---------- Mẫu tự chỉnh từng đoạn ----------
export const isMotion = (id: string): id is MotionId => Object.hasOwn(CURVES, id)
export const templateSec = (t: Template): number => t.segments.reduce((a, s) => a + s.sec, 0)

/** Chỗ thấp nhất và cao nhất trong clip gốc mà các đoạn đi tới, tính từ điểm bắt đầu. */
function reach(segs: Segment[]): { low: number; span: number } {
  let pos = 0, low = 0, high = 0
  for (const s of segs) {
    pos += s.sec * s.speed
    low = Math.min(low, pos)
    high = Math.max(high, pos)
  }
  return { low, span: high - low }
}
/** Clip gốc phải dài ít nhất mấy giây thì mẫu chạy đúng tốc độ đã chỉnh. */
export const sourceNeeded = (t: Template): number => t.trim + reach(t.segments).span

/**
 * Clip gốc ngắn hơn mẫu cần thì bớt phần bỏ đầu, rồi làm chậm đều mọi đoạn cho vừa,
 * để video không bao giờ bị đứng hình ở cuối.
 */
export function customTimeline(t: Template, sourceSec: number): Timeline & { squeeze: number } {
  const { low, span } = reach(t.segments)
  const squeeze = span > sourceSec ? sourceSec / span : 1
  const start = Math.min(t.trim, Math.max(0, sourceSec - span)) - low * squeeze
  const pts: [number, number][] = [[0, start]]
  const hits: number[] = []
  for (const s of t.segments) {
    const [x, y] = pts[pts.length - 1]
    if (s.fx.flash) hits.push(x)
    pts.push([x + s.sec, y + s.sec * s.speed * squeeze])
  }
  return { ...fromPoints(pts, sourceSec, hits), squeeze }
}

/** Đổi kiểu có sẵn thành các đoạn để chỉnh tiếp. */
export function segmentsOf(motion: MotionId, sourceSec: number, outSec: number, effects: Effects): Segment[] {
  const speeds = slopes(CURVES[motion]).map((v) => (v * sourceSec) / outSec)
  return CURVES[motion].slice(1).map(([x], i) => ({
    sec: Math.max(LIMITS.minSec, Math.round((x - CURVES[motion][i][0]) * outSec * 10) / 10),
    speed: Math.round(speeds[i] * 100) / 100,
    fx: { ...effects, flash: effects.flash && i > 0 && Math.abs(speeds[i - 1]) > 1.6 * Math.abs(speeds[i]) }
  }))
}

/** Đưa mọi số về trong giới hạn, để một mẫu hỏng không làm hỏng việc dựng. */
export function cleanTemplate(t: Template): Template {
  const num = (v: unknown, min: number, max: number, or: number): number => (Number.isFinite(v) ? Math.min(max, Math.max(min, v as number)) : or)
  let left = LIMITS.total
  const segments: Segment[] = []
  for (const s of t.segments.slice(0, LIMITS.segments)) {
    if (left < LIMITS.minSec) break
    const sec = Math.min(left, num(s.sec, LIMITS.minSec, LIMITS.maxSec, 1))
    left -= sec
    const v = num(s.speed, -LIMITS.maxSpeed, LIMITS.maxSpeed, 1)
    segments.push({
      sec, speed: v === 0 ? 0 : Math.sign(v) * Math.max(LIMITS.minSpeed, Math.abs(v)),
      look: LOOKS.find((l) => l.id === s.look)?.id, fx: { ...NO_EFFECTS, ...s.fx }
    })
  }
  if (!segments.length) segments.push({ sec: 3, speed: 1, fx: { ...NO_EFFECTS } })
  return { id: t.id, name: String(t.name).slice(0, 40), trim: num(t.trim, 0, LIMITS.trim, 0), segments }
}

export interface Style {
  /** Độ mạnh từng hiệu ứng, 0 tới 1. */
  fx: Record<keyof Effects, number>
  looks: { id: LookId; weight: number }[]
  /** Mức tiến gần, 0 tới 1. */
  push: number
}
/** Hiệu ứng tại giây t. Ở chỗ nối hai đoạn, hiệu ứng chuyển êm trong 0,3 giây. */
export function styleAt(t: number, segs: Segment[], look: LookId): Style {
  const total = segs.reduce((a, s) => a + s.sec, 0)
  const w = Math.max(1e-3, Math.min(EASE, 2 * t, 2 * (total - t)))
  const c = Math.min(total - w / 2, Math.max(w / 2, t))
  const fx = { ...NO_EFFECTS } as unknown as Style['fx']
  for (const k of Object.keys(fx) as (keyof Effects)[]) fx[k] = 0
  const looks: Style['looks'] = []
  let push = 0
  let x = 0
  for (const s of segs) {
    const weight = Math.max(0, Math.min(x + s.sec, c + w / 2) - Math.max(x, c - w / 2)) / w
    if (weight > 0) {
      for (const k of Object.keys(fx) as (keyof Effects)[]) if (s.fx[k]) fx[k] += weight
      looks.push({ id: s.look ?? look, weight })
      if (s.fx.zoom) push += weight * Math.sin((Math.PI / 2) * Math.min(1, Math.max(0, (t - x) / s.sec)))
    }
    x += s.sec
  }
  return { fx, looks, push }
}

/**
 * Các khung hình gốc cần trộn cho một khung thành phẩm. Đoạn nhanh trộn nhiều khung
 * liền nhau nên nhoè thật như máy quay mở màn trập lâu; đoạn chậm trộn hai khung kề.
 */
export function framesFor(
  tl: Timeline, t: number, opts: { fps: number; count: number; outFps: number; blur: boolean; ghost?: number; max?: number }
): { index: number; weight: number }[] {
  const { fps, count, outFps, blur, ghost = 0, max = 8 } = opts
  const clamp = (i: number): number => Math.min(count - 1, Math.max(0, i))
  const pos = tl.at(t) * fps
  const span = Math.abs(tl.speed(t)) * (fps / outFps)
  if (ghost > 0) {
    // Lưu bóng: hình hiện tại rõ nhất, kèm vài hình của những khoảnh khắc trước mờ dần.
    const seen = new Map<number, number>()
    const parts = [1, 0.5 * ghost, 0.34 * ghost, 0.22 * ghost]
    const sum = parts.reduce((a, b) => a + b)
    parts.forEach((p, i) => {
      const k = clamp(Math.round(tl.at(Math.max(0, t - i * 0.1)) * fps))
      seen.set(k, (seen.get(k) ?? 0) + p / sum)
    })
    return [...seen].map(([index, weight]) => ({ index, weight }))
  }
  if (blur && span > 2) {
    const n = Math.min(max, Math.ceil(span))
    const seen = new Map<number, number>()
    for (let i = 0; i < n; i++) {
      const k = clamp(Math.round(pos + ((i + 0.5) / n - 0.5) * span))
      seen.set(k, (seen.get(k) ?? 0) + 1 / n)
    }
    return [...seen].map(([index, weight]) => ({ index, weight }))
  }
  const a = clamp(Math.floor(pos))
  const f = pos - Math.floor(pos)
  const b = clamp(a + 1)
  // Chỉ trộn khi clip gốc quá ít hình so với tốc độ chậm; đủ hình thì lấy nguyên khung cho nét.
  if (span < 0.9 && f > 0.15 && f < 0.85 && a !== b) return [{ index: a, weight: 1 - f }, { index: b, weight: f }]
  return [{ index: clamp(Math.round(pos)), weight: 1 }]
}

/** Nhắc khi máy quay quay quá ít hình mỗi giây cho đoạn chậm. GoPro và app iPhone đều quay tối đa 100-120 hình, nên không đòi hơn mức đó. */
export function slowWarning(tl: Timeline, sourceFps: number, outFps: number): string | undefined {
  if (sourceFps >= 95 || tl.slowest * sourceFps >= outFps * 0.95) return undefined
  const need = [60, 100, 120].find((f) => f * tl.slowest >= outFps * 0.95) ?? 120
  return `Clip gốc chỉ có ${Math.round(sourceFps)} hình/giây nên đoạn chậm chưa mượt. Nên quay ${need} hình/giây.`
}
