import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import type { BoothEvent } from '@shared/types'
import AlbumQr from '../components/AlbumQr'
import PinPad from '../components/PinPad'

export default function Welcome(): React.JSX.Element {
  const nav = useNavigate()
  const [ev, setEv] = useState<BoothEvent | null>(null)
  const [askPin, setAskPin] = useState(false)
  const taps = useRef<number[]>([])

  useEffect(() => {
    void window.ronbooth.events.current().then(setEv)
  }, [])

  // Chạm 5 lần liên tiếp vào góc trên trái để mở trang quản trị.
  const cornerTap = (e: React.PointerEvent): void => {
    e.stopPropagation()
    const now = Date.now()
    taps.current = [...taps.current.filter((t) => now - t < 2500), now]
    if (taps.current.length >= 5) {
      taps.current = []
      setAskPin(true)
    }
  }

  const start = (): void => {
    if (!askPin) nav('/booth')
  }

  const limitReached = !!ev && ev.printLimit > 0 && ev.printCount >= ev.printLimit

  return (
    <div className="welcome" style={{ ['--accent' as string]: ev?.accentColor ?? '#e8505b' }} onPointerUp={start}>
      <div className="corner" onPointerUp={cornerTap} />
      {ev?.albumUrl && (
        <div className="welcome-album" onPointerUp={(e) => e.stopPropagation()}>
          <AlbumQr url={ev.albumUrl} size={150} />
        </div>
      )}
      <button
        className="admin-lock"
        aria-label="Mở khoá vào trang quản trị"
        title="Quản trị"
        onPointerUp={(e) => {
          e.stopPropagation()
          setAskPin(true)
        }}
      >
        <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <rect x="5" y="11" width="14" height="10" rx="2" />
          <path d="M8 11V7a4 4 0 0 1 8 0v4" />
        </svg>
      </button>
      <div className="welcome-inner">
        <div className="brand">RonBooth</div>
        <h1>{ev?.name ?? 'Chưa chọn sự kiện'}</h1>
        <p className="sub">{ev?.welcomeText}</p>
        <div className="tap pulse">Chạm để bắt đầu</div>
        {ev?.phoneUpload && (
          <button
            className="phone-btn"
            onPointerUp={(e) => {
              e.stopPropagation()
              if (!askPin) nav('/booth?mode=phone')
            }}
          >
            <svg viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <rect x="6" y="2" width="12" height="20" rx="2.5" />
              <path d="M11 18h2" />
            </svg>
            In ảnh từ điện thoại
          </button>
        )}
        {ev && ev.guestGallery !== false && (
          <button
            className="phone-btn"
            onPointerUp={(e) => {
              e.stopPropagation()
              if (!askPin) nav('/gallery')
            }}
          >
            <svg viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <rect x="3" y="3" width="7" height="7" rx="1.5" />
              <rect x="14" y="3" width="7" height="7" rx="1.5" />
              <rect x="3" y="14" width="7" height="7" rx="1.5" />
              <rect x="14" y="14" width="7" height="7" rx="1.5" />
            </svg>
            Xem ảnh đã chụp
          </button>
        )}
        {limitReached && <p className="warn">Sự kiện đã in hết số tờ cho phép, ảnh vẫn tải về được qua mã QR.</p>}
      </div>
      {askPin && (
        <PinPad
          onCancel={() => setAskPin(false)}
          onSubmit={async (pin) => {
            if (await window.ronbooth.settings.checkPin(pin)) nav('/admin')
            else return 'Sai mã PIN'
            return null
          }}
        />
      )}
    </div>
  )
}
