import { useEffect, useState } from 'react'
import type { RemoteInfo } from '@shared/remote'
import { testPage } from '../lib/test-page'
import PinPad from './PinPad'

/** Phần "Hỗ trợ từ xa" trong Admin: bật bằng PIN, xem lần kết nối và thao tác gần nhất. */
export function RemoteSection(): React.JSX.Element {
  const [info, setInfo] = useState<RemoteInfo | null>(null)
  const [askPin, setAskPin] = useState(false)
  const load = (): void => void window.ronbooth.remote.info().then(setInfo)
  useEffect(() => {
    load()
    const t = setInterval(load, 3000)
    return () => clearInterval(t)
  }, [])
  if (!info) return <div />
  const time = (t: number): string => new Date(t).toLocaleTimeString('vi-VN')
  return (
    <div className="update-box">
      <h3>Hỗ trợ từ xa</h3>
      <p className="hint">
        Cho phép RonBooth xem tình trạng máy này và chỉnh máy in, máy ảnh, cập nhật app qua internet. Không gửi ảnh của khách, mã PIN hay mật
        khẩu Wi-Fi.
      </p>
      {info.enabled && (
        <>
          {!info.signedIn ? (
            <p className="warn">Chưa đăng nhập bằng email nên chưa kết nối được. Vào mục Bản quyền để đăng nhập.</p>
          ) : info.error ? (
            <p className="license-err">{info.error}</p>
          ) : (
            <p className="ok">{info.lastContact ? `Đang bật, kết nối lúc ${time(info.lastContact)}` : 'Đang kết nối…'}</p>
          )}
          {info.lastAction && (
            <p className="hint">
              Thao tác từ xa gần nhất ({time(info.lastAction.at)}): {info.lastAction.text}
            </p>
          )}
        </>
      )}
      <button className={info.enabled ? 'ghost' : ''} onClick={() => setAskPin(true)}>
        {info.enabled ? 'Tắt hỗ trợ từ xa' : 'Bật hỗ trợ từ xa'}
      </button>
      {askPin && (
        <PinPad
          onCancel={() => setAskPin(false)}
          onSubmit={async (pin) => {
            const err = await window.ronbooth.remote.setEnabled(!info.enabled, pin)
            if (err) return err
            setAskPin(false)
            load()
            return null
          }}
        />
      )}
    </div>
  )
}

/** Luôn chạy: vẽ tờ in thử và đưa màn hình về màn chào khi có lệnh từ xa. */
export function RemoteBridge(): null {
  useEffect(() => {
    const offs = [
      window.ronbooth.remote.onTestPage(({ id, inches, strip }) => void window.ronbooth.remote.testPageReady(id, testPage(inches, strip))),
      window.ronbooth.remote.onHome(() => {
        window.location.hash = '#/'
      })
    ]
    return () => offs.forEach((off) => off())
  }, [])
  return null
}
