import { useEffect, useRef, useState } from 'react'
import { designSize, DPI, printSize, QR_MM, qrHitsPhoto, qrRect } from '@shared/layout'
import type { PrintQr, Settings, Template } from '@shared/types'
import { drawQr, SAMPLE_QR } from '../lib/print-qr'

interface Props {
  qr: PrintQr
  template: Template
  onChange: (qr: PrintQr) => void
}

const clamp = (v: number, min: number, max: number): number => Math.min(max, Math.max(min, v))

/** Mã QR mẫu đặt trên hình xem trước: kéo để dời, kéo ô vuông ở góc để đổi cỡ. Dải 2x6 hiện mã ở cả hai dải. */
export default function QrPlacer({ qr, template: t, onChange }: Props): React.JSX.Element {
  const canvas = useRef<HTMLCanvasElement>(null)
  const drag = useRef<{ x: number; y: number; from: PrintQr; size: boolean; pxPerDesign: number } | null>(null)
  const design = designSize(t.paper, t.orientation)
  const page = printSize(t.paper, t.orientation)
  const r = qrRect(qr, t.paper, t.orientation)

  const [sample, setSample] = useState('')
  useEffect(() => {
    const c = canvas.current!
    drawQr(c.getContext('2d')!, SAMPLE_QR, { x: 0, y: 0, w: c.width, h: c.height }, 1)
    setSample(c.toDataURL())
  }, [])

  const box = (ox: number): React.CSSProperties => ({
    left: `${((r.x + ox) / page.width) * 100}%`,
    top: `${(r.y / page.height) * 100}%`,
    width: `${(r.w / page.width) * 100}%`,
    height: `${(r.h / page.height) * 100}%`
  })

  const down = (e: React.PointerEvent<HTMLDivElement>): void => {
    e.preventDefault()
    e.currentTarget.setPointerCapture(e.pointerId)
    drag.current = {
      x: e.clientX,
      y: e.clientY,
      from: { x: r.x / design.width, y: r.y / design.height, mm: clamp(qr.mm, QR_MM.min, QR_MM.max) },
      size: (e.target as HTMLElement).tagName === 'I',
      pxPerDesign: e.currentTarget.getBoundingClientRect().width / r.w
    }
  }
  const move = (e: React.PointerEvent): void => {
    const d = drag.current
    if (!d) return
    const dx = (e.clientX - d.x) / d.pxPerDesign
    const dy = (e.clientY - d.y) / d.pxPerDesign
    if (d.size) {
      // Kéo góc thì góc đối diện đứng yên, nên không phóng quá mép tờ ảnh.
      const room = (Math.min(design.width - r.x, design.height - r.y) / DPI) * 25.4
      const mm = d.from.mm + (Math.max(dx, dy) / DPI) * 25.4
      return onChange({ ...d.from, mm: Math.round(clamp(mm, QR_MM.min, Math.max(QR_MM.min, Math.min(QR_MM.max, room))) * 2) / 2 })
    }
    onChange({
      ...d.from,
      x: clamp(d.from.x + dx / design.width, 0, 1 - r.w / design.width),
      y: clamp(d.from.y + dy / design.height, 0, 1 - r.h / design.height)
    })
  }
  const up = (): void => {
    drag.current = null
  }

  return (
    <>
      <div className="qr-box" style={box(0)} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
        <canvas ref={canvas} width={222} height={222} />
        <i />
      </div>
      {t.paper === '2x6' && sample && <img className="qr-ghost" src={sample} alt="" style={box(design.width)} />}
    </>
  )
}

/** Cỡ mã, và các điều cần biết trước khi in: đè lên ảnh, quá nhỏ, booth chưa có trang web. */
export function QrFields({ qr, template, onChange }: Props): React.JSX.Element {
  const [share, setShare] = useState<Settings['share'] | null>(null)
  const [signedIn, setSignedIn] = useState(true)
  useEffect(() => {
    void window.ronbooth.settings.get().then((s) => setShare(s.share))
    void window.ronbooth.share.webStatus().then((s) => setSignedIn(s.signedIn))
  }, [])
  const web = share?.enabled && share.qrSource === 'web'
  const days = share?.webKeepDays ?? 0
  return (
    <>
      <label>
        Cỡ mã: {qr.mm} mm. Kéo mã trên hình bên phải để dời, kéo ô vuông ở góc mã để đổi cỡ
        <input type="range" min={QR_MM.min} max={QR_MM.max} step={0.5} value={qr.mm} onChange={(e) => onChange({ ...qr, mm: Number(e.target.value) })} />
      </label>
      {qr.mm < 14 && <p className="warn">Mã nhỏ hơn 14 mm, một số điện thoại cũ có thể khó quét.</p>}
      {qrHitsPhoto(qr, template) && <p className="warn">Mã đang đè lên ô ảnh, có thể che khách.</p>}
      {share && !web && <p className="warn">Mã chỉ được in khi mã QR mở tới Trang web tải ảnh. Hãy chọn ở tab Chia sẻ.</p>}
      {web && !signedIn && <p className="warn">Booth chưa đăng nhập ở tab Bản quyền nên chưa in được mã.</p>}
      {web && days > 0 && <p className="hint">Ảnh trên web được giữ {days} ngày, sau đó mã đã in không mở được nữa. Đổi ở tab Chia sẻ.</p>}
    </>
  )
}
