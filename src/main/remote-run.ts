import { randomUUID } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { app, type BrowserWindow, ipcMain, nativeImage } from 'electron'
import { IPC } from '@shared/ipc'
import { guessPaper } from '@shared/detect'
import { paperInches, paperLabel, QR_MM, validateSlots } from '@shared/layout'
import { cleanAdjust } from '@shared/print-adjust'
import { setByMain, WHAT_NAME, type RemoteState } from '@shared/remote-allow'
import type { EventCounter } from './event-counter'
import { removedMessage, type Removed } from './remove-sessions'
import { editEvent, editSettings, editTemplate, GREEN_DEFAULT } from '@shared/remote-edit'
import { ALBUM_PAGE, PAPERS, REMOTE_LEVEL, type RemoteCommand, type RemoteDrawJob, type RemoteReply, type RemoteStatus } from '@shared/remote'
import type { BoothEvent, PaperKind, PrinterChoice, SessionRecord, Settings, Slot, Template } from '@shared/types'
import { PROP_LABELS } from '@shared/camera-props'
import type { CameraManager } from './camera/manager'
import { listPageSizes, listPrinters } from './print'
import { newEvent, type Store } from './store'
import type { Updater } from './updater'

interface Ctx {
  store: Store
  counter: EventCounter
  /** Các công tắc hỗ trợ từ xa đang có hiệu lực, và tài khoản đang đăng nhập. */
  allow(): RemoteState
  account(): string | undefined
  camera: CameraManager
  updater: () => Updater
  window: () => BrowserWindow | null
  /** Lưu cài đặt và áp dụng ngay (đổi máy ảnh, trang chia sẻ, toàn màn hình...). */
  applySettings(patch: Partial<Settings>): Promise<void>
  /** Bắt đầu gửi hình trực tiếp cho người đang xem. */
  startLive(): Promise<void>
  /** Link album web của sự kiện, null nếu chưa có. */
  webAlbum?(eventId: string): string | null
  /** Lưu sự kiện và tạo album của sự kiện. */
  saveEvent(ev: BoothEvent): void
  /** Đưa các lượt chụp vào Thùng rác và xoá bản trên web. */
  removeSessions(eventId: string, ids: string[]): Promise<Removed>
  testPrint(printer: string | undefined, size: string | undefined, strip: boolean, inches: [number, number], image: string, devmode?: string, cupsOptions?: string[]): Promise<{ ok: boolean; error?: string; note?: string }>
}

/** Máy in đang cài cho một khổ khung (4x6 là máy in chính). */
export function printerFor(p: Settings['printer'], paper: PaperKind): PrinterChoice {
  if (paper === '4x6') return { name: p.name, cupsPageSize: p.cupsPageSize, devmode: p.devmode }
  return (paper === '2x6' ? p.strip : p.sizes?.[paper]) ?? {}
}

/** Nơi in thật của một khổ khung: ô máy in riêng nếu đã chọn, không thì máy in chính. */
export function printerTarget(p: Settings['printer'], paper: PaperKind): PrinterChoice {
  const own = printerFor(p, paper)
  if (paper !== '4x6' && (own.name || own.cupsPageSize)) return { ...own, name: own.name || p.name }
  // Khổ giấy và cài đặt driver của máy in chính là cho 4x6, không dùng cho A4.
  if (paper === 'A4') return { name: p.name }
  return { name: p.name, cupsPageSize: p.cupsPageSize, devmode: paper === '2x6' ? undefined : p.devmode }
}

/** Các máy in cùng nhận khung A4. Có từ hai máy khác nhau trở lên thì app chia tờ cho các máy. */
export function a4Printers(p: Settings['printer']): PrinterChoice[] {
  const first = printerTarget(p, 'A4')
  const second = p.a4Second
  return p.sizes?.A4?.name && second?.name && second.name !== first.name ? [first, second] : [first]
}

