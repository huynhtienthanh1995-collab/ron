/** Bộ lọc màu dùng chung cho live view (CSS) và ảnh in (canvas ctx.filter). */
export interface PhotoFilter {
  id: string
  label: string
  css: string
}

export const FILTERS: PhotoFilter[] = [
  { id: 'none', label: 'Gốc', css: 'none' },
  { id: 'bw', label: 'Đen trắng', css: 'grayscale(1) contrast(1.1)' },
  { id: 'noir', label: 'Noir', css: 'grayscale(1) contrast(1.45) brightness(0.95)' },
  { id: 'film', label: 'Film', css: 'sepia(0.22) contrast(1.06) saturate(0.85) brightness(1.03)' },
  { id: 'warm', label: 'Ấm áp', css: 'sepia(0.18) saturate(1.2) brightness(1.04)' },
  { id: 'cool', label: 'Mát lạnh', css: 'saturate(0.9) hue-rotate(12deg) brightness(1.04)' },
  { id: 'vivid', label: 'Rực rỡ', css: 'saturate(1.35) contrast(1.08)' },
  { id: 'bright', label: 'Trong trẻo', css: 'brightness(1.08) contrast(0.93) saturate(1.06)' },
  { id: 'vintage', label: 'Cổ điển', css: 'sepia(0.5) contrast(0.95) brightness(1.05) saturate(0.8)' }
]

export function filterCss(id?: string): string {
  return FILTERS.find((f) => f.id === id)?.css ?? 'none'
}

/** Bộ lọc áp dụng lúc chụp: cố định thì dùng luôn, cho khách chọn thì bắt đầu từ bộ lọc chọn sẵn. */
export function startFilter(ev: { filterMode?: string; filter?: string } | null): string {
  if (!ev || !ev.filterMode || ev.filterMode === 'off') return 'none'
  return FILTERS.some((f) => f.id === ev.filter) ? ev.filter! : 'none'
}
