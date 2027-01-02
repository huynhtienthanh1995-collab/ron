import path from 'node:path'
import type { CameraProp, CameraPropKey } from '@shared/camera-props'
import type { CameraDriverKind, CameraStatus } from '@shared/types'
import { GPhotoDriver } from './gphoto'
import { HelperDriver } from './helper'
import type { CameraDriver } from './types'

/**
 * Chọn và giữ driver máy ảnh hiện tại.
 * Canon và Sony qua USB: mỗi hãng một chương trình phụ viết bằng C++ trên SDK chính hãng
 * (native/canon-helper, native/sony-helper), nói chuyện qua giao thức JSON-lines.
 * Lumix trên Windows cũng có chương trình phụ (native/lumix-helper) nhưng không cần SDK; trên Mac dùng gphoto2.
 * Driver 'webcam' chạy hoàn toàn trong giao diện (getUserMedia); main process chỉ báo trạng thái.
 */
export class CameraManager {
  private driver: CameraDriver | null = null
  private kind: CameraDriverKind = 'webcam'
  /** Người nhận hình: màn hình booth và người xem từ xa. Máy ảnh chỉ chạy một luồng live view chung cho cả hai. */
  private local: ((jpeg: Buffer) => void) | null = null
  private watcher: ((jpeg: Buffer) => void) | null = null
  /** Bật/tắt live view lần lượt, để hai bên không mở chồng lên nhau. */
  private lane: Promise<unknown> = Promise.resolve()

  constructor(private helperRoot: string) {}

  setKind(kind: CameraDriverKind): void {
    if (kind === this.kind && this.driver) return
    void this.driver?.disconnect()
    this.lastFrame = null
    this.kind = kind
    this.driver = this.create(kind)
  }

  private create(kind: CameraDriverKind): CameraDriver | null {
    switch (kind) {
      case 'canon':
        return new HelperDriver('canon', helperPath(this.helperRoot, 'canon'))
      case 'sony':
        return new HelperDriver('sony', helperPath(this.helperRoot, 'sony'))
      case 'lumix':
        return new HelperDriver('lumix', helperPath(this.helperRoot, 'lumix'))
      case 'gphoto2':
        return new GPhotoDriver()
      default:
        return null
    }
  }

  status(): CameraStatus {
    if (!this.driver) return { driver: 'webcam', connected: true, message: 'Webcam / HDMI capture' }
    return this.driver.status()
  }

  async connect(): Promise<CameraStatus> {
    if (!this.driver) return this.status()
    return this.driver.connect()
  }

  async disconnect(): Promise<void> {
    await this.driver?.disconnect()
  }

  async startLiveView(onFrame: (jpeg: Buffer) => void): Promise<void> {
    this.local = onFrame
    await this.queue(async () => {
      if (!this.driver) return
      if (!this.driver.status().connected) await this.driver.connect()
      await this.driver.startLiveView(this.fan)
    })
  }

  async stopLiveView(): Promise<void> {
    this.local = null
    await this.queue(() => this.stopIfIdle())
  }

  /** Xem ké live view từ xa. Màn hình booth đang chạy live view thì dùng chung, không mở lại. */
  async watch(onFrame: (jpeg: Buffer) => void): Promise<void> {
    this.watcher = onFrame
    await this.queue(async () => {
      if (!this.driver?.status().connected) throw new Error('Máy ảnh chưa kết nối.')
      if (!this.local && this.watcher) await this.driver.startLiveView(this.fan)
    })
  }

  async unwatch(): Promise<void> {
    if (!this.watcher) return
    this.watcher = null
    await this.queue(() => this.stopIfIdle())
  }

  /** Khung live view gần nhất của máy ảnh rời. */
  lastFrame: Buffer | null = null

  private fan = (jpeg: Buffer): void => {
    this.lastFrame = jpeg
    this.local?.(jpeg)
    this.watcher?.(jpeg)
  }

  private async stopIfIdle(): Promise<void> {
    if (!this.local && !this.watcher) await this.driver?.stopLiveView()
  }

  private queue(job: () => Promise<void>): Promise<void> {
    const run = this.lane.then(job)
    this.lane = run.catch(() => undefined)
    return run
  }

  async props(): Promise<CameraProp[]> {
    if (!this.driver?.props) return []
    return this.driver.props()
  }

  async setProp(key: CameraPropKey, value: string): Promise<CameraProp[]> {
    if (!this.driver?.setProp) throw new Error('Máy ảnh này không chỉnh thông số được từ app')
    return this.driver.setProp(key, value)
  }

  async capture(): Promise<Buffer> {
    if (!this.driver) throw new Error('Webcam được chụp trực tiếp trong giao diện')
    if (!this.driver.status().connected) await this.driver.connect()
    return this.driver.capture()
  }
}

/** Đường dẫn chương trình điều khiển máy ảnh theo hệ điều hành (.exe trên Windows). */
export function helperPath(root: string, brand: 'canon' | 'sony' | 'lumix', platform: NodeJS.Platform = process.platform): string {
  const exe = `ronbooth-${brand}-helper${platform === 'win32' ? '.exe' : ''}`
  return path.join(root, brand, exe)
}
