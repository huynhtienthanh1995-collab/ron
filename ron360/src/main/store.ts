import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { newEvent, NO_EFFECTS, type CameraId, type Clip, type EventConfig, type Template } from '@shared/types'
import { cleanTemplate } from '@shared/timeline'

interface Saved {
  events: EventConfig[]
  templates: Template[]
  activeEventId: string
  clips: Clip[]
  token: string
  camera?: CameraId
  outputDir: string
}

export const newId = (): string => crypto.randomBytes(9).toString('base64url')

export class Store {
  data: Saved
  private file: string
  constructor(dir: string, outputDir: string) {
    fs.mkdirSync(dir, { recursive: true })
    this.file = path.join(dir, 'ron360.json')
    const first = newEvent(newId())
    this.data = { events: [first], templates: [], activeEventId: first.id, clips: [], token: newId(), outputDir }
    if (fs.existsSync(this.file)) {
      try {
        const old = JSON.parse(fs.readFileSync(this.file, 'utf8')) as Partial<Saved>
        this.data = { ...this.data, ...old }
        this.data.events = this.data.events.map((e) => ({ ...newEvent(e.id), ...e, effects: { ...NO_EFFECTS, ...(e.effects ?? first.effects) } }))
        this.data.templates = this.data.templates.map(cleanTemplate)
      } catch {
        // File hỏng: giữ lại để cứu, không ghi đè.
        fs.renameSync(this.file, `${this.file}.hong-${Date.now()}`)
      }
    }
    // Việc dở dang từ lần tắt trước không còn chạy nữa.
    for (const c of this.data.clips) {
      if (c.status === 'working' || c.status === 'waiting') Object.assign(c, { status: 'error', error: 'App bị tắt khi đang dựng. Bấm Dựng lại.' })
    }
  }
  save(): void {
    fs.writeFileSync(`${this.file}.moi`, JSON.stringify(this.data, null, 1))
    fs.renameSync(`${this.file}.moi`, this.file)
  }
  get event(): EventConfig {
    return this.data.events.find((e) => e.id === this.data.activeEventId) ?? this.data.events[0]
  }
}

/** Tên thư mục dùng được trên cả Windows và Mac. */
export function safeName(s: string): string {
  const t = s.normalize('NFC').replace(/[<>:"/\\|?*\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60).replace(/[. ]+$/, '')
  return !t || /^(con|prn|aux|nul|com\d|lpt\d)$/i.test(t) ? `Su kien ${t}`.trim() : t
}
