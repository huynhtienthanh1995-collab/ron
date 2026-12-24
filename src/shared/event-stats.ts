import type { SessionRecord } from './types'

/** Số liệu một sự kiện trên một booth. Chỉ có con số, không có ảnh của khách. */
export interface EventStats {
  id: string
  name: string
  date: string
  /** Đang là sự kiện chạy trên booth. */
  current: boolean
  sessions: number
  /** Trong đó khách gửi ảnh từ điện thoại. */
  phone: number
  /** Số GIF và Boomerang, gồm cả GIF ghép từ khung nhiều ảnh. */
  gifs: number
  /** Số ảnh đơn đã chụp (không tính ảnh khách gửi từ điện thoại). */
  photos: number
  prints: number
  printLimit: number
  /** Lượt gần nhất, 0 là chưa có. */
  lastAt: number
}

export type SessionCount = Pick<EventStats, 'sessions' | 'phone' | 'gifs' | 'photos' | 'prints' | 'lastAt'>

export function countSession(s: SessionRecord): SessionCount {
  const phone = s.source === 'phone'
  return {
    sessions: 1,
    phone: phone ? 1 : 0,
    gifs: s.kind === 'gif' || s.kind === 'boomerang' || s.gifFile ? 1 : 0,
    photos: phone ? 0 : (s.photoFiles?.length ?? 0),
    prints: s.printed || 0,
    lastAt: s.createdAt || 0
  }
}

export function sumCounts(list: Iterable<SessionCount>): SessionCount {
  const t: SessionCount = { sessions: 0, phone: 0, gifs: 0, photos: 0, prints: 0, lastAt: 0 }
  for (const c of list) {
    t.sessions += c.sessions
    t.phone += c.phone
    t.gifs += c.gifs
    t.photos += c.photos
    t.prints += c.prints
    t.lastAt = Math.max(t.lastAt, c.lastAt)
  }
  return t
}
