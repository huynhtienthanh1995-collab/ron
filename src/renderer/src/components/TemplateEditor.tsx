import { useEffect, useState } from 'react'
import { detectSlots, guessPaper } from '@shared/detect'
import { gridSlots, paperLabel, validateSlots } from '@shared/layout'
import type { BoothEvent, Slot, Template } from '@shared/types'
import TemplateThumb from './TemplateThumb'

interface Props {
  value: Template
  event: BoothEvent | null
  onSave: (t: Template) => Promise<void>
  onCancel: () => void
}

const PRESETS: { label: string; cols: number; rows: number }[] = [
  { label: '1 ảnh', cols: 1, rows: 1 },
  { label: '2 ảnh dọc', cols: 1, rows: 2 },
  { label: '3 ảnh dọc', cols: 1, rows: 3 },
  { label: '4 ảnh dọc', cols: 1, rows: 4 },
  { label: 'Lưới 2x2', cols: 2, rows: 2 },
  { label: 'Lưới 2x3', cols: 2, rows: 3 }
]

const pct = (v: number): number => Math.round(v * 1000) / 10

/** Đọc ảnh khung, thu nhỏ còn khoảng 1000 px rồi dò các vùng trong suốt làm ô ảnh. */
async function analyzeOverlay(path: string): Promise<{ slots: Slot[]; width: number; height: number } | null> {
  const src = await window.ronbooth.templates.readOverlay(path)
  if (!src) return null
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const i = new Image()
    i.onload = () => resolve(i)
    i.onerror = () => reject(new Error('Không đọc được ảnh khung'))
    i.src = src
  })
  const k = Math.min(1, 1000 / Math.max(img.naturalWidth, img.naturalHeight))
  const w = Math.max(1, Math.round(img.naturalWidth * k))
  const h = Math.max(1, Math.round(img.naturalHeight * k))
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  const ctx = c.getContext('2d')!
  ctx.drawImage(img, 0, 0, w, h)
  const data = ctx.getImageData(0, 0, w, h).data
  const alpha = new Uint8Array(w * h)
  for (let i = 0; i < w * h; i++) alpha[i] = data[i * 4 + 3]
  return { slots: detectSlots(alpha, w, h), width: img.naturalWidth, height: img.naturalHeight }
}

