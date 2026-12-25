import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { expect, it } from 'vitest'
import { EventCounter } from '../src/main/event-counter'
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
