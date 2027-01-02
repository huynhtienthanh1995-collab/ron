/** Chất lượng in cho máy in A4 (in báo). */
export type PrintQuality = 'fast' | 'normal' | 'high'
export type PresetKey = 'borderless' | 'duplex' | 'media' | 'quality'
/** ok = driver đã nhận; refused = driver có nhưng không nhận; none = driver không khai báo mục này với Windows. */
export type PresetState = 'ok' | 'refused' | 'none'
export type PresetResult = Partial<Record<PresetKey, PresetState>>

export const QUALITY_LABEL: Record<PrintQuality, string> = { fast: 'Nhanh', normal: 'Thường', high: 'Đẹp' }

/** Câu báo cho người dùng: mục nào đã đặt được, mục nào phải tự chỉnh trong bảng cài đặt driver. */
export function presetNote(quality: PrintQuality, r: PresetResult, mac = false): string {
  const name: Record<PresetKey, string> = {
    quality: `chất lượng ${QUALITY_LABEL[quality]}`,
    media: 'giấy thường',
    borderless: 'tắt tràn viền',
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