/** Phần cài đặt cần lưu khi đổi máy in của một khổ khung. */
export function withPrinter(p: Settings['printer'], paper: PaperKind, v: PrinterChoice): Settings['printer'] {
  if (paper === '4x6') return { ...p, ...{ name: v.name, cupsPageSize: v.cupsPageSize, devmode: v.devmode } }
  const own = v.name || v.cupsPageSize ? v : undefined
  return paper === '2x6' ? { ...p, strip: own } : { ...p, sizes: { ...p.sizes, [paper]: own } }
}

const LABEL: Record<PaperKind, string> = { '4x6': 'máy in chính', '2x6': 'máy in thứ 2 (2x6)', '5x7': 'máy in khổ 5x7', '6x8': 'máy in khổ 6x8', A4: 'máy in khổ A4' }

/** Các lỗi gần nhất, để người hỗ trợ từ xa biết booth vừa gặp chuyện gì. */
const errors: { at: number; text: string }[] = []
export function noteError(text: string): void {
  if (errors[0]?.text === text) errors.shift()
  errors.unshift({ at: Date.now(), text })
  errors.length = Math.min(errors.length, 5)
}

/** Đọc ảnh để gửi đi, thu nhỏ theo cạnh rộng. GIF giữ nguyên để còn chuyển động. */
function readImage(file: string, width: number): string {
  if (!fs.existsSync(file)) return ''
  if (file.endsWith('.gif')) {
    return fs.statSync(file).size <= 12e6 ? `data:image/gif;base64,${fs.readFileSync(file).toString('base64')}` : ''
  }
  const img = nativeImage.createFromPath(file)
  if (img.isEmpty()) return ''
  const out = img.getSize().width > width ? img.resize({ width, quality: 'good' }) : img
  return `data:image/jpeg;base64,${out.toJPEG(width > 500 ? 85 : 70).toString('base64')}`
}

/** Ảnh nhỏ của một lượt; lượt GIF lấy tấm đầu cho nhẹ. */
function thumbOf(rec: SessionRecord): string {
  const src = rec.compositeFile.endsWith('.gif') ? rec.photoFiles[0] : rec.compositeFile
  return src ? readImage(src, 260) : ''
}

