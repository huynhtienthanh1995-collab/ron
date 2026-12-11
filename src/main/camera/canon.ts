import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'
import type { CameraStatus } from '@shared/types'
import type { CameraDriver } from './types'

/**
 * Canon qua EDSDK, dùng gói @brick-a-brack/napi-canon-cameras.
 *
 * Gói này cần bộ EDSDK của Canon (đăng ký miễn phí tại Canon Developer Programme) lúc build,
 * nên không nằm sẵn trong package.json. Cách cài: xem docs/may-anh.md.
 * Nếu chưa cài, driver báo lỗi rõ ràng thay vì làm sập app.
 *
 * LƯU Ý: phần này viết theo tài liệu của gói, chưa chạy thử trên máy Canon thật.
 */
export class CanonDriver implements CameraDriver {
  readonly kind = 'canon' as const
  private sdk: CanonSdk | null = null
  private camera: CanonCamera | null = null
  private st: CameraStatus = { driver: 'canon', connected: false }
  private liveTimer: NodeJS.Timeout | null = null
  private waiters: ((file: string) => void)[] = []

  constructor(private liveFps = 15) {}

  status(): CameraStatus {
    return { ...this.st }
  }

  private loadSdk(): CanonSdk {
    if (this.sdk) return this.sdk
    try {
      const req = createRequire(__filename)
      this.sdk = req('@brick-a-brack/napi-canon-cameras') as CanonSdk
      return this.sdk
    } catch {
      throw new Error('Chưa cài thư viện Canon EDSDK. Xem hướng dẫn trong docs/may-anh.md')
    }
  }

  async connect(): Promise<CameraStatus> {
    try {
      const sdk = this.loadSdk()
      sdk.watchCameras?.()
      const cam = new sdk.Camera()
      cam.setEventHandler((eventName: string, event: { file?: CanonFile }) => {
        if (eventName === sdk.Camera.EventName.DownloadRequest && event.file) {
          const dir = path.join(os.tmpdir(), 'ronbooth-canon')
          fs.mkdirSync(dir, { recursive: true })
          const file = event.file.downloadToPath(dir)
          const w = this.waiters.shift()
          if (w) w(file)
        }
      })
      cam.connect()
      // Lưu ảnh về máy tính thay vì thẻ nhớ để lấy file ngay sau khi chụp.
      cam.setProperties({ [sdk.CameraProperty.ID.SaveTo]: sdk.Option.SaveTo.Host })
      this.camera = cam
      this.st = { driver: 'canon', connected: true, model: cam.description ?? 'Canon' }
    } catch (e) {
      this.st = { driver: 'canon', connected: false, message: (e as Error).message }
    }
    return this.status()
  }

  async disconnect(): Promise<void> {
    await this.stopLiveView()
    try {
      this.camera?.disconnect()
    } catch {
      /* bỏ qua */
    }
    this.camera = null
    this.st = { driver: 'canon', connected: false }
  }

  async startLiveView(onFrame: (jpeg: Buffer) => void): Promise<void> {
    const cam = this.requireCamera()
    await this.stopLiveView()
    cam.startLiveView()
    this.liveTimer = setInterval(() => {
      try {
        const img = cam.getLiveViewImage()
        if (!img) return
        onFrame(typeof img === 'string' ? Buffer.from(img.slice(img.indexOf(',') + 1), 'base64') : Buffer.from(img))
      } catch {
        // khung chưa sẵn sàng, bỏ qua
      }
    }, Math.round(1000 / this.liveFps))
  }

  async stopLiveView(): Promise<void> {
    if (this.liveTimer) clearInterval(this.liveTimer)
    this.liveTimer = null
    try {
      this.camera?.stopLiveView()
    } catch {
      /* bỏ qua */
    }
  }

  async capture(): Promise<Buffer> {
    const cam = this.requireCamera()
    const file = new Promise<string>((resolve, reject) => {
      const t = setTimeout(() => reject(new Error('Máy ảnh Canon không trả ảnh (kiểm tra lấy nét, pin, chế độ chụp)')), 20000)
      this.waiters.push((f) => {
        clearTimeout(t)
        resolve(f)
      })
    })
    cam.takePicture()
    const f = await file
    const buf = await fs.promises.readFile(f)
    fs.promises.unlink(f).catch(() => undefined)
    return buf
  }

  private requireCamera(): CanonCamera {
    if (!this.camera) throw new Error('Chưa kết nối máy ảnh Canon')
    return this.camera
  }
}

// Kiểu tối thiểu cho phần của gói napi-canon-cameras mà app dùng.
interface CanonFile {
  downloadToPath(dir: string): string
}
interface CanonCamera {
  description?: string
  connect(): void
  disconnect(): void
  setEventHandler(cb: (eventName: string, event: { file?: CanonFile }) => void): void
  setProperties(p: Record<number, unknown>): void
  startLiveView(): void
  stopLiveView(): void
  getLiveViewImage(): string | Uint8Array | null
  takePicture(): void
}
interface CanonSdk {
  Camera: { new (): CanonCamera; EventName: { DownloadRequest: string } }
  CameraProperty: { ID: { SaveTo: number } }
  Option: { SaveTo: { Host: unknown } }
  watchCameras?: () => void
}
