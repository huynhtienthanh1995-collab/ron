/** Thông số chụp chỉnh từ app: đổi mã thô của SDK Canon/Sony ra chữ dễ đọc. */

export type CameraPropKey = 'mode' | 'iso' | 'av' | 'tv' | 'ev' | 'wb' | 'kelvin' | 'tint'

export const PROP_LABELS: Record<CameraPropKey, string> = {
  mode: 'Chế độ chụp',
  iso: 'ISO',
  av: 'Khẩu độ',
  tv: 'Tốc độ màn trập',
  ev: 'Bù sáng',
  wb: 'Cân bằng trắng',
  kelvin: 'Nhiệt độ màu (K)',
  tint: 'Tint (xanh lá ↔ hồng)'
}

/** Tint trục G/M của Canon: số dương lệch hồng (M), số âm lệch xanh lá (G). Đã thử trên EOS M50. */
export function tintLabel(v: number): string {
  return v === 0 ? '0' : v > 0 ? `M${v} (hồng)` : `G${-v} (xanh lá)`
}

/** Mã "Nhiệt độ màu" trong mục cân bằng trắng của từng hãng. */
export const KELVIN_WB = { canon: 9, sony: 0x100 } as const

export interface CameraProp {
  key: CameraPropKey
  /** Giá trị hiện tại (mã gửi lại cho máy khi đổi). */
  value: string
  label: string
  options: { value: string; label: string }[]
  writable: boolean
}

/** Phản hồi thô của helper: mã số. */
export interface RawProp {
  key: CameraPropKey
  value: number
  options: number[]
  writable?: boolean
}

const hexLabel = (v: number): string => `0x${(v >>> 0).toString(16)}`

// ---------- Canon EDSDK ----------
const CANON_ISO: Record<number, string> = {
  0x00: 'Auto', 0x28: '6', 0x30: '12', 0x38: '25', 0x40: '50', 0x48: '100', 0x4b: '125', 0x4d: '160', 0x50: '200', 0x53: '250',
  0x55: '320', 0x58: '400', 0x5b: '500', 0x5d: '640', 0x60: '800', 0x63: '1000', 0x65: '1250', 0x68: '1600', 0x6b: '2000',
  0x6d: '2500', 0x70: '3200', 0x73: '4000', 0x75: '5000', 0x78: '6400', 0x7b: '8000', 0x7d: '10000', 0x80: '12800',
  0x83: '16000', 0x85: '20000', 0x88: '25600', 0x8b: '32000', 0x8d: '40000', 0x90: '51200', 0x93: '64000', 0x95: '80000',
  0x98: '102400'
}
const CANON_AV: Record<number, string> = {
  0x08: '1', 0x0b: '1.1', 0x0c: '1.2', 0x0d: '1.2', 0x10: '1.4', 0x13: '1.6', 0x14: '1.8', 0x15: '1.8', 0x18: '2', 0x1b: '2.2',
  0x1c: '2.5', 0x1d: '2.5', 0x20: '2.8', 0x23: '3.2', 0x24: '3.5', 0x25: '3.5', 0x28: '4', 0x2b: '4.5', 0x2c: '4.5', 0x2d: '5',
  0x30: '5.6', 0x33: '6.3', 0x34: '6.7', 0x35: '7.1', 0x38: '8', 0x3b: '9', 0x3c: '9.5', 0x3d: '10', 0x40: '11', 0x43: '13',
  0x44: '13', 0x45: '14', 0x48: '16', 0x4b: '18', 0x4c: '19', 0x4d: '20', 0x50: '22', 0x53: '25', 0x54: '27', 0x55: '29',
  0x58: '32', 0x5b: '36', 0x5c: '38', 0x5d: '40', 0x60: '45', 0x63: '51', 0x64: '54', 0x65: '57', 0x68: '64', 0x6b: '72',
  0x6c: '76', 0x6d: '80', 0x70: '91'
}
const CANON_TV: Record<number, string> = {
  0x0c: 'Bulb', 0x10: '30"', 0x13: '25"', 0x14: '20"', 0x15: '20"', 0x18: '15"', 0x1b: '13"', 0x1c: '10"', 0x1d: '10"',
  0x20: '8"', 0x23: '6"', 0x24: '6"', 0x25: '5"', 0x28: '4"', 0x2b: '3.2"', 0x2c: '3"', 0x2d: '2.5"', 0x30: '2"', 0x33: '1.6"',
  0x34: '1.5"', 0x35: '1.3"', 0x38: '1"', 0x3b: '0.8"', 0x3c: '0.7"', 0x3d: '0.6"', 0x40: '0.5"', 0x43: '0.4"', 0x44: '0.3"',
  0x45: '0.3"', 0x48: '1/4', 0x4b: '1/5', 0x4c: '1/6', 0x4d: '1/6', 0x50: '1/8', 0x53: '1/10', 0x54: '1/10', 0x55: '1/13',
  0x58: '1/15', 0x5b: '1/20', 0x5c: '1/20', 0x5d: '1/25', 0x60: '1/30', 0x63: '1/40', 0x64: '1/45', 0x65: '1/50', 0x68: '1/60',
  0x6b: '1/80', 0x6c: '1/90', 0x6d: '1/100', 0x70: '1/125', 0x73: '1/160', 0x74: '1/180', 0x75: '1/200', 0x78: '1/250',
  0x7b: '1/320', 0x7c: '1/350', 0x7d: '1/400', 0x80: '1/500', 0x83: '1/640', 0x84: '1/750', 0x85: '1/800', 0x88: '1/1000',
  0x8b: '1/1250', 0x8c: '1/1500', 0x8d: '1/1600', 0x90: '1/2000', 0x93: '1/2500', 0x94: '1/3000', 0x95: '1/3200',
  0x98: '1/4000', 0x9b: '1/5000', 0x9c: '1/6000', 0x9d: '1/6400', 0xa0: '1/8000'
}
const CANON_WB: Record<number, string> = {
  0: 'Tự động', 1: 'Nắng', 2: 'Nhiều mây', 3: 'Đèn sợi đốt', 4: 'Đèn huỳnh quang', 5: 'Đèn flash', 6: 'Tuỳ chỉnh', 8: 'Bóng râm',
  9: 'Nhiệt độ màu', 23: 'Tự động (ưu tiên trắng)'
}
const CANON_MODE: Record<number, string> = {
  0: 'P', 1: 'Tv', 2: 'Av', 3: 'M', 4: 'Bulb', 5: 'A-DEP', 6: 'DEP', 7: 'C1', 8: 'Khoá', 9: 'Xanh (Auto)', 10: 'Đêm',
  11: 'Thể thao', 12: 'Chân dung', 13: 'Phong cảnh', 14: 'Cận cảnh', 15: 'Tắt đèn', 16: 'C2', 17: 'C3', 19: 'Auto sáng tạo',
  20: 'Movie', 22: 'Auto thông minh', 23: 'Scene', 25: 'Fv'
}

