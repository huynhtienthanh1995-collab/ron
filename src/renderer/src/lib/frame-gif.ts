import { designSize } from '@shared/layout'
import type { BoothEvent, Template } from '@shared/types'
import { dressPhoto, loadImage, type Look } from './compose'
import { buildGif } from './gif'

/** Lượt chụp này có tạo thêm GIF từ các ảnh của khung không. */
export function wantsFrameGif(ev: Pick<BoothEvent, 'frameGif'> | null, photos: string[]): boolean {
  return ev?.frameGif !== false && photos.filter(Boolean).length > 1
}

/**
 * GIF nối lần lượt các ảnh đã chụp cho khung, cùng bộ lọc, làm mịn da và phông xanh như ảnh in.
 * Tỉ lệ theo ảnh phủ của ảnh động (nếu có), không thì theo ô ảnh đầu tiên, đúng phần khách thấy lúc canh dáng.
 */
export async function buildFrameGif(tpl: Template, photos: string[], ev: Pick<BoothEvent, 'motionOverlayPath'> | null, look: Look): Promise<string> {
  const src = ev?.motionOverlayPath ? await window.ronbooth.templates.readOverlay(ev.motionOverlayPath) : null
  const overlay = src ? await loadImage(src) : null
  const d = designSize(tpl.paper, tpl.orientation)
  const s = tpl.slots[0]
  const aspect = overlay ? overlay.naturalWidth / overlay.naturalHeight : (s.w * d.width) / (s.h * d.height)
  // Cạnh dài tối đa 960 px để file nhẹ, tải nhanh qua điện thoại.
  const width = Math.round(Math.min(720, 960 * aspect))
  const height = Math.round(width / aspect)
  const frames: string[] = []
  for (const p of photos.filter(Boolean)) {
    frames.push(dressPhoto(await loadImage(p), width, height, look).toDataURL('image/jpeg', 0.95))
    // Nhường luồng giao diện giữa các ảnh.
    await new Promise((r) => setTimeout(r, 0))
  }
  return buildGif({ frames, kind: 'gif', width, aspect, overlay })
}
