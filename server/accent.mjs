// Màu chủ đạo của sự kiện: giữ cho chữ trên nút luôn dễ đọc. Trang quản lý dùng lại inkOn() trong trình duyệt nên hàm này phải tự đủ.
export const DEFAULT_ACCENT = '#e8505b'
/** Bản app đầu tiên tự đổi chữ trên nút sang đen khi màu nhạt. Bản cũ hơn luôn dùng chữ trắng. */
export const INK_VERSION = '0.1.23'

/** Chữ trên nền màu này: đen hay trắng cho dễ đọc. */
export function inkOn(hex) {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const v = parseInt(hex.slice(i, i + 2), 16) / 255
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.3 ? '#111' : '#fff'
}

/** Làm đậm màu nhạt vừa đủ để chữ trắng đọc được, giữ nguyên tông màu. */
export function deepen(hex) {
  let out = hex
  for (let k = 0.98; inkOn(out) !== '#fff'; k -= 0.02) out = '#' + [1, 3, 5].map((i) => Math.round(parseInt(hex.slice(i, i + 2), 16) * k).toString(16).padStart(2, '0')).join('')
  return out
}
