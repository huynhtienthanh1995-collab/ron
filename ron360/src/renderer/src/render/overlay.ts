import type { EventConfig } from '@shared/types'

const SCRIPT = '"Great Vibes"'
const SANS = '"Be Vietnam Pro"'

/** Thu cỡ chữ cho vừa bề ngang, để tên sự kiện dài không tràn khung. */
function fit(g: CanvasRenderingContext2D, text: string, font: (px: number) => string, px: number, width: number): number {
  g.font = font(px)
  const w = g.measureText(text).width
  const size = w > width ? Math.floor((px * width) / w) : px
  g.font = font(size)
  return size
}

export async function drawOverlay(
  ev: Pick<EventConfig, 'title' | 'subtitle' | 'frame'>, W: number, H: number, framePng?: Uint8Array, logo?: Uint8Array
): Promise<HTMLCanvasElement> {
  await Promise.all([document.fonts.load(`80px ${SCRIPT}`, 'Tiệc cưới ă'), document.fonts.load(`600 40px ${SANS}`, 'Tiệc cưới ă'), document.fonts.load(`700 40px ${SANS}`, 'Tiệc cưới ă')])
  const c = document.createElement('canvas')
  c.width = W
  c.height = H
  const g = c.getContext('2d')!
  const bitmap = (b: Uint8Array): Promise<ImageBitmap> => createImageBitmap(new Blob([new Uint8Array(b)]))

  if (framePng) {
    const b = await bitmap(framePng).catch(() => {
      throw new Error('Không đọc được ảnh khung PNG của sự kiện.')
    })
    g.drawImage(b, 0, 0, W, H)
  } else if (ev.frame !== 'none') {
    const title = ev.title.trim()
    const sub = ev.subtitle.trim()
    if (title || sub) {
      const k = g.createLinearGradient(0, H * 0.76, 0, H)
      k.addColorStop(0, 'rgba(0,0,0,0)')
      k.addColorStop(1, 'rgba(0,0,0,.72)')
      g.fillStyle = k
      g.fillRect(0, H * 0.76, W, H * 0.24)
    }
    g.textAlign = 'center'
    g.fillStyle = '#fff'
    g.shadowColor = 'rgba(0,0,0,.45)'
    g.shadowBlur = 14
    if (ev.frame === 'classic') {
      fit(g, title, (px) => `${px}px ${SCRIPT}`, 128, W - 200)
      g.fillText(title, W / 2, H - (sub ? 178 : 130))
      if (sub) {
        fit(g, sub, (px) => `600 ${px}px ${SANS}`, 38, W - 420)
        const w = g.measureText(sub).width / 2 + 34
        g.fillText(sub, W / 2, H - 98)
        g.fillRect(W / 2 - w - 120, H - 112, 120, 2)
        g.fillRect(W / 2 + w, H - 112, 120, 2)
      }
      g.shadowBlur = 0
      border(g, W, H)
    } else {
      fit(g, title, (px) => `700 ${px}px ${SANS}`, 72, W - 140)
      g.fillText(title, W / 2, H - (sub ? 150 : 100))
      if (sub) {
        fit(g, sub, (px) => `600 ${px}px ${SANS}`, 40, W - 140)
        g.fillText(sub, W / 2, H - 84)
      }
    }
  }
  g.shadowBlur = 0
  if (logo) {
    const b = await bitmap(logo).catch(() => {
      throw new Error('Không đọc được logo PNG của sự kiện.')
    })
    const s = Math.min(420 / b.width, 170 / b.height)
    g.drawImage(b, (W - b.width * s) / 2, 84, b.width * s, b.height * s)
  }
  return c
}

/** Viền đôi mảnh, bốn góc uốn cong. */
function border(g: CanvasRenderingContext2D, W: number, H: number): void {
  g.strokeStyle = 'rgba(255,255,255,.92)'
  const m = 34
  const n = 92
  g.lineWidth = 3
  g.beginPath()
  g.moveTo(m + n, m); g.lineTo(W - m - n, m)
  g.moveTo(m + n, H - m); g.lineTo(W - m - n, H - m)
  g.moveTo(m, m + n); g.lineTo(m, H - m - n)
  g.moveTo(W - m, m + n); g.lineTo(W - m, H - m - n)
  g.stroke()
  for (const [x, y, sx, sy] of [[m, m, 1, 1], [W - m, m, -1, 1], [m, H - m, 1, -1], [W - m, H - m, -1, -1]]) {
    g.save()
    g.translate(x, y)
    g.scale(sx, sy)
    g.lineWidth = 3
    g.beginPath()
    g.moveTo(n, 0); g.bezierCurveTo(n - 6, 44, 44, n - 6, 0, n)
    g.moveTo(n, 0); g.bezierCurveTo(54, -4, 26, 8, 34, 32); g.bezierCurveTo(40, 46, 58, 38, 50, 26)
    g.moveTo(0, n); g.bezierCurveTo(-4, 54, 8, 26, 32, 34); g.bezierCurveTo(46, 40, 38, 58, 26, 50)
    g.stroke()
    g.fillStyle = '#fff'
    g.beginPath()
    g.arc(12, 12, 5, 0, 7)
    g.fill()
    g.restore()
  }
}
