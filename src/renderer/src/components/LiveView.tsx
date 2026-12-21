import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react'
import type { Settings } from '@shared/types'
import { grabFrame, openWebcam, stopStream } from '../lib/webcam'
import { friendlyError } from '../lib/errors'
import { rotateDataUrl } from '../lib/rotate'

export interface LiveViewHandle {
  /** Chụp một tấm, trả về JPEG data URL. */
  capture(): Promise<string>
  /** Lấy nhanh khung hình live view hiện tại (cho GIF/Boomerang), null nếu chưa có hình. */
  snapshot(): string | null
}

interface Props {
  settings: Settings
  className?: string
  /** Bộ lọc CSS áp lên hình xem trước. */
  filter?: string
  /** Cắt khung xem trước theo tỉ lệ rộng/cao này (vd. tỉ lệ ô ảnh của khung). */
  aspect?: number
  /** Ẩn hình (vẫn chạy để chụp được). */
  hidden?: boolean
}

/**
 * Khung live view. Webcam/HDMI capture: dùng getUserMedia.
 * Canon/Sony: nhận ảnh JPEG từ main process và hiện lên thẻ img.
 */
const LiveView = forwardRef<LiveViewHandle, Props>(function LiveView({ settings, className, filter, aspect, hidden }, ref) {
  const videoRef = useRef<HTMLVideoElement>(null)
  const [frame, setFrame] = useState<string | null>(null)
  const frameRef = useRef<string | null>(null)
  frameRef.current = frame
  const [error, setError] = useState<string | null>(null)
  const driver = settings.camera.driver
  const mirror = settings.camera.mirrorLiveView
  const rotate = settings.camera.rotate ?? 0
  const boxRef = useRef<HTMLDivElement>(null)
  const [box, setBox] = useState({ w: 0, h: 0 })
  useEffect(() => {
    const el = boxRef.current
    if (!el) return
    const ro = new ResizeObserver(() => setBox({ w: el.clientWidth, h: el.clientHeight }))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  useEffect(() => {
    let stream: MediaStream | null = null
    let off: (() => void) | null = null
    let cancelled = false
    setError(null)
    if (driver === 'webcam') {
      openWebcam(settings.camera.webcamDeviceId)
        .then((s) => {
          if (cancelled) return stopStream(s)
          stream = s
          if (videoRef.current) {
            videoRef.current.srcObject = s
            void videoRef.current.play()
          }
        })
        .catch((e: Error) => setError(`Không mở được camera: ${e.message}`))
    } else {
      off = window.ronbooth.camera.onLiveViewFrame(setFrame)
      window.ronbooth.camera.startLiveView().catch((e: Error) => setError(friendlyError(e)))
    }
    return () => {
      cancelled = true
      stopStream(stream)
      off?.()
      if (driver !== 'webcam') void window.ronbooth.camera.stopLiveView()
    }
  }, [driver, settings.camera.webcamDeviceId])

  useImperativeHandle(
    ref,
    () => ({
      async capture() {
        if (driver === 'webcam') {
          const v = videoRef.current
          if (!v || !v.videoWidth) throw new Error('Camera chưa sẵn sàng')
          // Chỉ lật hình xem trước như gương, ảnh chụp giữ chiều thật để chữ không bị ngược.
          return rotateDataUrl(grabFrame(v, false), rotate)
        }
        return rotateDataUrl(await window.ronbooth.camera.capture(), rotate)
      },
      snapshot() {
        if (driver === 'webcam') {
          const v = videoRef.current
          return v && v.videoWidth ? grabFrame(v, false) : null
        }
        return frameRef.current
      }
    }),
    [driver, rotate]
  )

  // Khung hiển thị: cả vùng, hoặc hình chữ nhật đúng tỉ lệ `aspect` nằm giữa.
  let fw = box.w
  let fh = box.h
  if (aspect && box.w && box.h) {
    if (box.w / box.h > aspect) fw = box.h * aspect
    else fh = box.w / aspect
  }
  const swap = rotate === 90 || rotate === 270
  const style: React.CSSProperties = {
    position: 'absolute',
    left: '50%',
    top: '50%',
    width: swap ? fh : fw,
    height: swap ? fw : fh,
    transform: `translate(-50%, -50%)${mirror ? ' scaleX(-1)' : ''} rotate(${rotate}deg)`,
    objectFit: 'cover'
  }
  if (filter && filter !== 'none') style.filter = filter
  if (hidden) style.visibility = 'hidden'
  return (
    <div ref={boxRef} className={`liveview ${className ?? ''}`}>
      <div className="lv-frame" style={{ width: fw, height: fh }} />
      {driver === 'webcam' ? (
        <video ref={videoRef} muted playsInline style={style} />
      ) : frame ? (
        <img src={frame} style={style} alt="" />
      ) : (
        <div className="lv-wait">Đang kết nối máy ảnh…</div>
      )}
      {error && <div className="lv-error">{error}</div>}
    </div>
  )
})

export default LiveView
