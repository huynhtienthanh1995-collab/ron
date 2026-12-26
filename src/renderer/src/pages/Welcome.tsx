import { useEffect, useRef, useState } from 'react'
import { TrialBadge } from '../components/License'
import { useNavigate } from 'react-router-dom'
import type { BoothEvent } from '@shared/types'
import { accentVars } from '@shared/accent'
import { useWelcomeImage, WelcomeImage } from '../components/WelcomeImage'
import PinPad from '../components/PinPad'
import { kioskOff } from '../components/Kiosk'

export default function Welcome(): React.JSX.Element {
  const nav = useNavigate()
  const [ev, setEv] = useState<BoothEvent | null>(null)
  const [askPin, setAskPin] = useState(false)
  const [kiosk, setKiosk] = useState(false)
  const taps = useRef<number[]>([])

  useEffect(() => {
    const load = (): void => {
      void window.ronbooth.events.current().then(setEv)
      void window.ronbooth.settings.get().then((s) => setKiosk(s.kiosk))
    }
    load()
    // Đổi sự kiện từ xa thì màn chào đổi theo ngay.
    return window.ronbooth.settings.onChanged(load)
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

  const bg = useWelcomeImage(ev?.welcomeImagePath)
  const hideText = !!bg && !!ev?.welcomeHideText

  return (
    <div className={`welcome${bg ? ' has-img' : ''}${hideText ? ' no-text' : ''}`} style={accentVars(ev?.accentColor) as React.CSSProperties} onPointerUp={start}>
      {bg && <WelcomeImage src={bg} dim={ev?.welcomeDim} />}
      <div className="corner" onPointerUp={cornerTap} />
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
      <TrialBadge />
      <div className="welcome-inner">
        {!hideText && (
          <>
            <div className="brand">RonBooth</div>
            <h1>{ev?.name ?? 'Chưa chọn sự kiện'}</h1>
            <p className="sub">{ev?.welcomeText}</p>
          </>
        )}
        <div className="tap pulse">Chạm để bắt đầu</div>
        {(ev?.gifMode || ev?.boomerangMode) && (
          <div className="motion-btns">
            {ev.gifMode && (
              <button
                className="phone-btn"
                onPointerUp={(e) => {
                  e.stopPropagation()
                  if (!askPin) nav('/booth?mode=gif')
                }}
              >
                <svg viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <rect x="3" y="6" width="13" height="13" rx="2" />
                  <path d="M8 3h11a2 2 0 0 1 2 2v11" />
                </svg>
                Ảnh GIF
              </button>
            )}
            {ev.boomerangMode && (
              <button
                className="phone-btn"
                onPointerUp={(e) => {
                  e.stopPropagation()
                  if (!askPin) nav('/booth?mode=boomerang')
                }}
              >
                <svg viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M12 12c-2-2.7-3.6-4-5.5-4a4 4 0 0 0 0 8c1.9 0 3.5-1.3 5.5-4s3.6-4 5.5-4a4 4 0 0 1 0 8c-1.9 0-3.5-1.3-5.5-4z" />
                </svg>
                Boomerang
              </button>
            )}
          </div>
        )}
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
          extra={{
            label: kiosk ? 'Tắt chế độ kiosk' : 'Bật chế độ kiosk',
            title: 'Nhập PIN để tắt kiosk',
            needsPin: kiosk,
            run: async (pin) => {
              const err = kiosk ? await kioskOff(pin) : await window.ronbooth.app.setKiosk(true).then(() => null)
              if (!err) setAskPin(false)
              return err
            }
          }}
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
