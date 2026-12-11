import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react'
import type { Settings } from '@shared/types'
import { grabFrame, openWebcam, stopStream } from '../lib/webcam'

export interface LiveViewHandle {
  /** Chụp một tấm, trả về JPEG data URL. */
  capture(): Promise<string>
}

interface Props {
  settings: Settings
  className?: string
}

/**
 * Khung live view. Webcam/HDMI capture: dùng getUserMedia.
 * Canon/Sony: nhận ảnh JPEG từ main process và hiện lên thẻ img.
 */
const LiveView = forwardRef<LiveViewHandle, Props>(function LiveView({ settings, className }, ref) {
  const videoRef = useRef<HTMLVideoElement>(null)
  const [frame, setFrame] = useState<string | null>(null)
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
      window.ronbooth.camera.startLiveView().catch((e: Error) => setError(e.message))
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
      }
    }),
    [driver]
  )

  const style = mirror ? { transform: 'scaleX(-1)' } : undefined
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