export default function TemplateEditor({ value, event, onSave, onCancel }: Props): React.JSX.Element {
  const [t, setT] = useState<Template>(value)
  const [printers, setPrinters] = useState<string[]>([])
  const [platform, setPlatform] = useState('')
  const [pageSizes, setPageSizes] = useState<{ value: string; label: string; isDefault: boolean }[]>([])
  const [err, setErr] = useState<string | null>(null)
  const [note, setNote] = useState<string | null>(null)

  // Dò ô ảnh và khổ in từ ảnh khung, áp vào khung đang sửa.
  const autoFit = async (base: Template, overlayPath: string): Promise<void> => {
    setErr(null)
    try {
      const r = await analyzeOverlay(overlayPath)
      if (!r) return setT({ ...base, overlayPath })
      const paper = guessPaper(r.width, r.height)
      const next: Template = { ...base, overlayPath, ...(paper ?? {}) }
      if (r.slots.length > 0) next.slots = r.slots
      setT(next)
      const parts = [
        r.slots.length > 0 ? `Đã tự đặt ${r.slots.length} ô ảnh theo chỗ trong suốt của khung` : 'Không thấy chỗ trong suốt nào trong ảnh khung, giữ nguyên các ô cũ',
        paper ? `khổ ${paperLabel(paper.paper, paper.orientation)}` : `ảnh ${r.width}x${r.height} không đúng tỉ lệ khổ in nào, giữ khổ cũ`
      ]
      setNote(parts.join(', ') + '. Xem hình bên phải, chỉnh tay nếu cần.')
    } catch (e) {
      setT({ ...base, overlayPath })
      setErr((e as Error).message)
    }
  }
  useEffect(() => {
    void window.ronbooth.printer.list().then((l) => setPrinters(l.map((p) => p.name)))
    void window.ronbooth.app.platform().then(setPlatform)
  }, [])
  useEffect(() => {
    if (platform === 'darwin' || platform === 'win32') void window.ronbooth.printer.pageSizes(t.printerName).then(setPageSizes)
  }, [platform, t.printerName])

  const set = <K extends keyof Template>(k: K, v: Template[K]): void => setT({ ...t, [k]: v })
  const setSlot = (i: number, k: keyof Slot, v: number): void =>
    set(
      'slots',
      t.slots.map((s, j) => (j === i ? { ...s, [k]: v / 100 } : s))
    )

  return (
    <div className="panel editor">
      <div className="editor-form">
        <h2>Sửa khung</h2>
        <label>
          Tên khung
          <input value={t.name} onChange={(e) => set('name', e.target.value)} />
        </label>
        <div className="row">
          <label>
            Khổ in
            <select value={t.paper} onChange={(e) => setT({ ...t, paper: e.target.value as Template['paper'], orientation: 'portrait' })}>
              <option value="4x6">4x6 (10x15 cm)</option>
              <option value="2x6">Dải 2x6 (in đôi, cắt giữa)</option>
              <option value="5x7">5x7 (13x18 cm)</option>
              <option value="6x8">6x8 (15x20 cm)</option>
            </select>
          </label>
          {t.paper !== '2x6' && (
            <label>
              Hướng
              <select value={t.orientation} onChange={(e) => set('orientation', e.target.value as Template['orientation'])}>
                <option value="portrait">Dọc</option>
                <option value="landscape">Ngang</option>
              </select>
            </label>
          )}
          <label>
            Màu nền
            <input type="color" value={t.background} onChange={(e) => set('background', e.target.value)} />
          </label>
        </div>
        <label>
          Ảnh khung phủ trên (PNG trong suốt, đúng tỉ lệ khổ in)
          <div className="row">
            <button
              onClick={async () => {
                const p = await window.ronbooth.templates.pickOverlay()
                if (p) await autoFit(t, p)
              }}
            >
              Chọn ảnh…
            </button>
            {t.overlayPath && (
              <button onClick={() => void autoFit(t, t.overlayPath!)}>Tự dò lại ô ảnh</button>
            )}
            {t.overlayPath && (
              <button className="ghost" onClick={() => set('overlayPath', undefined)}>
                Bỏ ảnh khung
              </button>
            )}
          </div>
        </label>
        <label className="check">
          <input type="checkbox" checked={t.showCaption} onChange={(e) => set('showCaption', e.target.checked)} />
          Ghi tên sự kiện và ngày ở chân khung (khi không có ảnh khung)
        </label>
        <label>
          Máy in riêng cho khung này
          <select value={t.printerName ?? ''} onChange={(e) => set('printerName', e.target.value || undefined)}>
            <option value="">Dùng máy in chung</option>
            {printers.map((p) => (
              <option key={p}>{p}</option>
            ))}
          </select>
        </label>
        {(platform === 'darwin' || platform === 'win32') && (
          <label>
            {platform === 'darwin'
              ? 'Khổ giấy của driver (Mac). Với DNP, chọn khổ 4x6 có "div2" để máy cắt đôi dải 2x6'
              : 'Khổ giấy của driver. Để mặc định thì app tự chọn khổ đúng cỡ khung'}
            <select value={t.cupsPageSize ?? ''} onChange={(e) => set('cupsPageSize', e.target.value || undefined)}>
              <option value="">Mặc định của driver</option>
              {pageSizes.map((p) => (
                <option key={p.value} value={p.value}>
                  {p.label}
                  {p.isDefault ? ' (mặc định)' : ''}
                </option>
              ))}
            </select>
          </label>
        )}

        {note && <p className="hint">{note}</p>}
        <h3>Bố cục ô ảnh</h3>
        <div className="row wrap">
          {PRESETS.map((p) => (
            <button key={p.label} onClick={() => set('slots', gridSlots(p.cols, p.rows))}>
              {p.label}
            </button>
          ))}
        </div>
        <table className="slots">
          <thead>
            <tr>
              <th>Ô</th>
              <th>Trái %</th>
              <th>Trên %</th>
              <th>Rộng %</th>
              <th>Cao %</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {t.slots.map((s, i) => (
              <tr key={i}>
                <td>{i + 1}</td>
                {(['x', 'y', 'w', 'h'] as const).map((k) => (
                  <td key={k}>
                    <input type="number" step={0.5} value={pct(s[k])} onChange={(e) => setSlot(i, k, Number(e.target.value))} />
                  </td>
                ))}
                <td>
                  <button className="ghost" onClick={() => set('slots', t.slots.filter((_, j) => j !== i))}>
                    ✕
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <button onClick={() => set('slots', [...t.slots, { x: 0.1, y: 0.1, w: 0.4, h: 0.3 }])}>+ Thêm ô</button>

        {err && <p className="err">{err}</p>}
        <div className="row">
          <button
            className="primary"
            onClick={async () => {
              const e = validateSlots(t.slots)
              if (e) return setErr(e)
              try {
                await onSave(t)
              } catch (x) {
                setErr((x as Error).message)
              }
            }}
          >
            Lưu khung
          </button>
          <button className="ghost" onClick={onCancel}>
            Huỷ
          </button>
        </div>
      </div>
      <div className="editor-preview">
        <TemplateThumb template={t} event={event} scale={0.4} />
        <small>Xem trước tờ in{t.paper === '2x6' ? ' (2 dải, cắt ở giữa)' : ''}</small>
      </div>
    </div>
  )
}
