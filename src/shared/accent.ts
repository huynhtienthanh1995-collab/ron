export const DEFAULT_ACCENT = '#e8505b'

/** Chữ trên nền màu này: đen hay trắng cho dễ đọc. Cùng cách tính với server/accent.mjs. */
export function inkOn(hex: string): '#111' | '#fff' {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const v = parseInt(hex.slice(i, i + 2), 16) / 255
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.3 ? '#111' : '#fff'
}

/** Biến CSS màu chủ đạo của sự kiện cho các màn hình khách. */
export function accentVars(color: string | undefined): Record<string, string> {
  const accent = color || DEFAULT_ACCENT
  return { '--accent': accent, '--ink': inkOn(accent) }
}