/** Bù sáng Canon: số có dấu 8 bit, đơn vị 1/8 EV (3 ≈ 1/3, 5 ≈ 2/3). */
export function canonEv(v: number): string {
  const n = (v << 24) >> 24
  if (n === 0) return '0'
  const sign = n > 0 ? '+' : '-'
  const a = Math.abs(n)
  const whole = Math.floor(a / 8)
  const frac = { 0: '', 3: '1/3', 4: '1/2', 5: '2/3' }[a % 8] ?? ''
  return `${sign}${whole ? whole : ''}${whole && frac ? ' ' : ''}${frac}`
}

function canonLabel(key: CameraPropKey, v: number): string {
  switch (key) {
    case 'iso': return CANON_ISO[v] ?? hexLabel(v)
    case 'av': return CANON_AV[v] ? `f/${CANON_AV[v]}` : hexLabel(v)
    case 'tv': return CANON_TV[v] ?? hexLabel(v)
    case 'ev': return canonEv(v)
    case 'wb': return CANON_WB[v] ?? `Khác (${v})`
    case 'mode': return CANON_MODE[v] ?? `Khác (${v})`
    case 'kelvin': return `${v}K`
    case 'tint': return tintLabel(v)
  }
}

// ---------- Sony Camera Remote SDK ----------
const SONY_MODE: Record<number, string> = {
  0x1: 'M', 0x2: 'P', 0x3: 'A', 0x4: 'S', 0x8000: 'Auto', 0x8001: 'Auto+', 0x8020: 'MR'
}
const SONY_WB: Record<number, string> = {
  0x0: 'Tự động', 0x11: 'Nắng', 0x12: 'Bóng râm', 0x13: 'Nhiều mây', 0x14: 'Đèn sợi đốt', 0x20: 'Huỳnh quang', 0x21: 'Huỳnh quang ấm',
  0x22: 'Huỳnh quang lạnh', 0x23: 'Huỳnh quang trắng', 0x24: 'Huỳnh quang ban ngày', 0x30: 'Đèn flash', 0x100: 'Nhiệt độ màu',
  0x101: 'Tuỳ chỉnh 1', 0x102: 'Tuỳ chỉnh 2', 0x103: 'Tuỳ chỉnh 3', 0x104: 'Tuỳ chỉnh'
}

