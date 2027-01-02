import type { Rect } from '@shared/layout'
import { faceBox, hexRgb, makeupAmounts, spareTeeth, tintPixels, type Face, type Point } from '@shared/makeup'
import type { Tone } from '@shared/tone'

/**
 * Tô son và má hồng lên ảnh đã cắt vào ô. `crop` là phần ảnh gốc nằm trong ô, `natW`/`natH` là cỡ ảnh gốc.
 */
export function paintMakeup(canvas: HTMLCanvasElement, tone: Tone, crop: Rect, natW: number, natH: number): void {
  const { lips, blush, shade } = makeupAmounts(tone)
  const toCanvas = ([x, y]: Point): Point => [((x * natW - crop.x) * canvas.width) / crop.w, ((y * natH - crop.y) * canvas.height) / crop.h]
  for (const f of tone.faces ?? []) {
    if (f.off) continue
    const face: Face = { oval: f.oval.map(toCanvas), lips: f.lips.map(toCanvas), mouth: f.mouth.map(toCanvas), cheeks: [toCanvas(f.cheeks[0]), toCanvas(f.cheeks[1])] }
    const b = faceBox(face)
    const x0 = Math.max(0, Math.floor(b.x))
    const y0 = Math.max(0, Math.floor(b.y))
    const w = Math.min(canvas.width, Math.ceil(b.x + b.w)) - x0
    const h = Math.min(canvas.height, Math.ceil(b.y + b.h)) - y0
    if (w <= 0 || h <= 0) continue
    // Mặt quay nghiêng thì bề ngang hẹp lại, lấy thêm theo bề cao để má hồng không teo mất.
    const size = Math.max(b.w, b.h * 0.7)
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!
    const px = ctx.getImageData(x0, y0, w, h)
    if (blush > 0) tintPixels(px.data, cheekMask(face, x0, y0, w, h, size), hexRgb(shade.blush), blush, 0.97)
    if (lips > 0) {
      const mask = lipMask(face, x0, y0, w, h, size)
      spareTeeth(px.data, mask, mouthEdge(face, x0, y0, w, h, size))
      tintPixels(px.data, mask, hexRgb(shade.lip), lips, shade.depth)
    }
    ctx.putImageData(px, x0, y0)
  }
}

function layer(w: number, h: number): CanvasRenderingContext2D {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  return c.getContext('2d', { willReadFrequently: true })!
}

function fill(ctx: CanvasRenderingContext2D, pts: Point[], x0: number, y0: number): void {
  ctx.beginPath()
  pts.forEach(([x, y], i) => (i ? ctx.lineTo(x - x0, y - y0) : ctx.moveTo(x - x0, y - y0)))
  ctx.closePath()
  ctx.fill()
}

/** Môi trừ khoảng miệng hở, viền mềm. */
function lipMask(f: Face, x0: number, y0: number, w: number, h: number, size: number): Uint8ClampedArray {
  const sharp = layer(w, h)
  fill(sharp, f.lips, x0, y0)
  sharp.globalCompositeOperation = 'destination-out'
  fill(sharp, f.mouth, x0, y0)
  const soft = layer(w, h)
  soft.filter = `blur(${Math.max(0.5, size * 0.008)}px)`
  soft.drawImage(sharp.canvas, 0, 0)
  return soft.getImageData(0, 0, w, h).data
}

/** Khoảng miệng nới ra một chút, là nơi son có thể lem lên răng. */
function mouthEdge(f: Face, x0: number, y0: number, w: number, h: number, size: number): Uint8ClampedArray {
  const ctx = layer(w, h)
  ctx.filter = `blur(${Math.max(0.5, size * 0.005)}px)`
  ctx.lineJoin = 'round'
  ctx.lineWidth = size * 0.03
  fill(ctx, f.mouth, x0, y0)
  ctx.stroke()
  return ctx.getImageData(0, 0, w, h).data
}

/** Hai quầng tròn mờ dần ở gò má, không lem ra ngoài khuôn mặt. */
function cheekMask(f: Face, x0: number, y0: number, w: number, h: number, size: number): Uint8ClampedArray {
  const ctx = layer(w, h)
  const r = size * 0.24
  for (const [x, y] of f.cheeks) {
    const g = ctx.createRadialGradient(x - x0, y - y0, 0, x - x0, y - y0, r)
    g.addColorStop(0, 'rgba(0,0,0,1)')
    g.addColorStop(0.35, 'rgba(0,0,0,0.72)')
    g.addColorStop(0.7, 'rgba(0,0,0,0.2)')
    g.addColorStop(1, 'rgba(0,0,0,0)')
    ctx.fillStyle = g
    ctx.fillRect(0, 0, w, h)
  }
  const oval = layer(w, h)
  oval.filter = `blur(${Math.max(0.5, size * 0.03)}px)`
  fill(oval, f.oval, x0, y0)
  ctx.globalCompositeOperation = 'destination-in'
  ctx.drawImage(oval.canvas, 0, 0)
  return ctx.getImageData(0, 0, w, h).data
}