/** Chỉ nhận PNG thật, cỡ hợp lý. */
export function checkPng(b: Buffer): void {
  if (b.length < 33 || b.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a') throw new Error('File không phải ảnh PNG.')
  const w = b.readUInt32BE(16)
  const h = b.readUInt32BE(20)
  if (!w || !h || w > 8000 || h > 8000) throw new Error('Ảnh khung quá lớn (tối đa 8000 px mỗi cạnh).')
}

/** Gom tình trạng và làm lệnh từ xa trên booth. */
export class RemoteRunner {
  private printers: { at: number; list: { name: string; isDefault: boolean }[] } = { at: 0, list: [] }
  private drawing = new Map<number, (r: { ok: boolean; value: unknown }) => void>()
  private nextDraw = 1
  private updating = false

  constructor(private readonly c: Ctx) {
    ipcMain.handle(IPC.remoteDrawDone, (_e, id: number, r: { ok: boolean; value: unknown }) => this.drawing.get(id)?.(r))
  }

  /** Khách đang ở màn chụp. */
  busy(): boolean {
    return /#\/booth/.test(this.c.window()?.webContents.getURL() ?? '')
  }

  private async listPrinters(fresh = false): Promise<{ name: string; isDefault: boolean }[]> {
    const win = this.c.window()
    if (win && (fresh || Date.now() - this.printers.at > 30000)) {
      this.printers = { at: Date.now(), list: await listPrinters(win) }
    }
    return this.printers.list
  }

  async status(): Promise<RemoteStatus> {
    const s = this.c.store.getSettings()
    const ev = this.c.store.getEvent(s.currentEventId)
    const cam = this.c.camera.status()
    const up = this.c.updater().status()
    const printers = await this.listPrinters().catch(() => [])
    return {
      level: REMOTE_LEVEL,
      ...(({ photos, live, byMain, refused }) => ({ photos, live, byMain, refused }))(this.c.allow()),
      albumUrl: (ev && s.share.qrSource === 'web' && this.c.webAlbum?.(ev.id)) || ev?.albumUrl || '',
      name: os.hostname(),
      version: app.getVersion(),
      platform: process.platform,
      event: ev?.name ?? '',
      printCount: ev?.printCount ?? 0,
      printLimit: ev?.printLimit ?? 0,
      busy: this.busy(),
      camera: { driver: cam.driver, connected: cam.connected, model: cam.model ?? '', message: cam.message ?? '' },
      printEnabled: s.printer.enabled,
      printers: PAPERS.map((paper) => {
        const p = printerFor(s.printer, paper)
        return { paper, name: p.name ?? '', size: p.cupsPageSize ?? '', driverSaved: !!(p.devmode || p.cupsOptions?.length), adjust: cleanAdjust(s.printer.adjust?.[paper]) }
      }),
      printerNames: printers.map((p) => p.name),
      defaultPrinter: printers.find((p) => p.isDefault)?.name ?? '',
      update: { state: up.state, latest: up.latest ?? '', progress: up.progress ?? 0, error: up.error ?? '' },
      errors: [...errors],
      stats: await this.c.counter.list().catch(() => null)
    }
  }

  private savePrinter(printer: Settings['printer']): void {
    this.c.store.setSettings({ printer })
    this.changed()
  }

  private changed(): void {
    this.c.window()?.webContents.send(IPC.settingsChanged)
  }

  /** Nhờ giao diện vẽ giúp (cần canvas). Không trả lời nghĩa là màn hình app bị treo. */
  draw<T>(job: RemoteDrawJob): Promise<T> {
    const win = this.c.window()
    if (!win) throw new Error('Cửa sổ RonBooth đang đóng.')
    const id = this.nextDraw++
    return new Promise((resolve, reject) => {
      const t = setTimeout(() => {
        this.drawing.delete(id)
        reject(new Error('Màn hình RonBooth không phản hồi, cần mở lại app.'))
      }, 10000)
      this.drawing.set(id, (r) => {
        clearTimeout(t)
        this.drawing.delete(id)
        if (r.ok) resolve(r.value as T)
        else reject(new Error(String(r.value)))
      })
      win.webContents.send(IPC.remoteDraw, id, job)
    })
  }

  /** Đụng tới máy ảnh thì màn chụp mất hình, nên đưa về màn chào trước. */
  private async leaveBooth(force: boolean): Promise<void> {
    if (!this.busy()) return
    if (!force) throw new Error('Khách đang ở màn chụp nên chưa làm.')
    this.c.window()?.webContents.send(IPC.remoteHome)
    await new Promise((r) => setTimeout(r, 500))
  }

  private async reconnect(): Promise<string> {
    const { camera } = this.c
    await camera.disconnect()
    const st = await camera.connect()
    if (st.driver === 'webcam') return 'Đã chuyển sang webcam / HDMI. Hình chỉ xem được tại booth.'
    if (!st.connected) throw new Error(`Chưa kết nối được máy ảnh${st.message ? `: ${st.message}` : '.'}`)
    return `Đã kết nối ${st.model ?? 'máy ảnh'}.`
  }

  /** Chờ khách chụp xong rồi mới thay app. */
  private async waitIdle(): Promise<void> {
    const end = Date.now() + 30 * 60 * 1000
    while (this.busy()) {
      if (Date.now() > end) throw new Error('Khách vẫn đang ở màn chụp nên chưa cập nhật.')
      await new Promise((r) => setTimeout(r, 2000))
    }
  }

  private event(id: string): BoothEvent {
    const ev = this.c.store.getEvent(id)
    if (!ev) throw new Error('Booth không còn sự kiện này.')
    return ev
  }

  private async eventList(): Promise<RemoteReply> {
    const { store } = this.c
    const current = store.getEvent(store.getSettings().currentEventId)
    const templates: unknown[] = []
    for (const t of store.listTemplates()) {
      const preview = await this.draw<string>({ kind: 'preview', template: t, event: current }).catch(() => '')
      templates.push({ id: t.id, name: t.name, paper: paperLabel(t.paper, t.orientation), slots: t.slots.length, preview })
    }
    const events = store.listEvents().map((e) => ({ id: e.id, name: e.name, date: e.date, templateIds: e.templateIds }))
    return { message: '', data: { current: current?.id ?? '', events, templates, qr: { min: QR_MM.min, web: store.getSettings().share.enabled && store.getSettings().share.qrSource === 'web' } } }
  }

  /** Lưu PNG mới, tự dò khổ in và ô ảnh. File lạ hoặc không có chỗ trong suốt thì từ chối, giữ nguyên khung cũ. */
  private async overlay(cmd: Extract<RemoteCommand, { type: 'template.overlay' }>, png: Buffer): Promise<string> {
    const { store } = this.c
    const old = cmd.template ? store.getTemplate(cmd.template) : null
    if (cmd.template && !old) throw new Error('Booth không còn khung này.')
    checkPng(png)
    const dir = path.join(store.dataDir, 'overlays')
    fs.mkdirSync(dir, { recursive: true })
    const overlayPath = path.join(dir, `${Date.now()}-tu-xa.png`)
    fs.writeFileSync(overlayPath, png)
    try {
      const r = await this.draw<{ slots: Slot[]; width: number; height: number } | null>({ kind: 'analyze', overlayPath })
      const paper = r && guessPaper(r.width, r.height)
      if (!r || !paper) throw new Error('Ảnh khung không đúng tỉ lệ khổ in nào (4x6, 2x6, 5x7, 6x8, A4).')
      if (!r.slots.length || validateSlots(r.slots)) throw new Error('Ảnh khung không có chỗ trong suốt để đặt ảnh.')
      const samePaper = old?.paper === paper.paper
      const t: Template = old
        ? { ...old, ...paper, overlayPath, slots: r.slots, ...(samePaper ? {} : { printerName: undefined, cupsPageSize: undefined }) }
        : { id: `tpl-${randomUUID().slice(0, 8)}`, name: cmd.name.trim() || 'Khung mới', ...paper, background: '#ffffff', overlayPath, slots: r.slots, showCaption: false }
      store.saveTemplate(t)
      const ev = old ? null : store.getEvent(store.getSettings().currentEventId)
      if (ev) store.saveEvent({ ...ev, templateIds: [...ev.templateIds, t.id] })
      this.changed()
      return `${old ? 'Đã thay ảnh' : 'Đã thêm'} khung "${t.name}": ${paperLabel(t.paper, t.orientation)}, ${t.slots.length} ô ảnh.`
    } catch (e) {
      fs.rmSync(overlayPath, { force: true })
      throw e
    }
  }

  private template(id: string): Template {
    const t = this.c.store.getTemplate(id)
    if (!t) throw new Error('Booth không còn khung này.')
    return t
  }

  private savedEvent(ev: BoothEvent, message: string): RemoteReply {
    this.c.saveEvent(ev)
    this.changed()
    return { message, data: { id: ev.id } }
  }

  private async eventImage(cmd: Extract<RemoteCommand, { type: 'event.image' }>, img: Buffer): Promise<string> {
    const ev = this.event(cmd.event)
    const jpg = (cmd.use === 'background' || cmd.use === 'welcome') && img.subarray(0, 3).toString('hex') === 'ffd8ff'
    if (!jpg) checkPng(img)
    if (cmd.use === 'background' && (ev.greenScreen?.backgrounds.length ?? 0) >= 20) throw new Error('Tối đa 20 ảnh nền.')
    const file = path.join(this.c.store.dataDir, 'overlays', `${Date.now()}-tu-xa.${jpg ? 'jpg' : 'png'}`)
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(file, img)
    if (nativeImage.createFromPath(file).isEmpty()) {
      fs.rmSync(file, { force: true })
      throw new Error('Không đọc được ảnh này.')
    }
    const gs = { ...GREEN_DEFAULT, ...ev.greenScreen }
    const add =
      cmd.use === 'welcome'
        ? { welcomeImagePath: file }
        : cmd.use === 'cheese'
          ? { cheeseImagePath: file }
          : cmd.use === 'motion'
            ? { motionOverlayPath: file }
            : { greenScreen: { ...gs, backgrounds: [...gs.backgrounds, file] } }
    this.c.saveEvent({ ...ev, ...add })
    this.changed()
    return `Đã thêm ảnh vào sự kiện "${ev.name}".`
  }

  private async settingsGet(): Promise<RemoteReply> {
    const s = this.c.store.getSettings()
    // Dò webcam phải mở máy ảnh, nên không làm khi khách đang chụp.
    const webcams = s.camera.driver === 'webcam' && !this.busy() ? await this.draw<{ id: string; label: string }[]>({ kind: 'webcams' }).catch(() => []) : []
    const { wifiPassword, ...share } = s.share
    return {
      message: '',
      data: { camera: s.camera, webcams, share, hasWifiPassword: !!wifiPassword, album: { originals: s.album.originals, folders: s.album.folders.filter(Boolean).length }, idleResetSec: s.idleResetSec, kiosk: s.kiosk }
    }
  }

  private needPhotos(): void {
    if (!this.c.allow().photos) throw new Error('Booth chưa cho xem ảnh từ xa.')
  }

  private async albumList(ev: BoothEvent, page: number): Promise<RemoteReply> {
    const all = this.c.store.listSessions(ev.id)
    const items: unknown[] = []
    for (const rec of all.slice(page * ALBUM_PAGE, (page + 1) * ALBUM_PAGE)) {
      items.push({ id: rec.id, at: rec.createdAt, printed: rec.printed, photos: rec.photoFiles.length, gif: !!rec.gifFile, thumb: thumbOf(rec) })
      // Nhường máy giữa các ảnh, để khách đang chụp không bị khựng.
      await new Promise((r) => setTimeout(r, 15))
    }
    return { message: page === 0 ? `Đã xem album "${ev.name}" (${all.length} lượt).` : '', data: { event: ev.id, page, pages: Math.ceil(all.length / ALBUM_PAGE), total: all.length, items } }
  }

  async run(cmd: RemoteCommand, file: (id: string) => Promise<Buffer>): Promise<RemoteReply> {
    const { store, camera } = this.c
    const p = store.getSettings().printer
    switch (cmd.type) {
      case 'remote.allow': {
        const email = this.c.account()
        if (!email) throw new Error('Booth chưa đăng nhập bằng email.')
        store.setSettings({ remote: setByMain(this.c.allow(), cmd.what, cmd.on, email) })
        this.changed()
        return `Máy chính đã ${cmd.on ? 'bật' : 'tắt'} ${WHAT_NAME[cmd.what]}.`
      }
      case 'printer.enable':
        this.savePrinter({ ...p, enabled: cmd.enabled })
        return cmd.enabled ? 'Đã bật in ảnh.' : 'Đã tắt in ảnh.'
      case 'printer.select': {
        const cur = printerFor(p, cmd.paper)
        if ((cur.name ?? '') === cmd.name) return `Đã dùng sẵn máy in này cho ${LABEL[cmd.paper]}.`
        if (cmd.name && !(await this.listPrinters(true)).some((x) => x.name === cmd.name)) throw new Error(`Booth không có máy in "${cmd.name}".`)
        // Khổ giấy đang chọn chỉ giữ khi máy in mới cũng có khổ đó.
        const keep = cur.cupsPageSize && cmd.name && (await listPageSizes(cmd.name)).some((z) => z.value === cur.cupsPageSize)
        this.savePrinter(withPrinter(store.getSettings().printer, cmd.paper, { name: cmd.name || undefined, cupsPageSize: keep ? cur.cupsPageSize : undefined }))
        const lost = [cur.cupsPageSize && !keep && 'khổ giấy', (cur.devmode || cur.cupsOptions?.length) && 'cài đặt driver đã lưu'].filter(Boolean).join(' và ')
        return `Đã đổi ${LABEL[cmd.paper]} sang ${cmd.name || 'mặc định'}.${lost ? ` Đã bỏ ${lost} của máy cũ, nên in thử để kiểm tra.` : ''}`
      }
      case 'printer.adjust':
        this.savePrinter({ ...p, adjust: { ...p.adjust, [cmd.paper]: cmd.adjust } })
        return `Đã lưu căn chỉnh khổ ${cmd.paper}.`
      case 'printer.test': {
        const v = printerFor(p, cmd.paper)
        const strip = cmd.paper === '2x6'
        // Giống trang Admin: Windows để trống máy in thứ 2 thì in ra máy chính có cắt đôi.
        const unset = cmd.paper !== '4x6' && !v.name && !v.cupsPageSize && !(strip && process.platform === 'win32')
        if (unset) throw new Error(`Chưa chọn ${LABEL[cmd.paper]}.`)
        const inches = strip ? ([4, 6] as [number, number]) : paperInches(cmd.paper)
        const r = await this.c.testPrint(v.name, v.cupsPageSize, strip, inches, await this.draw<string>({ kind: 'test', inches, strip }), v.devmode, v.cupsOptions)
        if (!r.ok) throw new Error(`In thử lỗi: ${r.error}`)
        return `Đã gửi lệnh in thử khổ ${cmd.paper}${r.note ? `: ${r.note}` : '.'}`
      }
      case 'camera.props':
      case 'camera.set': {
        const st = camera.status()
        if (st.driver === 'webcam') throw new Error('Webcam / thẻ HDMI không chỉnh thông số từ app được.')
        if (!st.connected) throw new Error('Máy ảnh chưa kết nối.')
        if (cmd.type === 'camera.props') return { message: '', data: { props: await camera.props() } }
        const props = await camera.setProp(cmd.key, cmd.value)
        const now = props.find((x) => x.key === cmd.key)
        return { message: `${PROP_LABELS[cmd.key]}: ${now?.label ?? cmd.value}.`, data: { props } }
      }
      case 'event.list':
        return this.eventList()
      case 'event.select': {
        const ev = this.event(cmd.event)
        store.setSettings({ currentEventId: ev.id })
        this.changed()
        return `Đã chuyển sang sự kiện "${ev.name}".`
      }
      case 'event.templates': {
        const ev = this.event(cmd.event)
        const have = new Set(store.listTemplates().map((t) => t.id))
        const templateIds = [...new Set(cmd.templates)].filter((id) => have.has(id))
        if (!templateIds.length) throw new Error('Sự kiện cần ít nhất một khung.')
        store.saveEvent({ ...ev, templateIds })
        this.changed()
        return `Sự kiện "${ev.name}" dùng ${templateIds.length} khung, áp dụng từ lượt chụp sau.`
      }
      case 'event.get': {
        const { welcomeImagePath, cheeseImagePath, motionOverlayPath, greenScreen, ...ev } = this.event(cmd.event)
        const { backgrounds, ...gs } = { ...GREEN_DEFAULT, ...greenScreen }
        return { message: '', data: { event: { ...ev, greenScreen: gs }, welcome: !!welcomeImagePath, cheese: !!cheeseImagePath, motion: !!motionOverlayPath, backgrounds: backgrounds.length } }
      }
      case 'event.save': {
        const fresh = { id: newEvent().id, printCount: 0, createdAt: Date.now() }
        const base = cmd.event ? this.event(cmd.event) : cmd.copyOf ? { ...this.event(cmd.copyOf), ...fresh } : newEvent({ templateIds: store.listTemplates().map((t) => t.id) })
        const ev = editEvent(base, cmd.value)
        return this.savedEvent(ev, `${cmd.event ? 'Đã lưu' : 'Đã tạo'} sự kiện "${ev.name}".`)
      }
      case 'event.image':
        return this.eventImage(cmd, await file(cmd.file))
      case 'event.resetPrint': {
        const ev = this.event(cmd.event)
        return this.savedEvent({ ...ev, printCount: 0 }, `Đã đặt lại số tờ đã in của "${ev.name}" (trước đó ${ev.printCount}).`)
      }
      case 'event.remove': {
        const ev = this.event(cmd.event)
        if (store.getSettings().currentEventId === ev.id) throw new Error('Đang chạy sự kiện này, chuyển sang sự kiện khác rồi mới xoá.')
        store.removeEvent(ev.id)
        this.changed()
        return `Đã xoá sự kiện "${ev.name}". Ảnh đã chụp vẫn còn trên booth.`
      }
      case 'template.get': {
        const { overlayPath, ...t } = this.template(cmd.template)
        let overlay = ''
        if (overlayPath && fs.existsSync(overlayPath)) {
          const img = nativeImage.createFromPath(overlayPath)
          const { width, height } = img.getSize()
          const k = Math.min(1, 1000 / Math.max(width, height, 1))
          if (!img.isEmpty()) overlay = `data:image/png;base64,${(k < 1 ? img.resize({ width: Math.round(width * k), quality: 'good' }) : img).toPNG().toString('base64')}`
        }
        return { message: '', data: { template: t, overlay, sizes: await listPageSizes(t.printerName || p.name) } }
      }
      case 'template.save': {
        const id = `tpl-${randomUUID().slice(0, 8)}`
        const blank: Template = { id, name: 'Khung mới', paper: '4x6', orientation: 'portrait', background: '#ffffff', slots: [{ x: 0.05, y: 0.05, w: 0.9, h: 0.75 }], showCaption: true }
        const t = editTemplate(cmd.template ? this.template(cmd.template) : cmd.copyOf ? { ...this.template(cmd.copyOf), id } : blank, cmd.value)
        store.saveTemplate(t)
        this.changed()
        return { message: `${cmd.template ? 'Đã lưu' : 'Đã tạo'} khung "${t.name}", ${t.slots.length} ô ảnh.`, data: { id: t.id } }
      }
      case 'template.detect': {
        const { overlayPath } = this.template(cmd.template)
        if (!overlayPath) throw new Error('Khung này không có ảnh khung.')
        const r = await this.draw<{ slots: Slot[] } | null>({ kind: 'analyze', overlayPath })
        if (!r?.slots.length) throw new Error('Không thấy chỗ trong suốt nào trong ảnh khung.')
        return { message: '', data: { slots: r.slots } }
      }
      case 'template.remove': {
        const t = this.template(cmd.template)
        if (store.listTemplates().length < 2) throw new Error('Cần giữ lại ít nhất một khung.')
        const alone = store.listEvents().find((e) => e.templateIds.length === 1 && e.templateIds[0] === t.id)
        if (alone) throw new Error(`Sự kiện "${alone.name}" chỉ dùng khung này, chọn khung khác cho sự kiện rồi mới xoá.`)
        store.removeTemplate(t.id)
        for (const e of store.listEvents()) if (e.templateIds.includes(t.id)) store.saveEvent({ ...e, templateIds: e.templateIds.filter((x) => x !== t.id) })
        this.changed()
        return `Đã xoá khung "${t.name}".`
      }
      case 'printer.sizes':
        return { message: '', data: { sizes: await listPageSizes(printerFor(p, cmd.paper).name || p.name) } }
      case 'printer.size': {
        const cur = printerFor(p, cmd.paper)
        if (cmd.size && !(await listPageSizes(cur.name || p.name)).some((z) => z.value === cmd.size)) throw new Error('Máy in không có khổ giấy này.')
        this.savePrinter(withPrinter(p, cmd.paper, { ...cur, cupsPageSize: cmd.size || undefined }))
        return `Khổ giấy ${LABEL[cmd.paper]}: ${cmd.size || 'mặc định của driver'}.`
      }
      case 'settings.get':
        return this.settingsGet()
      case 'settings.save': {
        const patch = editSettings(store.getSettings(), cmd.value)
        await this.c.applySettings(patch)
        this.changed()
        return patch.adminPin ? 'Đã lưu cài đặt và đổi mã PIN.' : 'Đã lưu cài đặt.'
      }
      case 'app.restart':
        await this.leaveBooth(cmd.force)
        // Chờ booth gửi xong kết quả rồi mới tắt.
        setTimeout(() => {
          app.relaunch()
          app.quit()
        }, 5000)
        return 'Đang mở lại app, khoảng nửa phút sau booth kết nối lại.'
      case 'live.start':
        await this.c.startLive()
        return 'Đang gửi hình trực tiếp.'
      case 'template.overlay':
        return this.overlay(cmd, await file(cmd.file))
      case 'report.get':
        return { message: '', data: await this.c.counter.report(this.event(cmd.event).id, cmd.day) }
      case 'album.list':
        this.needPhotos()
        return this.albumList(this.event(cmd.event), cmd.page)
      case 'album.image': {
        this.needPhotos()
        const rec = store.getSession(this.event(cmd.event).id, cmd.session)
        const src = rec && (cmd.n === 0 ? rec.compositeFile : (rec.photoFiles[cmd.n - 1] ?? (cmd.n === rec.photoFiles.length + 1 ? rec.gifFile : undefined)))
        const image = src ? readImage(src, 1600) : ''
        if (!image) throw new Error('Booth không còn ảnh này.')
        return { message: '', data: { image } }
      }
      case 'album.remove':
        // Người không được xem ảnh thì cũng không được xoá.
        this.needPhotos()
        return removedMessage(await this.c.removeSessions(this.event(cmd.event).id, cmd.sessions), store.getSettings().album.folders.some(Boolean))
      case 'camera.reconnect':
        await this.leaveBooth(cmd.force)
        return this.reconnect()
      case 'camera.driver': {
        if (cmd.driver === 'gphoto2' && process.platform === 'win32') throw new Error('Windows không dùng được gphoto2.')
        await this.leaveBooth(cmd.force)
        await camera.disconnect()
        store.setSettings({ camera: { ...store.getSettings().camera, driver: cmd.driver } })
        camera.setKind(cmd.driver)
        this.changed()
        return this.reconnect()
      }
      case 'app.update': {
        if (this.updating) return 'Đang cập nhật rồi.'
        const st = await this.c.updater().check()
        if (st.state === 'error') throw new Error(st.error ?? 'Không kiểm tra được bản mới.')
        if (st.state !== 'available') return st.state === 'none' ? `Đang dùng bản mới nhất (${st.current}).` : 'Đang cập nhật rồi.'
        if (!st.canInstall) throw new Error('App này không tự cập nhật được.')
        this.updating = true
        void this.c
          .updater()
          .install(() => this.waitIdle())
          .then((r) => {
            if (r.error) noteError(`Cập nhật lỗi: ${r.error}`)
          })
          .finally(() => (this.updating = false))
        return `Đang tải bản ${st.latest}, khi không có khách chụp app sẽ tự cài và mở lại.`
      }
    }
  }
}
