import { forwardRef, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState } from 'react'
import type { Settings } from '@shared/types'
import { grabFrame, openWebcam, stopStream } from '../lib/webcam'
import { setShownVideo } from '../lib/live-source'
import { friendlyError } from '../lib/errors'
import { rotateDataUrl } from '../lib/rotate'
import { keyCanvas } from '../lib/chroma'
import { coverCrop, type Rect } from '@shared/layout'
import type { KeyOptions } from '@shared/chroma'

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
  /** Phông xanh: xem trước đã tách phông trên ảnh nền. */
  chroma?: (KeyOptions & { bg: HTMLImageElement | null }) | null
  /** Ảnh khung phủ lên hình xem trước, chỉ để canh dáng, không có trong ảnh chụp. */
  frameOverlay?: FrameOverlay | null
}

export interface FrameOverlay {
  img: HTMLImageElement
  /** Kích thước trang thiết kế và vùng của ô đang chụp trên trang đó. */
  width: number
  height: number
  rect: Rect
}

/**
 * Khung live view. Webcam/HDMI capture: dùng getUserMedia.
 * Canon/Sony: nhận ảnh JPEG từ main process và hiện lên thẻ img.
 */
const LiveView = forwardRef<LiveViewHandle, Props>(function LiveView({ settings, className, filter, aspect, hidden, chroma, frameOverlay }, ref) {
  const videoRef = useRef<HTMLVideoElement>(null)
  const [frame, setFrame] = useState<string | null>(null)
  const frameRef = useRef<string | null>(null)
  frameRef.current = frame
  const [error, setError] = useState<string | null>(null)
  const driver = settings.camera.driver
  const mirror = settings.camera.mirrorLiveView
  const rotate = settings.camera.rotate ?? 0
  const boxRef = useRef<HTMLDivElement>(null)
  const imgRef = useRef<HTMLImageElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const overlayRef = useRef<HTMLCanvasElement>(null)
  const frameSize = useRef({ w: 0, h: 0 })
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
            setShownVideo(videoRef.current)
          }
        })
        .catch((e: Error) => setError(`Không mở được camera: ${e.message}`))
    } else {
      off = window.ronbooth.camera.onLiveViewFrame(setFrame)
      window.ronbooth.camera.startLiveView().catch((e: Error) => setError(friendlyError(e)))
    }
    return () => {
      cancelled = true
      if (driver === 'webcam') setShownVideo(null)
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
  frameSize.current = { w: fw, h: fh }

  // Xem trước phông xanh: mỗi khung hình vẽ lại (đã xoay, lật gương, cắt) rồi tách phông, đặt lên ảnh nền.
  useEffect(() => {
    if (!chroma) return
    let raf = 0
    let last = 0
    const tmp = document.createElement('canvas')
    const work = document.createElement('canvas')
    const loop = (t: number): void => {
      raf = requestAnimationFrame(loop)
      if (t - last < 40) return
      last = t
      const out = canvasRef.current
      const src = driver === 'webcam' ? videoRef.current : imgRef.current
      if (!out || !src) return
      const sw = (src as HTMLVideoElement).videoWidth || (src as HTMLImageElement).naturalWidth
      const sh = (src as HTMLVideoElement).videoHeight || (src as HTMLImageElement).naturalHeight
      const { w: fw0, h: fh0 } = frameSize.current
      if (!sw || !sh || !fw0 || !fh0) return
      const W = Math.min(720, Math.round(fw0))
      const H = Math.round((W * fh0) / fw0)
      const sw2 = rotate === 90 || rotate === 270
      const rw = sw2 ? sh : sw
      const rh = sw2 ? sw : sh
      const k = Math.max(W / rw, H / rh)
      tmp.width = Math.round(rw * k)
      tmp.height = Math.round(rh * k)
      const t2 = tmp.getContext('2d')!
      t2.save()
      t2.translate(tmp.width / 2, tmp.height / 2)
      if (mirror) t2.scale(-1, 1)
      t2.rotate((rotate * Math.PI) / 180)
      t2.drawImage(src, (-sw * k) / 2, (-sh * k) / 2, sw * k, sh * k)
      t2.restore()
      work.width = W
      work.height = H
      work.getContext('2d', { willReadFrequently: true })!.drawImage(tmp, (tmp.width - W) / 2, (tmp.height - H) / 2, W, H, 0, 0, W, H)
      keyCanvas(work, chroma)
      if (out.width !== W) out.width = W
      if (out.height !== H) out.height = H
      const o = out.getContext('2d')!
      o.clearRect(0, 0, W, H)
      if (chroma.bg) {
        const c = coverCrop(chroma.bg.naturalWidth, chroma.bg.naturalHeight, W, H)
        o.drawImage(chroma.bg, c.x, c.y, c.w, c.h, 0, 0, W, H)
      } else {
        o.fillStyle = '#fff'
        o.fillRect(0, 0, W, H)
      }
      o.drawImage(work, 0, 0)
    }
    raf = requestAnimationFrame(loop)
    return () => cancelAnimationFrame(raf)
  }, [chroma, driver, rotate, mirror])

  // Cắt sẵn phần khung của ô đang chụp, chỉ vẽ lại khi đổi ô nên không làm chậm hình trực tiếp.
  const showOverlay = !!frameOverlay && !hidden
  useLayoutEffect(() => {
    const c = overlayRef.current
    if (!c || !frameOverlay) return
    const { img, width, height, rect } = frameOverlay
    c.width = rect.w
    c.height = rect.h
    c.getContext('2d')!.drawImage(img, -rect.x, -rect.y, width, height)
  }, [frameOverlay, showOverlay])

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
  if (hidden || chroma) style.visibility = 'hidden'
  return (
    <div ref={boxRef} className={`liveview ${className ?? ''}`}>
      <div className="lv-frame" style={{ width: fw, height: fh }} />
      {driver === 'webcam' ? (
        <video ref={videoRef} muted playsInline style={style} />
      ) : frame ? (
        <img ref={imgRef} src={frame} style={style} alt="" />
      ) : (
        <div className="lv-wait">Đang kết nối máy ảnh…</div>
      )}
      {chroma && !hidden && (
        <canvas
          ref={canvasRef}
          style={{
            position: 'absolute',
            left: '50%',
            top: '50%',
            width: fw,
            height: fh,
            transform: 'translate(-50%, -50%)',
            filter: filter && filter !== 'none' ? filter : undefined
          }}
        />
      )}
      {showOverlay && (
        // Hình xem trước lật gương thì khung cũng lật theo, để khách đứng đúng bên so với nhân vật như trên ảnh in.
        <canvas
          ref={overlayRef}
          className="lv-overlay"
          style={{ width: fw, height: fh, transform: `translate(-50%, -50%)${mirror ? ' scaleX(-1)' : ''}` }}
        />
      )}
      {error && <div className="lv-error">{error}</div>}
    </div>
  )
})

export default LiveView
