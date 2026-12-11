/** Mở webcam hoặc thẻ HDMI capture với độ phân giải cao nhất có thể. */
export async function openWebcam(deviceId?: string): Promise<MediaStream> {
  return navigator.mediaDevices.getUserMedia({
    audio: false,
    video: {
      deviceId: deviceId ? { exact: deviceId } : undefined,
      width: { ideal: 3840 },
      height: { ideal: 2160 }
    }
  })
}

export async function listVideoInputs(): Promise<MediaDeviceInfo[]> {
  // Cần xin quyền một lần thì trình duyệt mới trả tên thiết bị.
  try {
    const s = await navigator.mediaDevices.getUserMedia({ video: true })
    s.getTracks().forEach((t) => t.stop())
  } catch {
    /* không có camera */
  }
  const all = await navigator.mediaDevices.enumerateDevices()
  return all.filter((d) => d.kind === 'videoinput')
}

/** Chụp khung hình hiện tại của thẻ video thành JPEG. */
export function grabFrame(video: HTMLVideoElement, mirror: boolean): string {
  const c = document.createElement('canvas')
  c.width = video.videoWidth
  c.height = video.videoHeight
  const ctx = c.getContext('2d')!
  if (mirror) {
    ctx.translate(c.width, 0)
    ctx.scale(-1, 1)
  }
  ctx.drawImage(video, 0, 0)
  return c.toDataURL('image/jpeg', 0.95)
}

export function stopStream(s: MediaStream | null): void {
  s?.getTracks().forEach((t) => t.stop())
}
