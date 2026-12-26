import { useEffect, useState } from 'react'
import PinPad from './PinPad'

/** Kiểm tra PIN rồi tắt kiosk. Trả về câu báo lỗi hoặc null. */
export async function kioskOff(pin: string): Promise<string | null> {
  if (!(await window.ronbooth.settings.checkPin(pin))) return 'Sai mã PIN'
  await window.ronbooth.app.setKiosk(false)
  return null
}

/** Luôn chạy: bấm phím tắt lúc kiosk đang bật thì hỏi PIN rồi tắt. */
export function KioskBridge(): React.JSX.Element | null {
  const [ask, setAsk] = useState(false)
  useEffect(
    () =>
      window.ronbooth.app.onKioskOff(() => {
        // Trong Admin thì đã nhập PIN lúc vào.
        if (window.location.hash.startsWith('#/admin')) void window.ronbooth.app.setKiosk(false)
        // Đang có bàn phím PIN khác thì không chồng thêm cái nữa.
        else if (!document.querySelector('.pinpad')) setAsk(true)
      }),
    []
  )
  if (!ask) return null
  return (
    <PinPad
      title="Nhập PIN để tắt kiosk"
      onCancel={() => setAsk(false)}
      onSubmit={async (pin) => {
        const err = await kioskOff(pin)
        if (!err) setAsk(false)
        return err
      }}
    />
  )
}