export function sonyLabel(key: CameraPropKey, v: number): string {
  switch (key) {
    case 'iso': {
      const iso = v & 0xffffff
      return iso === 0xffffff ? 'Auto' : String(iso)
    }
    case 'av':
      return v >= 0xfffd ? '--' : `f/${Number((v / 100).toFixed(1))}`
    case 'tv': {
      if (v === 0) return 'Bulb'
      if (v >>> 0 === 0xffffffff) return '--'
      const num = (v >>> 16) & 0xffff
      const den = v & 0xffff
      if (!den) return hexLabel(v)
      if (num === 1 && den > 1) return `1/${den}`
      return `${Number((num / den).toFixed(1))}"`
    }
    case 'ev': {
      const n = (v << 16) >> 16
      return n === 0 ? '0' : `${n > 0 ? '+' : ''}${Number((n / 1000).toFixed(1))}`
    }
    case 'wb': return SONY_WB[v] ?? `Khác (${v})`
    case 'mode': return SONY_MODE[v] ?? `Khác (0x${v.toString(16)})`
    case 'kelvin': return `${v}K`
    case 'tint': return tintLabel(v)
  }
}

// ---------- Panasonic Lumix (mã theo libgphoto2) ----------
const LUMIX_WB: Record<number, string> = {
  0x2: 'Tự động', 0x4: 'Nắng', 0x5: 'Huỳnh quang', 0x6: 'Đèn sợi đốt', 0x7: 'Đèn flash', 0x8008: 'Nhiều mây', 0x8009: 'Cân trắng tay',
  0x800a: 'Đen trắng', 0x800b: 'Tuỳ chỉnh 1', 0x800c: 'Tuỳ chỉnh 2', 0x800d: 'Tuỳ chỉnh 3', 0x800e: 'Tuỳ chỉnh 4', 0x800f: 'Bóng râm',
  0x8010: 'Nhiệt độ màu 1', 0x8011: 'Nhiệt độ màu 2', 0x8012: 'Nhiệt độ màu 3', 0x8013: 'Nhiệt độ màu 4', 0x8014: 'Tự động (lạnh)',
  0x8015: 'Tự động (ấm)'
}
/** Số của Lumix để dấu âm ở bit cao nhất của 16 bit. */
const signBit = (v: number): number => (v & 0x8000 ? -(v & 0x7fff) : v)

export function lumixLabel(key: CameraPropKey, v: number): string {
  switch (key) {
    // Các giá trị sát 0xFFFFFFFF là những kiểu ISO tự động.
    case 'iso': return v === 0xffffffff ? 'Auto' : v >= 0xfffffff0 ? `Auto (${0xffffffff - v})` : String(v)
    case 'av': return v === 0 || v >= 0xfff0 ? '--' : `f/${Number((v / 10).toFixed(1))}`
    case 'tv': {
      if (v === 0xffffffff) return 'Bulb'
      if (v === 0) return '--'
      // Bit cao nhất: số giây x 1000; không có: mẫu số x 1000.
      if (v >= 0x80000000) return `${Number(((v - 0x80000000) / 1000).toFixed(1))}"`
      return `1/${Number((v / 1000).toFixed(1))}`
    }
    case 'ev': {
      // Đơn vị 1/3 EV
      const n = signBit(v)
      const a = Math.abs(n)
      const text = [Math.floor(a / 3) || '', ['', '1/3', '2/3'][a % 3]].filter(Boolean).join(' ')
      return n === 0 ? '0' : `${n > 0 ? '+' : '-'}${text}`
    }
    case 'wb': return LUMIX_WB[v] ?? `Khác (0x${v.toString(16)})`
    case 'mode': return hexLabel(v)
    case 'kelvin': return `${v}K`
    case 'tint': return tintLabel(signBit(v))
  }
}

/** Đổi phản hồi thô của helper ra danh sách để hiện trên giao diện. */
export function describeProps(brand: 'canon' | 'sony' | 'lumix', raw: RawProp[]): CameraProp[] {
  const fmt = brand === 'canon' ? canonLabel : brand === 'lumix' ? lumixLabel : sonyLabel
  const order: CameraPropKey[] = ['mode', 'iso', 'av', 'tv', 'ev', 'wb', 'kelvin', 'tint']
  return raw
    .filter((p) => order.includes(p.key))
    .sort((a, b) => order.indexOf(a.key) - order.indexOf(b.key))
    .map((p) => {
      const seen = new Set<string>()
      // Nhiệt độ màu: SDK thường không gửi danh sách (hoặc gửi dạng khoảng), nên tự tạo 2500–10000K, bước 100.
      const raw =
        p.key === 'kelvin' && p.options.length < 4 ? Array.from({ length: 76 }, (_, i) => 2500 + i * 100) : p.options
      const options = raw
        .map((o) => ({ value: String(o), label: fmt(p.key, o) }))
        .filter((o) => (seen.has(o.label) ? false : (seen.add(o.label), true)))
      return {
        key: p.key,
        value: String(p.value),
        label: fmt(p.key, p.value),
        options,
        // Chế độ chụp trên Canon do nút xoay trên máy quyết định.
        writable: p.key !== 'mode' && (p.writable ?? true) && options.length > 1
      }
    })
}
