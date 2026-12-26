import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { removedMessage, removeSessions } from '../src/main/remove-sessions'
import { Store, safeName } from '../src/main/store'

const JPEG = 'data:image/jpeg;base64,' + Buffer.from([0xff, 0xd8, 0xff, 0xd9]).toString('base64')
const dirs: string[] = []
const mk = (): Store => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'rb-store-'))
  dirs.push(d)
  return new Store(d)
}
afterEach(() => dirs.splice(0).forEach((d) => fs.rmSync(d, { recursive: true, force: true })))

describe('Store', () => {
  it('tạo sẵn sự kiện mẫu, khung mặc định và chọn làm sự kiện hiện tại', () => {
    const s = mk()
    const evs = s.listEvents()
    expect(evs).toHaveLength(1)
    expect(s.getSettings().currentEventId).toBe(evs[0].id)
    expect(s.listTemplates().length).toBeGreaterThan(0)
  })

  it('gộp cài đặt lồng nhau khi cập nhật', () => {
    const s = mk()
    s.setSettings({ share: { ...s.getSettings().share, wifiName: 'Booth' } })
    expect(s.getSettings().share.wifiName).toBe('Booth')
    expect(s.getSettings().share.port).toBe(8686)
  })

  it('lưu lượt chụp, tìm lại và cộng số tờ in', () => {
    const s = mk()
    const ev = s.listEvents()[0]
    const rec = s.saveSession({ eventId: ev.id, templateId: 'tpl-strip-3', composite: JPEG, photos: [JPEG, JPEG] })
    expect(fs.existsSync(rec.compositeFile)).toBe(true)
    expect(rec.photoFiles).toHaveLength(2)
    expect(s.findSession(rec.id)?.id).toBe(rec.id)
    expect(s.listSessions(ev.id)).toHaveLength(1)
    expect(s.addPrints(ev.id, 2)?.printCount).toBe(2)
  })

  it('GIF từ khung thêm vào sau, không đè số tờ đã in trong lúc tạo', () => {
    const s = mk()
    const ev = s.listEvents()[0]
    const gif = 'data:image/gif;base64,' + Buffer.from('GIF89a').toString('base64')
    const rec = s.saveSession({ eventId: ev.id, templateId: 't', composite: JPEG, photos: [JPEG, JPEG], gifPending: true })
    expect(rec.gifPending).toBe(true)
    s.patchSession(ev.id, rec.id, (r) => ({ printed: r.printed + 2 }))
    const done = s.addGif(ev.id, rec.id, gif)
    expect(done).toMatchObject({ printed: 2, compositeFile: rec.compositeFile })
    s.patchSession(ev.id, rec.id, (r) => ({ printed: r.printed + 1 }))
    const last = s.getSession(ev.id, rec.id)!
    expect(last.printed).toBe(3)
    expect(last.gifPending).toBeUndefined()
    expect(fs.readFileSync(last.gifFile!, 'utf8')).toBe('GIF89a')
    expect(() => s.addGif(ev.id, rec.id, JPEG)).toThrow()
    expect(s.addGif(ev.id, 'da-xoa', gif)).toBeNull()
  })

  it('xoá lượt chụp: vào Thùng rác, báo xoá trên web, một lượt lỗi không chặn lượt khác', async () => {
    const s = mk()
    const ev = s.listEvents()[0]
    const save = (webId?: string): string => s.saveSession({ eventId: ev.id, templateId: 't', composite: JPEG, photos: [JPEG], webId }).id
    const [a, b, keep] = [save('w'.repeat(22)), save(), save()]
    const trashed: string[] = []
    const web: string[] = []
    const forgot: string[] = []
    const run = (ids: string[]): ReturnType<typeof removeSessions> =>
      removeSessions(
        {
          store: s,
          counter: { forget: (id) => void forgot.push(id) },
          trash: async (dir) => {
            if (dir.endsWith(b)) throw new Error('File đang mở')
            trashed.push(dir)
            fs.rmSync(dir, { recursive: true })
          },
          webRemoved: (rec) => void web.push(rec.id)
        },
        ev.id,
        ids
      )
    const r = await run([b, a, a, 'khong-co', '../..'])
    expect(trashed).toEqual([s.sessionDir(ev.id, a)])
    expect(web).toEqual([a])
    expect(forgot).toEqual([ev.id])
    expect(s.listSessions(ev.id).map((x) => x.id).sort()).toEqual([b, keep].sort())
    expect(removedMessage(r, true)).toBe('Đã xoá 1 lượt chụp, ảnh nằm trong Thùng rác của máy booth. Ảnh trên web cũng bị xoá. Bản đã chép sang album Drive/NAS vẫn còn. Còn 1 lượt chưa xoá được: File đang mở')
    const none = await run([a])
    expect(() => removedMessage(none, false)).toThrow('không còn')
    const bad = await run([b])
    expect(() => removedMessage(bad, false)).toThrow('File đang mở')
  })

  it('safeName chặn đường dẫn lạ', () => {
    expect(safeName('../../etc')).toBe('______etc')
  })
})
