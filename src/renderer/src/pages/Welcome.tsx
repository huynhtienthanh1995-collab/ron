import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import type { BoothEvent } from '@shared/types'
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
      <div className="welcome-inner">
        <div className="brand">RonBooth</div>
        <h1>{ev?.name ?? 'Chưa chọn sự kiện'}</h1>
        <p className="sub">{ev?.welcomeText}</p>
        <div className="tap pulse">Chạm để bắt đầu</div>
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
