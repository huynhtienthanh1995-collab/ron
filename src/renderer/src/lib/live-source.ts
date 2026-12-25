import { openWebcam, stopStream } from './webcam'

// Lấy hình webcam cho người xem từ xa: dùng chung hình của màn chụp nếu đang mở, không thì tự mở webcam.

const WIDTH = 640
let shown: HTMLVideoElement | null = null
let own: { video: HTMLVideoElement; stream: MediaStream } | null = null
let opening: Promise<void> | null = null

/** Màn chụp báo thẻ video đang chạy (null khi đóng). Có hình của màn chụp thì trả lại webcam đã tự mở. */
export function setShownVideo(v: HTMLVideoElement | null): void {
  shown = v
  if (v) stopLiveSource()
}

export function stopLiveSource(): void {
  if (own) stopStream(own.stream)
  own = null
}

async function open(): Promise<void> {
  const s = await window.ronbooth.settings.get()
  // Mở cùng độ phân giải với màn chụp, để ảnh của khách không bị giảm chất lượng nếu hai bên mở chồng nhau.
  const stream = await openWebcam(s.camera.webcamDeviceId)
  const video = document.createElement('video')
  video.muted = true
  video.srcObject = stream
  await video.play()
  if (shown) stopStream(stream)
  else own = { video, stream }
}

/** Một khung hình nhỏ dạng JPEG data URL. */
export async function grabLive(): Promise<string> {
  if (!shown?.videoWidth && !own) {
    opening ??= open().finally(() => (opening = null))
    await opening.catch((e: Error) => {
      throw new Error(`Không mở được webcam: ${e.message}`)
    })
  }
  const v = shown?.videoWidth ? shown : own?.video
  if (!v?.videoWidth) throw new Error('Webcam chưa có hình.')
  const c = document.createElement('canvas')
  c.width = Math.min(WIDTH, v.videoWidth)
  c.height = Math.round((v.videoHeight * c.width) / v.videoWidth)
  c.getContext('2d')!.drawImage(v, 0, 0, c.width, c.height)
  return c.toDataURL('image/jpeg', 0.6)
}
