import { describe, expect, it } from 'vitest'
import { buildReport, reportCsv } from '../src/shared/report'
import type { BoothEvent, SessionRecord, Template } from '../src/shared/types'

const ev = { id: 'e1', name: 'Cưới Minh, Lan', date: '2026-12-20', printLimit: 100 } as BoothEvent
const tpl = [{ id: 't1', name: 'Dải 2x6', paper: '2x6' }] as Template[]
const s = (h: number, printed: number, source?: 'phone'): SessionRecord =>
  ({ id: String(h), eventId: 'e1', templateId: 't1', createdAt: new Date(2026, 11, 20, h, 5).getTime(), compositeFile: '', photoFiles: ['a', 'b', 'c'], printed, source }) as SessionRecord

describe('báo cáo sự kiện', () => {
  it('cộng đúng số lượt và bản in', () => {
    const r = buildReport(ev, [s(18, 2), s(18, 0), s(19, 1, 'phone')], tpl)
    expect([r.sessions, r.prints, r.printedSessions, r.phoneSessions, r.photos]).toEqual([3, 3, 2, 1, 9])
    expect(r.byHour[18]).toEqual({ hour: 18, sessions: 2, prints: 2 })
    expect(r.byTemplate[0]).toMatchObject({ name: 'Dải 2x6', sessions: 3, prints: 3 })
    const csv = reportCsv([r])
    expect(csv.split('\n')[1]).toBe('"Cưới Minh, Lan",2026-12-20,3,2,1,2,3,100,9')
    expect(csv.split('\n')[2]).toBe('TỔNG,,3,2,1,2,3,,9')
  })
})
