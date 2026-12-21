import { useEffect, useState } from 'react'
import type { UpdateStatus } from '@shared/types'

const mb = (n?: number): string => (n ? `${Math.round(n / 1e6)} MB` : '')

/** Phần "Cập nhật" trong Admin: xem bản mới, bấm cài. */
export function UpdateSection(): React.JSX.Element {
  const [st, setSt] = useState<UpdateStatus | null>(null)
  const busy = st?.state === 'downloading' || st?.state === 'installing'
  useEffect(() => {
    void window.ronbooth.update.status().then((s) => (s.state === 'idle' ? window.ronbooth.update.check() : s)).then(setSt)
  }, [])
  useEffect(() => {
    if (!busy) return
    const t = setInterval(() => void window.ronbooth.update.status().then(setSt), 500)
    return () => clearInterval(t)
  }, [busy])
  if (!st) return <div />
  return (
    <div className="update-box">
      <h3>Cập nhật</h3>
      <p>
        Phiên bản đang dùng: <b>{st.current}</b>
      </p>
      {st.state === 'none' && <p className="hint">Đang dùng bản mới nhất.</p>}
      {st.state === 'error' && <p className="license-err">{st.error}</p>}
      {(st.state === 'available' || busy) && (
        <>
          <p>
            Có bản mới <b>{st.latest}</b> {st.size ? `(${mb(st.size)})` : ''}
          </p>
          {st.notes && <pre className="update-notes">{st.notes}</pre>}
          {st.error && <p className="license-err">{st.error}</p>}
          {st.state === 'downloading' && <progress max={1} value={st.progress ?? 0} />}
          {st.state === 'installing' && <p>Đang cài, app sẽ tự mở lại…</p>}
          {st.canInstall ? (
            <button disabled={busy} onClick={() => void window.ronbooth.update.install().then(setSt)}>
              {st.state === 'downloading' ? `Đang tải ${Math.round((st.progress ?? 0) * 100)}%` : 'Cập nhật ngay'}
            </button>
          ) : (
            <p className="hint">Bản đang chạy thử (không phải app đã cài) nên không tự cập nhật được.</p>
          )}
        </>
      )}
      {!busy && (
        <button className="ghost" onClick={() => void window.ronbooth.update.check().then(setSt)}>
          Kiểm tra bản mới
        </button>
      )}
    </div>
  )
}

/** Dòng nhỏ dưới menu Admin khi có bản mới. */
export function UpdateBadge({ onOpen }: { onOpen: () => void }): React.JSX.Element | null {
  const [st, setSt] = useState<UpdateStatus | null>(null)
  useEffect(() => {
    void window.ronbooth.update.status().then(setSt)
  }, [])
  if (st?.state !== 'available') return null
  return (
    <button className="update-badge" onClick={onOpen}>
      Có bản mới {st.latest}
    </button>
  )
}
