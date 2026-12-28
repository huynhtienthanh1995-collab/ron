import type { BoothEvent, SessionRecord, Template } from './types'

export interface EventReport {
  eventId: string
  eventName: string
  date: string
  sessions: number
  boothSessions: number
  phoneSessions: number
  /** Số bản đã in (tính cả in lại). */
  prints: number
  /** Lượt có in ít nhất 1 bản. */
  printedSessions: number
  photos: number
  printLimit: number
  firstAt?: number
  lastAt?: number
  byTemplate: { templateId: string; name: string; paper: string; sessions: number; prints: number }[]
  /** Theo giờ trong ngày (0–23): số lượt và số bản in. */
  byHour: { hour: number; sessions: number; prints: number }[]
  byDay: { day: string; sessions: number; prints: number }[]
}

const pad = (n: number): string => String(n).padStart(2, '0')
export const dayKey = (t: number): string => {
  const d = new Date(t)
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

export function buildReport(ev: BoothEvent, sessions: SessionRecord[], templates: Template[]): EventReport {
  const tplMap = new Map(templates.map((t) => [t.id, t]))
  const byTpl = new Map<string, { sessions: number; prints: number }>()
  const byHour = Array.from({ length: 24 }, (_, hour) => ({ hour, sessions: 0, prints: 0 }))
  const byDay = new Map<string, { sessions: number; prints: number }>()
  let prints = 0
  let photos = 0
  let printedSessions = 0
  let phone = 0
  for (const s of sessions) {
    prints += s.printed
    photos += s.photoFiles.length
    if (s.printed > 0) printedSessions++
    if (s.source === 'phone') phone++
    const t = byTpl.get(s.templateId) ?? { sessions: 0, prints: 0 }
    t.sessions++
    t.prints += s.printed
    byTpl.set(s.templateId, t)
    const h = byHour[new Date(s.createdAt).getHours()]
    h.sessions++
    h.prints += s.printed
    const k = dayKey(s.createdAt)
    const d = byDay.get(k) ?? { sessions: 0, prints: 0 }
    d.sessions++
    d.prints += s.printed
    byDay.set(k, d)
  }
  const times = sessions.map((s) => s.createdAt)
  return {
    eventId: ev.id,
    eventName: ev.name,
    date: ev.date,
    sessions: sessions.length,
    boothSessions: sessions.length - phone,
    phoneSessions: phone,
    prints,
    printedSessions,
    photos,
    printLimit: ev.printLimit,
    firstAt: times.length ? Math.min(...times) : undefined,
    lastAt: times.length ? Math.max(...times) : undefined,
    byTemplate: [...byTpl.entries()]
      .map(([id, v]) => ({ templateId: id, name: tplMap.get(id)?.name ?? (id ? 'Khung đã xoá' : 'Không khung'), paper: tplMap.get(id)?.paper ?? '', ...v }))
      .sort((a, b) => b.sessions - a.sessions),
    byHour,
    byDay: [...byDay.entries()].map(([day, v]) => ({ day, ...v })).sort((a, b) => a.day.localeCompare(b.day))
  }
}

const csvCell = (v: string | number): string => {
  const s = String(v)
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

/** Bảng CSV: một dòng mỗi sự kiện, kèm dòng tổng. */
export function reportCsv(reports: EventReport[]): string {
  const head = ['Sự kiện', 'Ngày', 'Lượt chụp', 'Chụp tại booth', 'Gửi từ điện thoại', 'Lượt có in', 'Số bản in', 'Giới hạn in', 'Số ảnh đơn']
  const rows = reports.map((r) => [r.eventName, r.date, r.sessions, r.boothSessions, r.phoneSessions, r.printedSessions, r.prints, r.printLimit || '', r.photos])
  const sum = (i: number): number => rows.reduce((a, r) => a + Number(r[i] || 0), 0)
  rows.push(['TỔNG', '', sum(2), sum(3), sum(4), sum(5), sum(6), '', sum(8)])
  return [head, ...rows].map((r) => r.map(csvCell).join(',')).join('\n') + '\n'
}
