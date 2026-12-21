import type { CameraProp, CameraPropKey } from '@shared/camera-props'
import type { CameraDriverKind, CameraStatus } from '@shared/types'

/** Một driver máy ảnh chạy ở main process (máy ảnh rời qua USB). */
export interface CameraDriver {
  readonly kind: CameraDriverKind
  connect(): Promise<CameraStatus>
  disconnect(): Promise<void>
  status(): CameraStatus
  /** Bắt đầu đẩy khung hình live view (JPEG) qua onFrame. */
  startLiveView(onFrame: (jpeg: Buffer) => void): Promise<void>
  stopLiveView(): Promise<void>
  /** Chụp một tấm và trả về JPEG gốc. */
  capture(): Promise<Buffer>
  /** Thông số chụp (ISO, khẩu độ, tốc độ…), nếu driver hỗ trợ. */
  props?(): Promise<CameraProp[]>
  setProp?(key: CameraPropKey, value: string): Promise<CameraProp[]>
}
