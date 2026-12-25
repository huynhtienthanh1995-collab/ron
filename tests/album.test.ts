import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { folderName, syncEvent, syncSession } from '../src/main/album'
import type { SessionRecord } from '../src/shared/types'

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'rb-album-'))
const src = path.join(tmp, 'src')
fs.mkdirSync(src)
const rec: SessionRecord = {
  id: '20261221-abc', eventId: 'ev', templateId: 't', createdAt: 0, printed: 0,
  compositeFile: path.join(src, 'ronbooth.jpg'),
  photoFiles: [path.join(src, 'anh-1.jpg'), path.join(src, 'anh-2.jpg')]
}
fs.writeFileSync(rec.compositeFile, 'PRINT')
fs.writeFileSync(rec.photoFiles[0], 'ONE')
fs.writeFileSync(rec.photoFiles[1], 'TWO')
const ev = { name: 'Tiệc cưới Minh & Lan: 2/12', date: '2026-12-21' }

afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }))

describe('album', () => {
  it('tên thư mục bỏ ký tự cấm, giữ tiếng Việt', () => {
    expect(folderName(ev)).toBe('2026-12-21 Tiệc cưới Minh & Lan 2 12')
  })

  it('chép ảnh in và ảnh lẻ vào mọi thư mục, lần sau bỏ qua file đã có', async () => {
    const a = path.join(tmp, 'drive')
    const b = path.join(tmp, 'nas')
    fs.mkdirSync(a)
    fs.mkdirSync(b)
    const r = await syncSession(rec, ev, [a, b])
    expect(r).toEqual({ copied: 6, skipped: 0, errors: [] })
    const dir = path.join(a, folderName(ev))
    expect(fs.readdirSync(dir).sort()).toEqual(['20261221-abc-1.jpg', '20261221-abc-2.jpg', '20261221-abc-in.jpg'])
    expect(fs.readFileSync(path.join(dir, '20261221-abc-in.jpg'), 'utf8')).toBe('PRINT')
    const again = await syncEvent([rec], ev, [a, b])
    expect(again).toEqual({ copied: 0, skipped: 6, errors: [] })
  })

  it('chép cả GIF từ khung, kể cả khi tắt chép ảnh gốc', async () => {
    const d = path.join(tmp, 'co-gif')
    fs.mkdirSync(d)
    const gifFile = path.join(src, 'ronbooth-gif.gif')
    fs.writeFileSync(gifFile, 'GIF')
    expect((await syncSession({ ...rec, gifFile }, ev, [d], false)).copied).toBe(2)
    expect(fs.readdirSync(path.join(d, folderName(ev))).sort()).toEqual(['20261221-abc-gif.gif', '20261221-abc-in.jpg'])
  })

  it('báo lỗi khi thư mục NAS chưa kết nối, vẫn chép vào thư mục còn lại', async () => {
    const ok = path.join(tmp, 'ok')
    fs.mkdirSync(ok)
    const r = await syncSession(rec, ev, [path.join(tmp, 'khong-co'), ok])
    expect(r.copied).toBe(3)
    expect(r.errors[0]).toContain('khong-co')
  })
})

describe('link album Google Drive', () => {
  it('nhận ra thư mục Google Drive trên Mac', async () => {
    const { isGoogleDrivePath } = await import('../src/main/album')
    expect(isGoogleDrivePath('/Users/a/Library/CloudStorage/GoogleDrive-x@gmail.com/My Drive/RonBooth')).toBe(true)
    expect(isGoogleDrivePath('/Volumes/NAS/RonBooth')).toBe(false)
    expect(isGoogleDrivePath('G:\\My Drive\\RonBooth')).toBe(true)
    expect(isGoogleDrivePath('G:\\Drive của tôi')).toBe(true)
    expect(isGoogleDrivePath('D:\\RonBooth')).toBe(false)
  })

  it('chờ đến khi Drive cấp mã thật, bỏ qua mã tạm', async () => {
    const { readDriveId } = await import('../src/main/album')
    const answers = ['', 'local-123456789', '1vgAT9RXPdzb11AdhhMiN0mpSWtWnvCQb']
    const id = await readDriveId('/x', 10000, async () => answers.shift() ?? '')
    expect(id).toBe('1vgAT9RXPdzb11AdhhMiN0mpSWtWnvCQb')
  }, 10000)
})

describe('tắt chép ảnh gốc', () => {
  it('chỉ chép ảnh in', async () => {
    const d = path.join(tmp, 'chi-in')
    fs.mkdirSync(d)
    const r = await syncSession(rec, ev, [d], false)
    expect(r.copied).toBe(1)
    expect(fs.readdirSync(path.join(d, folderName(ev)))).toEqual(['20261221-abc-in.jpg'])
  })
})
