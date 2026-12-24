import { useEffect, useRef, useState } from 'react'
import { paperInches } from '@shared/layout'
import { ADJUST_LIMITS, NO_ADJUST, adjustPixels, cleanAdjust, isAdjusted, type PrintAdjust } from '@shared/print-adjust'
import type { PaperKind, Template } from '@shared/types'
import { composePrint, loadImage } from '../lib/compose'

const FIELDS: { key: keyof PrintAdjust; label: string; unit: string }[] = [
  { key: 'scale', label: 'Phóng to / thu nhỏ khung', unit: '%' },
  { key: 'x', label: 'Dời ngang (âm: trái, dương: phải)', unit: ' mm' },
  { key: 'y', label: 'Dời dọc (âm: lên, dương: xuống)', unit: ' mm' },
  { key: 'gap', label: 'Tách hai dải ra khỏi đường cắt', unit: ' mm' }
]

/** Căn chỉnh khi in cho một khổ khung: kéo thanh trượt, xem trước trên khung thật rồi in thử. */
export function PrintAdjustBox({
  paper,
  value,
  onChange,
  onTest
}: {
  paper: PaperKind
  value?: PrintAdjust
  onChange: (v: PrintAdjust | undefined) => Promise<void>
  onTest: (image: string) => Promise<void>
}): React.JSX.Element {
  const [draft, setDraft] = useState(() => cleanAdjust(value))
  const [templates, setTemplates] = useState<Template[]>([])
  const [tplId, setTplId] = useState('')
  const [base, setBase] = useState<ImageData | null>(null)
  const [busy, setBusy] = useState(false)
  const canvas = useRef<HTMLCanvasElement>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const save = useRef(onChange)
  save.current = onChange
  const strip = paper === '2x6'
  const tpl = templates.find((t) => t.id === tplId) ?? templates[0]

  useEffect(() => {
    void window.ronbooth.templates.list().then((l) => setTemplates(l.filter((t) => t.paper === paper)))
  }, [paper])

  useEffect(() => {
    if (!tpl) return
    let alive = true
    void composePrint(tpl, tpl.slots.map(() => null), null, { scale: 0.25 })
      .then(loadImage)
      .then((img) => {
        if (!alive) return
        const c = document.createElement('canvas')
        c.width = img.naturalWidth
        c.height = img.naturalHeight
        const g = c.getContext('2d')!
        g.drawImage(img, 0, 0)
        setBase(g.getImageData(0, 0, c.width, c.height))
      })
      .catch(() => alive && setBase(null))
    return () => {
      alive = false
    }
  }, [tpl])

  useEffect(() => {
    const c = canvas.current
    if (!c || !base) return
    c.width = base.width
    c.height = base.height
    const g = c.getContext('2d')!
    const out = g.createImageData(base.width, base.height)
    out.data.set(adjustPixels(base.data, base.width, base.height, strip ? 2 : 1, draft, Math.min(base.width, base.height) / paperInches(paper)[0] / 25.4))
    g.putImageData(out, 0, 0)
    if (!strip) return
    g.strokeStyle = '#ff2d2d'
    g.setLineDash([8, 6])
    g.beginPath()
    g.moveTo(c.width / 2, 0)
    g.lineTo(c.width / 2, c.height)
    g.stroke()
  }, [base, draft, strip, paper])

  const flush = async (): Promise<void> => {
    if (!timer.current) return
    clearTimeout(timer.current)
    timer.current = null
    await save.current(isAdjusted(latest.current) ? latest.current : undefined)
  }
  const latest = useRef(draft)
  // Rời trang khi chưa kịp lưu thì lưu luôn.
  useEffect(() => () => void flush(), [])
  const change = (next: PrintAdjust): void => {
    latest.current = next
    setDraft(next)
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(() => void flush(), 400)
  }

  return (
    <details className="print-adjust">
      <summary>Căn chỉnh khi in{isAdjusted(draft) ? ' (đang bật)' : ''}</summary>
      {FIELDS.filter((f) => strip || f.key !== 'gap').map(({ key, label, unit }) => (
        <label key={key}>
          {label}: {draft[key]}
          {unit}
          <input type="range" {...ADJUST_LIMITS[key]} value={draft[key]} onChange={(e) => change({ ...draft, [key]: Number(e.target.value) })} />
        </label>
      ))}
      {templates.length > 1 && (
        <label>
          Xem trước với khung
          <select value={tpl?.id ?? ''} onChange={(e) => setTplId(e.target.value)}>
            {templates.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
        </label>
      )}
      {tpl ? <canvas ref={canvas} /> : <p className="hint">Chưa có khung nào khổ này để xem trước.</p>}
      <p className="hint">
        {strip && 'Đường đỏ là chỗ dao cắt. '}
        Viền bị cắt sát thì thu nhỏ khung (thử 96%). Chỉ tờ in thay đổi, ảnh trong album và mã QR giữ nguyên. Áp cho mọi khung khổ này, cả khi in lại.
      </p>
      <div className="row">
        <button
          disabled={!tpl || busy}
          onClick={async () => {
            setBusy(true)
            try {
              await flush()
              await onTest(await composePrint(tpl!, tpl!.slots.map(() => null), null))
            } finally {
              setBusy(false)
            }
          }}
        >
          In thử khung này
        </button>
        <button className="ghost" disabled={!isAdjusted(draft)} onClick={() => change({ ...NO_ADJUST })}>
          Về mặc định
        </button>
      </div>
    </details>
  )
}
