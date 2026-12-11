import path from 'node:path'
import type { CameraDriverKind, CameraStatus } from '@shared/types'
import { HelperDriver } from './helper'
import type { CameraDriver } from './types'

/**
 * Chọn và giữ driver máy ảnh hiện tại.
 * Canon và Sony qua USB: mỗi hãng một chương trình phụ viết bằng C++ trên SDK chính hãng
 * (native/canon-helper, native/sony-helper), nói chuyện qua giao thức JSON-lines.
 * Driver 'webcam' chạy hoàn toàn trong giao diện (getUserMedia); main process chỉ báo trạng thái.
 */
export class CameraManager {
  private driver: CameraDriver | null = null
  private kind: CameraDriverKind = 'webcam'

  constructor(private helperRoot: string) {}

  setKind(kind: CameraDriverKind): void {
    if (kind === this.kind && this.driver) return
    void this.driver?.disconnect()
    this.kind = kind
    this.driver = this.create(kind)
  }

  private create(kind: CameraDriverKind): CameraDriver | null {
    switch (kind) {
      case 'canon':
        return new HelperDriver('canon', path.join(this.helperRoot, 'canon', 'ronbooth-canon-helper.exe'))
      case 'sony':
        return new HelperDriver('sony', path.join(this.helperRoot, 'sony', 'ronbooth-sony-helper.exe'))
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
    if (!this.driver) return
    if (!this.driver.status().connected) await this.driver.connect()
    await this.driver.startLiveView(onFrame)
  }

  async stopLiveView(): Promise<void> {
    await this.driver?.stopLiveView()
  }

  async capture(): Promise<Buffer> {
    if (!this.driver) throw new Error('Webcam được chụp trực tiếp trong giao diện')
    if (!this.driver.status().connected) await this.driver.connect()
    return this.driver.capture()
  }
}
