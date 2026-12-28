import type { Settings, Turn } from './types'

/**
 * Góc xoay của hình xem trước: góc tự chọn riêng cho xem trước, không có thì lấy góc xoay chung cộng góc tự nhận từ ảnh chụp.
 * Webcam chụp thẳng từ hình xem trước nên hai hình luôn cùng góc xoay chung.
 */
export function liveTurn(c: Settings['camera']): Turn {
  const both = c.rotate ?? 0
  if (c.driver === 'webcam') return both
  return c.liveRotate ?? (((both + (c.previewTurn ?? 0)) % 360) as Turn)
}
