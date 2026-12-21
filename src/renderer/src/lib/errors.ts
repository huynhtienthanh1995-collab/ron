/**
 * Câu báo lỗi gọn cho khách: bỏ phần "Error invoking remote method…", mã lỗi kỹ thuật (EDSDK 0x…),
 * chỉ giữ lời giải thích tiếng Việt và viết hoa chữ đầu.
 */
export function friendlyError(e: unknown): string {
  let s = String((e as Error)?.message ?? e)
  s = s.replace(/^Error invoking remote method '[^']+':\s*/, '').replace(/^(Error:\s*)+/, '')
  // "EDSDK 0x00008D01 (không lấy nét được)" → "không lấy nét được"
  const m = /^(?:EDSDK|CrSDK|Sony|Canon)?\s*0x[0-9a-f]+\s*\(([^)]+)\)\s*$/i.exec(s)
  if (m) s = m[1]
  s = s.replace(/\s*\b(?:EDSDK|CrSDK)\s+0x[0-9a-f]+\b/gi, '').replace(/[:\s]+$/, '').trim()
  if (!s) return 'Máy ảnh chưa chụp được'
  return s.charAt(0).toUpperCase() + s.slice(1)
}
