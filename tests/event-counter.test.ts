import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { expect, it } from 'vitest'
import { EventCounter } from '../src/main/event-counter'
import { addPrinted, EVENT_DAYS_MAX } from '../src/shared/event-stats'
import type { SessionRecord } from '../src/shared/types'
import { newEvent, Store } from '../src/main/store'

const px = 'data:image/jpeg;base64,/9j/'

it('đếm theo sự kiện, gồm cả lượt cũ trên ổ đĩa và lượt mới', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'count-'))
  const old = new Store(dir)
  const cur = old.getSettings().currentEventId!
  const past = old.saveEvent(newEvent({ id: 'ev-cu', name: 'Tiệc cũ' }))
  old.saveEvent(newEvent({ id: 'ev-trong', name: 'Chưa chụp' }))
  const save = (s: Store, eventId: string, n: number, more: object = {}): ReturnType<Store['saveSession']> =>
    s.saveSession({ eventId, templateId: 't', composite: px, photos: Array(n).fill(px), ...more })
  old.patchSession(past.id, save(old, past.id, 3).id, () => ({ printed: 2 }))
  save(old, cur, 4)
  fs.mkdirSync(path.join(old.eventDir(cur), 'thu-muc-la'))

  const store = new Store(dir)
  const c = new EventCounter(store)
  expect((await c.list()).map((e) => [e.id, e.current, e.sessions, e.photos, e.prints])).toEqual([
    [cur, true, 1, 4, 0],
    [past.id, false, 1, 3, 2]
  ])

  const rec = save(store, cur, 2)
  store.patchSession(cur, rec.id, (r) => ({ printed: r.printed + 1 }))
  store.addGif(cur, rec.id, 'data:image/gif;base64,R0lG')
  store.patchSession(cur, rec.id, (r) => ({ printed: r.printed + 2 }))
  save(store, cur, 0, { kind: 'gif' })
  save(store, cur, 1, { source: 'phone' })
  expect((await c.list())[0]).toMatchObject({ sessions: 4, photos: 6, prints: 3, gifs: 2, phone: 1 })

  fs.rmSync(store.sessionDir(cur, rec.id), { recursive: true })
  c.forget(cur)
  expect((await c.list())[0]).toMatchObject({ sessions: 3, photos: 4, prints: 0 })
})

it('tách theo ngày giờ Việt Nam, tờ in lại hôm sau tính cho hôm sau, lượt cũ tính theo ngày chụp', async () => {
  const store = new Store(fs.mkdtempSync(path.join(os.tmpdir(), 'count-')))
  const cur = store.getSettings().currentEventId!
  const shot = (at: string, more: Partial<SessionRecord>): void => {
    const rec = store.saveSession({ eventId: cur, templateId: 't', composite: px, photos: [px, px] })
    store.patchSession(cur, rec.id, () => ({ createdAt: Date.parse(at), ...more }))
  }
  shot('2026-12-26T16:59:00Z', addPrinted(addPrinted({ printed: 0 } as SessionRecord, 2, Date.parse('2026-12-26T16:59:30Z')) as SessionRecord, 1, Date.parse('2026-12-26T17:00:10Z')))
  shot('2026-12-26T17:01:00Z', { printed: 1 })
  shot('2026-12-24T03:00:00Z', { printed: 4 })
  const [e] = await new EventCounter(store).list()
  expect(e).toMatchObject({ sessions: 3, photos: 6, prints: 8 })
  expect(e.days.map((d) => [d.day, d.sessions, d.photos, d.prints])).toEqual([
    ['2026-12-27', 1, 2, 2],
    ['2026-12-26', 1, 2, 2],
    ['2026-12-24', 1, 2, 4]
  ])
  const c = new EventCounter(store)
  const day = await c.report(cur, '2026-12-27')
  expect(day).toMatchObject({ sessions: 1, printed: 1, prints: 2, photos: 2, byTemplate: [{ name: 'Khung đã xoá', sessions: 1, prints: 2 }] })
  expect([day.byHour[0], day.byHour.reduce((a, b) => a + b)]).toEqual([1, 1])
  const all = await c.report(cur, '')
  expect(all).toMatchObject({ sessions: 3, printed: 3, prints: 8, firstAt: Date.parse('2026-12-24T03:00:00Z') })
  expect([all.byHour[0], all.byHour[10], all.byHour[23]]).toEqual([1, 1, 1])
})

it('chỉ gửi số ngày có giới hạn, tổng cả sự kiện vẫn đủ', async () => {
  const store = new Store(fs.mkdtempSync(path.join(os.tmpdir(), 'count-')))
  const cur = store.getSettings().currentEventId!
  for (let i = 0; i < EVENT_DAYS_MAX + 5; i++) {
    const rec = store.saveSession({ eventId: cur, templateId: 't', composite: px, photos: [] })
    store.patchSession(cur, rec.id, () => ({ createdAt: Date.UTC(2026, 0, 1 + i) }))
  }
  const [e] = await new EventCounter(store).list()
  expect([e.sessions, e.days.length, e.days[0].day]).toEqual([EVENT_DAYS_MAX + 5, EVENT_DAYS_MAX, '2026-03-06'])
})
