import { useEffect, useState } from 'react'
import { gridSlots, validateSlots } from '@shared/layout'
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

export default function TemplateEditor({ value, event, onSave, onCancel }: Props): React.JSX.Element {
  const [t, setT] = useState<Template>(value)
  const [printers, setPrinters] = useState<string[]>([])
  const [platform, setPlatform] = useState('')
  const [pageSizes, setPageSizes] = useState<{ value: string; label: string; isDefault: boolean }[]>([])
  const [err, setErr] = useState<string | null>(null)
  useEffect(() => {
    void window.ronbooth.printer.list().then((l) => setPrinters(l.map((p) => p.name)))
    void window.ronbooth.app.platform().then(setPlatform)
  }, [])
  useEffect(() => {
    if (platform === 'darwin') void window.ronbooth.printer.pageSizes(t.printerName).then(setPageSizes)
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
            </select>
          </label>
          {t.paper === '4x6' && (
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
                if (p) set('overlayPath', p)
              }}
            >
              Chọn ảnh…
            </button>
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
        {platform === 'darwin' && (
          <label>
            Khổ giấy của driver (Mac). Với DNP, chọn khổ 4x6 có "div2" để máy cắt đôi dải 2x6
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
