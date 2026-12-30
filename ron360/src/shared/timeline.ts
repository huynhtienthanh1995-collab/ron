import type { MotionId } from './types'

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

export function makeTimeline(motion: MotionId, sourceSec: number, outSec: number): Timeline {
  const pts = CURVES[motion]
  const at = (t: number): number => {
    // Thu cửa sổ lại ở hai đầu để vẫn bắt đầu và kết thúc đúng chỗ.
    const w = Math.min(EASE, 2 * Math.max(0, t), 2 * Math.max(0, outSec - t))
    let sum = 0
    for (let i = 0; i < TAPS; i++) sum += piecewise(pts, (t + ((i + 0.5) / TAPS - 0.5) * w) / outSec)
    return Math.min(sourceSec, Math.max(0, (sum / TAPS) * sourceSec))
  }
  const speeds = pts.slice(1).map((p, i) => ((p[1] - pts[i][1]) * sourceSec) / ((p[0] - pts[i][0]) * outSec))
  const hits: number[] = []
  for (let i = 0; i + 1 < speeds.length; i++) {
    if (Math.abs(speeds[i]) > 1.6 * Math.abs(speeds[i + 1])) hits.push(pts[i + 1][0] * outSec)
  }
  const moving = speeds.map(Math.abs).filter((v) => v > 0)
  return {
    duration: outSec,
    at,
    speed: (t) => (at(Math.min(outSec, t + 1 / 60)) - at(Math.max(0, t - 1 / 60))) * 30,
    hits,
    slowest: Math.min(...moving)
  }
}

/**
 * Các khung hình gốc cần trộn cho một khung thành phẩm. Đoạn nhanh trộn nhiều khung
 * liền nhau nên nhoè thật như máy quay mở màn trập lâu; đoạn chậm trộn hai khung kề.
 */
export function framesFor(
  tl: Timeline, t: number, opts: { fps: number; count: number; outFps: number; blur: boolean; max?: number }
): { index: number; weight: number }[] {
  const { fps, count, outFps, blur, max = 8 } = opts
  const clamp = (i: number): number => Math.min(count - 1, Math.max(0, i))
  const pos = tl.at(t) * fps
  const span = Math.abs(tl.speed(t)) * (fps / outFps)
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
