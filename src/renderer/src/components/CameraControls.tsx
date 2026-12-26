import { useEffect, useState } from 'react'
import { PROP_LABELS, type CameraProp } from '@shared/camera-props'

import { friendlyError as clean } from '../lib/errors'

/** Chỉnh ISO, khẩu độ, tốc độ, bù sáng, cân bằng trắng của máy ảnh rời ngay trong app. */
export function CameraControls({ driver }: { driver: string }): React.JSX.Element {
  const [props, setProps] = useState<CameraProp[] | null>(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const load = async (): Promise<void> => {
    setBusy(true)
    setErr(null)
    try {
      setProps(await window.ronbooth.camera.props())
    } catch (e) {
      setErr(clean(e))
    }
    setBusy(false)
  }
  useEffect(() => {
    setProps(null)
  }, [driver])
  const change = async (p: CameraProp, value: string): Promise<void> => {
    setBusy(true)
    setErr(null)
    try {
      setProps(await window.ronbooth.camera.setProp(p.key, value))
    } catch (e) {
      setErr(clean(e))
      void load()
    }
    setBusy(false)
  }
  const mode = props?.find((p) => p.key === 'mode')
  const wb = props?.find((p) => p.key === 'wb')
  // Chỉ hiện ô Kelvin khi cân bằng trắng đang là "Nhiệt độ màu".
  const shown = props?.filter((p) => p.key !== 'mode' && (p.key !== 'kelvin' || /nhiệt độ màu|color ?temp|kelvin/i.test(wb?.label ?? '')))
  return (
    <div className="cam-controls">
      <div className="row">
        <h3>Thông số chụp</h3>
        <button className="ghost" disabled={busy} onClick={() => void load()}>
          {busy ? 'Đang đọc…' : props ? 'Đọc lại từ máy' : 'Đọc thông số từ máy ảnh'}
        </button>
      </div>
      {err && <p className="license-err">{err}</p>}
      {props && props.length === 0 && <p className="hint">Máy ảnh này không cho đọc thông số qua USB.</p>}
      {props && props.length > 0 && (
        <>
          <div className="cam-grid">
            {shown!.map((p) => (
                <label key={p.key}>
                  {PROP_LABELS[p.key]}
                  {p.writable ? (
                    <select disabled={busy} value={p.value} onChange={(e) => void change(p, e.target.value)}>
                      {!p.options.some((o) => o.value === p.value) && <option value={p.value}>{p.label}</option>}
                      {p.options.map((o) => (
                        <option key={o.value} value={o.value}>
                          {o.label}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <div className="cam-readonly">{p.label}</div>
                  )}
                </label>
              ))}
          </div>
          <p className="hint">
            {mode ? `Máy đang ở chế độ ${mode.label}. ` : ''}
 {mode && !/^(M|Manual)$/i.test(mode.label) && 'Muốn chỉnh được cả khẩu độ và tốc độ, xoay nút chế độ trên máy sang M. '}
            Chọn Cân bằng trắng là &quot;Nhiệt độ màu&quot; để chỉnh số K bằng tay. Máy không có mục đó thì chọn Nắng, Bóng râm...
            rồi chỉnh thêm ở ô Ấm / lạnh. Thông số lưu trong máy ảnh, tắt mở app vẫn giữ.
          </p>
        </>
      )}
    </div>
  )
}
