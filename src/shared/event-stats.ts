import type { SessionRecord, Template } from './types'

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
  /** Số của từng ngày có khách, ngày mới trước. */
  days: DayStats[]
}

/** Số liệu một ngày (giờ Việt Nam): lượt và ảnh theo ngày chụp, tờ in theo ngày in. */
export interface DayStats extends SessionCount {
  day: string
}

/** Tình trạng booth gửi lên máy chủ mỗi vài giây và bị giới hạn dung lượng, nên chỉ gửi chừng này ngày. */
export const EVENT_DAYS_MAX = 60
export const TOTAL_DAYS_MAX = 200

export type SessionCount = Pick<EventStats, 'sessions' | 'phone' | 'gifs' | 'photos' | 'prints' | 'lastAt'>

/** Ngày theo giờ Việt Nam, không phụ thuộc múi giờ đặt trên máy booth. */
export const vnDayKey = (t: number): string => new Date(t + 7 * 3600000).toISOString().slice(0, 10)

/** Ghi thêm số tờ vừa in vào lượt chụp, kèm ngày in. */
export function addPrinted(s: SessionRecord, copies: number, now: number): Pick<SessionRecord, 'printed' | 'printDays'> {
  const day = vnDayKey(now)
  return { printed: s.printed + copies, printDays: { ...s.printDays, [day]: (s.printDays?.[day] ?? 0) + copies } }
}

/** Chia một lượt theo ngày. Tờ in không rõ ngày thì tính vào ngày chụp. */
export function countSessionDays(s: SessionRecord): DayStats[] {
  const total = countSession(s)
  const shot = vnDayKey(total.lastAt)
  const days = new Map<string, DayStats>([[shot, { ...total, day: shot }]])
  for (const [day, n] of Object.entries(s.printDays ?? {})) {
    if (day === shot) continue
    days.get(shot)!.prints -= n
    days.set(day, { day, sessions: 0, phone: 0, gifs: 0, photos: 0, prints: n, lastAt: 0 })
  }
  return [...days.values()]
}

/** Một lượt chụp đã chia theo ngày, kèm khung đã dùng. */
export interface CountedSession {
  templateId: string
  days: DayStats[]
}

/** Báo cáo của một sự kiện để xem từ xa. Chỉ có con số và tên khung, không có ảnh của khách. */
export interface ShotReport extends SessionCount {
  /** Trống là cả sự kiện. */
  day: string
  /** Lượt chụp trong ngày có in ít nhất 1 tờ trong ngày. */
  printed: number
  /** Lượt đầu tiên, 0 là chưa có. */
  firstAt: number
  byTemplate: { name: string; paper: string; sessions: number; prints: number }[]
  /** Số lượt chụp theo giờ Việt Nam, 24 số. */
  byHour: number[]
}

export function shotReport(list: Iterable<CountedSession>, templates: Template[], day: string): ShotReport {
  const names = new Map(templates.map((t) => [t.id, t]))
  const byTemplate = new Map<string, ShotReport['byTemplate'][number]>()
  const byHour: number[] = Array(24).fill(0)
  const parts: SessionCount[] = []
  let printed = 0
  let firstAt = 0
  for (const s of list) {
    const part = sumCounts(day ? s.days.filter((d) => d.day === day) : s.days)
    if (!part.sessions && !part.prints) continue
    parts.push(part)
    if (part.sessions) {
      if (part.prints > 0) printed++
      byHour[new Date(part.lastAt + 7 * 3600000).getUTCHours()]++
      firstAt = firstAt ? Math.min(firstAt, part.lastAt) : part.lastAt
    }
    const known = names.get(s.templateId)
    const t = byTemplate.get(s.templateId) ?? { name: known?.name ?? 'Khung đã xoá', paper: known?.paper ?? '', sessions: 0, prints: 0 }
    t.sessions += part.sessions
    t.prints += part.prints
    byTemplate.set(s.templateId, t)
  }
  return { ...sumCounts(parts), day, printed, firstAt, byTemplate: [...byTemplate.values()].sort((a, b) => b.sessions - a.sessions || b.prints - a.prints), byHour }
}

/** Cộng theo ngày, ngày mới trước. */
export function sumDays(list: Iterable<DayStats>): DayStats[] {
  const by = new Map<string, DayStats[]>()
  for (const d of list) {
    const l = by.get(d.day)
    if (l) l.push(d)
    else by.set(d.day, [d])
  }
  return [...by].map(([day, l]) => ({ day, ...sumCounts(l) })).sort((a, b) => b.day.localeCompare(a.day))
}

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
