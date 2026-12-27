import fs from 'node:fs'
import path from 'node:path'
import { countSessionDays, EVENT_DAYS_MAX, sumCounts, shotReport, sumDays, TOTAL_DAYS_MAX, type CountedSession, type EventStats, type ShotReport } from '@shared/event-stats'
import type { SessionRecord } from '@shared/types'
import type { Store } from './store'

const EVENTS_MAX = 40
const BATCH = 20

const counted = (rec: SessionRecord): CountedSession => ({ templateId: rec.templateId, days: countSessionDays(rec) })

interface Entry {
  counts: Map<string, CountedSession>
  ready: Promise<void>
}

/**
 * Đếm lượt chụp, ảnh, tờ in theo sự kiện. Mỗi sự kiện chỉ đọc ổ đĩa một lần, theo từng nhóm nhỏ để không
 * làm khựng màn chụp; sau đó cộng dần theo từng lượt lưu mới.
 */
export class EventCounter {
  private cache = new Map<string, Entry>()

  constructor(private readonly store: Store) {
    store.onSession = (rec) => this.cache.get(rec.eventId)?.counts.set(rec.id, counted(rec))
  }

  /** Vừa xoá lượt chụp: lần sau đọc lại từ ổ đĩa. */
  forget(eventId: string): void {
    this.cache.delete(eventId)
  }

  private entry(eventId: string): Entry {
    let e = this.cache.get(eventId)
    if (!e) {
      const counts = new Map<string, CountedSession>()
      e = { counts, ready: this.load(eventId, counts) }
      this.cache.set(eventId, e)
    }
    return e
  }

  private async load(eventId: string, counts: Map<string, CountedSession>): Promise<void> {
    const dir = this.store.eventDir(eventId)
    const ids = await fs.promises.readdir(dir).catch(() => [] as string[])
    for (let i = 0; i < ids.length; i += BATCH) {
      await Promise.all(
        ids.slice(i, i + BATCH).map(async (id) => {
          try {
            const rec = JSON.parse(await fs.promises.readFile(path.join(dir, id, 'session.json'), 'utf8')) as SessionRecord
            // Lượt vừa lưu trong lúc đang đọc thì số mới hơn đã có sẵn.
            if (!counts.has(rec.id)) counts.set(rec.id, counted(rec))
          } catch {
            // Thư mục lạ hoặc file hỏng: bỏ qua, giống báo cáo trong Admin.
          }
        })
      )
    }
  }

  /** Báo cáo một sự kiện theo khung và theo giờ; `day` trống là cả sự kiện. */
  async report(eventId: string, day: string): Promise<ShotReport> {
    const e = this.entry(eventId)
    await e.ready
    return shotReport(e.counts.values(), this.store.listTemplates(), day)
  }

  /** Sự kiện đang chạy đứng đầu, rồi tới các sự kiện mới tạo; bỏ sự kiện chưa có lượt nào. */
  async list(): Promise<EventStats[]> {
    const currentId = this.store.getSettings().currentEventId
    const events = this.store.listEvents().sort((a, b) => Number(b.id === currentId) - Number(a.id === currentId))
    const out: EventStats[] = []
    let room = TOTAL_DAYS_MAX
    for (const ev of events) {
      if (out.length >= EVENTS_MAX) break
      const e = this.entry(ev.id)
      await e.ready
      const current = ev.id === currentId
      if (!e.counts.size && !current) continue
      const all = sumDays([...e.counts.values()].flatMap((c) => c.days))
      const days = all.slice(0, Math.min(EVENT_DAYS_MAX, room))
      room -= days.length
      out.push({ id: ev.id, name: ev.name, date: ev.date, current, printLimit: ev.printLimit, ...sumCounts(all), days })
    }
    return out
  }
}
