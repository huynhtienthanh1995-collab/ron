import type { Settings, Turn } from './types'

/** Góc xoay của hình xem trước: góc cài tay cộng góc tự nhận từ ảnh chụp. Webcam không có thẻ xoay nên chỉ dùng góc cài tay. */
export function liveTurn(c: Settings['camera']): Turn {
  return (((c.rotate ?? 0) + (c.driver === 'webcam' ? 0 : (c.previewTurn ?? 0))) % 360) as Turn
}
