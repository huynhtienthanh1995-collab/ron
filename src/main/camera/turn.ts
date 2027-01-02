import type { Turn } from '@shared/types'
import { exifOrientation } from '../web-album'

/**
 * Góc cần xoay thêm cho hình xem trước, suy từ ảnh vừa chụp.
 * Máy ảnh gắn dọc ghi thẻ xoay EXIF vào ảnh chụp nên ảnh tự đứng đúng, còn hình live view qua USB không có thẻ này nên nằm ngang.
 * `frame`: khung live view gần nhất. Máy đã tự xoay sẵn live view thì không xoay thêm.
 */
export function previewTurn(photo: Buffer, frame: { jpeg: Buffer; width: number; height: number } | null): Turn {
  const turn = ({ 3: 180, 6: 90, 8: 270 } as Record<number, Turn>)[exifOrientation(photo)] ?? 0
  if (!turn || !frame) return turn
  if (exifOrientation(frame.jpeg) > 1) return 0
  return turn !== 180 && frame.height > frame.width ? 0 : turn
}
