import { useEffect, useState } from 'react'
import type { BoothEvent, SessionRecord, ShareInfo } from '@shared/types'

/** Nút "Gửi qua Zalo" (mở hướng dẫn quét QR bằng Zalo) và "AirDrop sang iPhone" (chỉ Mac). */
export function ShareButtons({
  rec,
  ev,
  qr,
  share,
  viaDrive
}: {
  rec: SessionRecord | null
  ev: BoothEvent | null
  qr: string | null
  share: ShareInfo | null
  viaDrive: boolean
}): React.JSX.Element {
  const [isMac, setIsMac] = useState(false)
  const [zaloOpen, setZaloOpen] = useState(false)
  useEffect(() => {
    void window.ronbooth.app.platform().then((p) => setIsMac(p === 'darwin'))
  }, [])
  return (
    <>
      {qr && ev?.zalo !== false && (
        <button className="zalo-btn" onClick={() => setZaloOpen(true)}>
          Gửi qua Zalo
        </button>
      )}
      {isMac && rec && ev?.airdrop !== false && (
        <button className="airdrop" onClick={() => void window.ronbooth.share.airdrop({ sessionId: rec.id, eventId: rec.eventId })}>
          AirDrop sang iPhone
        </button>
      )}
      {zaloOpen && qr && (
        <div className="zalo-modal" onClick={() => setZaloOpen(false)}>
          <div className="zalo-box" onClick={(e) => e.stopPropagation()}>
            <h2>Gửi ảnh qua Zalo</h2>
            <img className="qr" src={qr} alt="QR" />
            <ol>
              <li>
                Mở <b>Zalo</b>, bấm biểu tượng <b>quét mã QR</b> ở góc trên
              </li>
              <li>Quét mã này, ảnh mở ngay trong Zalo</li>
              <li>
                Nhấn giữ ảnh, chọn <b>Chia sẻ</b> để gửi cho bạn bè, hoặc <b>Lưu</b> về máy
              </li>
            </ol>
            {!viaDrive && share?.wifiName && (
              <p className="wifi">
                Nhớ kết nối Wi‑Fi <b>{share.wifiName}</b> trước khi quét
              </p>
            )}
            <button className="primary" onClick={() => setZaloOpen(false)}>
              Đóng
            </button>
          </div>
        </div>
      )}
    </>
  )
}
