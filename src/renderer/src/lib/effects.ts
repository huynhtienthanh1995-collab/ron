/**
 * Làm mịn da: trộn ảnh với bản làm mờ, chỉ ở vùng có màu da và không phải đường viền
 * (mắt, tóc, mép môi giữ nguyên độ nét). strength 0..10.
 */
export function smoothSkin(canvas: HTMLCanvasElement, strength: number): void {
  if (strength <= 0) return
  const w = canvas.width
  const h = canvas.height
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!
  const orig = ctx.getImageData(0, 0, w, h)
  const blurC = document.createElement('canvas')
  blurC.width = w
  blurC.height = h
  const bctx = blurC.getContext('2d', { willReadFrequently: true })!
  const radius = Math.max(2, Math.round((Math.min(w, h) / 220) * (0.6 + strength / 10)))
  bctx.filter = `blur(${radius}px)`
  bctx.drawImage(canvas, 0, 0)
  const blur = bctx.getImageData(0, 0, w, h).data
  const o = orig.data
  const amount = Math.min(1, strength / 10) * 0.9
  const sigma2 = 2 * 14 * 14
  for (let i = 0; i < o.length; i += 4) {
    const r = o[i]
    const g = o[i + 1]
    const b = o[i + 2]
    // Màu da theo YCbCr, biên mềm.
    const cb = 128 - 0.168736 * r - 0.331264 * g + 0.5 * b
    const cr = 128 + 0.5 * r - 0.418688 * g - 0.081312 * b
    const skin = soft(cb, 77, 127, 8) * soft(cr, 133, 175, 8)
    if (skin <= 0) continue
    const d = Math.abs(r - blur[i]) + Math.abs(g - blur[i + 1]) + Math.abs(b - blur[i + 2])
    const a = amount * skin * Math.exp(-(d * d) / (3 * sigma2))
    o[i] = r + (blur[i] - r) * a
    o[i + 1] = g + (blur[i + 1] - g) * a
    o[i + 2] = b + (blur[i + 2] - b) * a
  }
  ctx.putImageData(orig, 0, 0)
}

function soft(v: number, lo: number, hi: number, edge: number): number {
  if (v < lo - edge || v > hi + edge) return 0
  if (v < lo) return (v - (lo - edge)) / edge
  if (v > hi) return (hi + edge - v) / edge
  return 1
}
