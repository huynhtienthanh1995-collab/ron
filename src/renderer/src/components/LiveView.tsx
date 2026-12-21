import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react'
import type { Settings } from '@shared/types'
import { grabFrame, openWebcam, stopStream } from '../lib/webcam'
import { friendlyError } from '../lib/errors'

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
}

/**
 * Khung live view. Webcam/HDMI capture: dùng getUserMedia.
 * Canon/Sony: nhận ảnh JPEG từ main process và hiện lên thẻ img.
 */
const LiveView = forwardRef<LiveViewHandle, Props>(function LiveView({ settings, className, filter }, ref) {
  const videoRef = useRef<HTMLVideoElement>(null)
  const [frame, setFrame] = useState<string | null>(null)
  const frameRef = useRef<string | null>(null)
  frameRef.current = frame
  const [error, setError] = useState<string | null>(null)
  const driver = settings.camera.driver
  const mirror = settings.camera.mirrorLiveView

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
          return grabFrame(v, false)
        }
        return window.ronbooth.camera.capture()
      },
      snapshot() {
        if (driver === 'webcam') {
          const v = videoRef.current
          return v && v.videoWidth ? grabFrame(v, false) : null
        }
        return frameRef.current
      }
    }),
    [driver]
  )

  const style: React.CSSProperties = {}
  if (mirror) style.transform = 'scaleX(-1)'
  if (filter && filter !== 'none') style.filter = filter
  return (
    <div className={`liveview ${className ?? ''}`}>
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
