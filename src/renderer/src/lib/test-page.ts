import { paperOf } from '@shared/layout'

/** Vẽ tờ in thử (khung viền + chữ), dải 2x6 thì vẽ 2 dải cạnh nhau để xem dao cắt. */
export function testPage([iw, ih]: [number, number], strip: boolean): string {
  const c = document.createElement('canvas')
  c.width = Math.round(iw * 300)
  c.height = Math.round(ih * 300)
  const g = c.getContext('2d')!
  g.fillStyle = '#fff'
  g.fillRect(0, 0, c.width, c.height)
  g.strokeStyle = '#000'
  g.fillStyle = '#000'
  g.lineWidth = 24
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  const cols = strip ? 2 : 1
  const w = c.width / cols
  for (let i = 0; i < cols; i++) {
    g.strokeRect(i * w + 12, 12, w - 24, c.height - 24)
    g.save()
    g.translate(i * w + w / 2, c.height / 2)
    if (strip) g.rotate(Math.PI / 2)
    g.font = 'bold 90px sans-serif'
    g.fillText(strip ? `Dải ${i + 1} - in thử cắt đôi` : `RonBooth - in thử ${paperOf([iw, ih])}`, 0, 0)
    g.restore()
  }
  return c.toDataURL('image/jpeg', 0.92)
}
