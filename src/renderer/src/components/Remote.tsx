import { useEffect, useState } from 'react'
import type { RemoteDrawJob, RemoteInfo } from '@shared/remote'
import type { RemoteWhat } from '@shared/types'
import { composePrint } from '../lib/compose'
import { analyzeOverlay } from '../lib/overlay'
import { grabLive, stopLiveSource } from '../lib/live-source'
import { listVideoInputs } from '../lib/webcam'
import { testPage } from '../lib/test-page'
import PinPad from './PinPad'

/** Phần "Hỗ trợ từ xa" trong Admin: bật bằng PIN, xem lần kết nối và thao tác gần nhất. */
export function RemoteSection(): React.JSX.Element {
  const [info, setInfo] = useState<RemoteInfo | null>(null)
  const [askPin, setAskPin] = useState<RemoteWhat | 'block' | null>(null)
  const load = (): void => void window.ronbooth.remote.info().then(setInfo)
  useEffect(() => {
    load()
    const t = setInterval(load, 3000)
    return () => clearInterval(t)
  }, [])
  if (!info) return <div />
  const by = (w: RemoteWhat): string => (info.byMain.includes(w) ? ' (máy chính đã bật)' : '')
  const time = (t: number): string => new Date(t).toLocaleTimeString('vi-VN')
  return (
    <div className="update-box">
      <h3>Hỗ trợ từ xa</h3>
      <p className="hint">
        Cho phép RonBooth xem tình trạng máy này, số lượt chụp và số tờ in của các sự kiện, và chỉnh cài đặt, khung, sự kiện, máy in, máy ảnh, cập nhật app qua internet. Không gửi mã PIN hay mật khẩu
        Wi-Fi. Ảnh đã chụp và hình máy ảnh trực tiếp chỉ xem được khi bật thêm từng mục bên dưới.
      </p>
      {info.enabled && (
        <>
          {!info.signedIn ? (
            <p className="warn">Chưa đăng nhập bằng email nên chưa kết nối được. Vào mục Bản quyền để đăng nhập.</p>
          ) : info.error ? (
            <p className="license-err">{info.error}</p>
          ) : (
            <p className="ok">{info.lastContact ? `Đang bật${by('enabled')}, kết nối lúc ${time(info.lastContact)}` : 'Đang kết nối…'}</p>
          )}
          {info.lastAction && (
            <p className="hint">
              Thao tác từ xa gần nhất ({time(info.lastAction.at)}): {info.lastAction.text}
            </p>
          )}
        </>
      )}
      {info.main && (
        <p className="hint">
          Máy chính của công ty có thể bật các mục này từ xa. Mục nào bạn tắt tại đây thì máy chính không bật lại được, phải bật lại tại đây bằng PIN.
        </p>
      )}
      {!info.enabled && info.main && !info.refused.includes('enabled') && (
        <button className="ghost" onClick={() => setAskPin('block')}>
          Không cho máy chính bật
        </button>
      )}
      <button className={info.enabled ? 'ghost' : ''} onClick={() => setAskPin('enabled')}>
        {info.enabled ? 'Tắt hỗ trợ từ xa' : 'Bật hỗ trợ từ xa'}
      </button>
      {info.enabled && (
        <>
          <p className="hint">
            {info.photos
              ? `Đang cho xem ảnh đã chụp từ xa${by('photos')}. Người có mật khẩu trang quản lý RonBooth xem được ảnh của khách trên máy này.`
              : 'Ảnh đã chụp: không cho xem từ xa.'}
          </p>
          <button className="ghost" onClick={() => setAskPin('photos')}>
            {info.photos ? 'Tắt xem ảnh từ xa' : 'Cho xem ảnh từ xa'}
          </button>
          <p className="hint">
            {info.live
              ? `Đang cho xem hình máy ảnh trực tiếp từ xa${by('live')}, kể cả lúc khách đang chụp. Khi có người xem, góc trên bên phải màn hình booth hiện biểu tượng máy ảnh nhỏ. Không ghi hình lại.`
              : 'Hình máy ảnh trực tiếp: không cho xem từ xa.'}
          </p>
          <button className="ghost" onClick={() => setAskPin('live')}>
            {info.live ? 'Tắt xem hình trực tiếp' : 'Cho xem hình trực tiếp'}
          </button>
        </>
      )}
      {askPin && (
        <PinPad
          onCancel={() => setAskPin(null)}
          onSubmit={async (pin) => {
            const r = window.ronbooth.remote
            const err = await (askPin === 'block' ? r.setEnabled(false, pin) : askPin === 'enabled' ? r.setEnabled(!info.enabled, pin) : r.setAllow(askPin, !info[askPin], pin))
            if (err) return err
            setAskPin(null)
            load()
            return null
          }}
        />
      )}
    </div>
  )
}

function draw(job: RemoteDrawJob): Promise<unknown> {
  if (job.kind === 'test') return Promise.resolve(testPage(job.inches, job.strip))
  if (job.kind === 'analyze') return analyzeOverlay(job.overlayPath)
  if (job.kind === 'webcams') return listVideoInputs().then((l) => l.map((d) => ({ id: d.deviceId, label: d.label || d.deviceId.slice(0, 8) })))
  if (job.kind === 'live') return grabLive()
  if (job.kind === 'live-stop') return Promise.resolve(stopLiveSource())
  return composePrint(job.template, job.template.slots.map(() => null), job.event, { scale: 0.18, quality: 0.75 })
}

/** Luôn chạy: vẽ giúp lệnh từ xa, đưa màn hình về màn chào, và báo cho khách biết khi có người xem trực tiếp. */
export function RemoteBridge(): React.JSX.Element | null {
  const [watching, setWatching] = useState(false)
  useEffect(() => {
    const offs = [
      window.ronbooth.remote.onWatching(setWatching),
      window.ronbooth.remote.onDraw(async (id, job) => {
        const r = await draw(job).then(
          (value) => ({ ok: true, value }),
          (e: Error) => ({ ok: false, value: e.message })
        )
        await window.ronbooth.remote.drawDone(id, r)
      }),
      window.ronbooth.remote.onHome(() => {
        window.location.hash = '#/'
      })
    ]
    return () => offs.forEach((off) => off())
  }, [])
  return watching ? (
    <div className="watching" role="img" aria-label="Đang được xem từ xa" title="Đang được xem từ xa">
      <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <rect x="2" y="6" width="13" height="12" rx="2" />
        <path d="M15 11l7-4v10l-7-4z" />
      </svg>
    </div>
  ) : null
}
