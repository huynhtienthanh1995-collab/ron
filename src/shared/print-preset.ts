/** Cài đặt in chọn ngay trong app cho máy in A4 (in báo). */
export type PrintQuality = 'fast' | 'normal' | 'high'
export type PrintMedia = 'plain' | 'inkjet' | 'glossy'
export interface PrintSetup {
  quality: PrintQuality
  media: PrintMedia
  /** true = in tràn viền, false = chừa lề trắng. */
  borderless: boolean
}
export type PresetKey = 'borderless' | 'duplex' | 'media' | 'quality'
/** ok = driver đã nhận; refused = driver có nhưng không nhận; none = driver không khai báo mục này. */
export type PresetState = 'ok' | 'refused' | 'none'
export type PresetResult = Partial<Record<PresetKey, PresetState>>

/** Mặc định cho in báo: giấy thường, chừa lề. */
export const DEFAULT_SETUP: PrintSetup = { quality: 'normal', media: 'plain', borderless: false }

export const QUALITY_LABEL: Record<PrintQuality, string> = { fast: 'Nhanh', normal: 'Thường', high: 'Đẹp' }
export const MEDIA_LABEL: Record<PrintMedia, string> = { plain: 'Giấy thường', inkjet: 'Giấy in phun (mờ)', glossy: 'Giấy ảnh bóng' }

/** Chỉ giữ các mục driver đã nhận, để giao diện không hiện mục chưa đặt được như là đã đặt. */
export function appliedSetup(want: PrintSetup, r: PresetResult): Partial<PrintSetup> {
  return {
    ...(r.quality === 'ok' ? { quality: want.quality } : {}),
    ...(r.media === 'ok' ? { media: want.media } : {}),
    ...(r.borderless === 'ok' ? { borderless: want.borderless } : {})
  }
}

/** Câu báo cho người dùng: mục nào đã đặt được, mục nào phải tự chỉnh trong bảng cài đặt driver. */
export function presetNote(want: PrintSetup, r: PresetResult, mac = false): string {
  const name: Record<PresetKey, string> = {
    quality: `chất lượng ${QUALITY_LABEL[want.quality]}`,
    media: MEDIA_LABEL[want.media].toLowerCase(),
    borderless: want.borderless ? 'in tràn viền' : 'chừa lề trắng',
    duplex: 'in một mặt'
  }
  const keys: PresetKey[] = ['quality', 'media', 'borderless', 'duplex']
  const done = keys.filter((k) => r[k] === 'ok').map((k) => name[k])
  // Máy không có in hai mặt tự động thì driver không khai báo mục này: không cần người dùng làm gì.
  const noDuplex = r.duplex === 'none'
  const todo = keys.filter((k) => r[k] !== 'ok' && !(k === 'duplex' && noDuplex)).map((k) => name[k])
  const a = (done.length ? `Đã đặt: ${done.join(', ')}.` : 'Driver không nhận mục nào.') + (noDuplex ? ' Driver không có mục in hai mặt.' : '')
  return todo.length ? `${a} Chưa xác nhận được: ${todo.join(', ')}. ${mac ? 'Driver trên Mac không có lựa chọn này, máy in sẽ dùng mặc định.' : 'Bấm Cài đặt driver… để kiểm tra các mục này.'}` : a
}
