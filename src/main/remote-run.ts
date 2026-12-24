import os from 'node:os'
import { app, type BrowserWindow, ipcMain } from 'electron'
import { IPC } from '@shared/ipc'
import { paperInches } from '@shared/layout'
import { cleanAdjust } from '@shared/print-adjust'
import { PAPERS, type RemoteCommand, type RemoteStatus } from '@shared/remote'
import type { PaperKind, PrinterChoice, Settings } from '@shared/types'
import type { CameraManager } from './camera/manager'
import { listPageSizes, listPrinters } from './print'
import type { Store } from './store'
import type { Updater } from './updater'

interface Ctx {
  store: Store
  camera: CameraManager
  updater: () => Updater
  window: () => BrowserWindow | null
  testPrint(printer: string | undefined, size: string | undefined, strip: boolean, inches: [number, number], image: string, devmode?: string): Promise<{ ok: boolean; error?: string; note?: string }>
}

/** Máy in đang cài cho một khổ khung (4x6 là máy in chính). */
export function printerFor(p: Settings['printer'], paper: PaperKind): PrinterChoice {
  if (paper === '4x6') return { name: p.name, cupsPageSize: p.cupsPageSize, devmode: p.devmode }
  return (paper === '2x6' ? p.strip : p.sizes?.[paper]) ?? {}
}

/** Phần cài đặt cần lưu khi đổi máy in của một khổ khung. */
export function withPrinter(p: Settings['printer'], paper: PaperKind, v: PrinterChoice): Settings['printer'] {
  if (paper === '4x6') return { ...p, ...{ name: v.name, cupsPageSize: v.cupsPageSize, devmode: v.devmode } }
  const own = v.name || v.cupsPageSize ? v : undefined
  return paper === '2x6' ? { ...p, strip: own } : { ...p, sizes: { ...p.sizes, [paper]: own } }
}

const LABEL: Record<PaperKind, string> = { '4x6': 'máy in chính', '2x6': 'máy in thứ 2 (2x6)', '5x7': 'máy in khổ 5x7', '6x8': 'máy in khổ 6x8' }

/** Các lỗi gần nhất, để người hỗ trợ từ xa biết booth vừa gặp chuyện gì. */
const errors: { at: number; text: string }[] = []
export function noteError(text: string): void {
  if (errors[0]?.text === text) errors.shift()
  errors.unshift({ at: Date.now(), text })
  errors.length = Math.min(errors.length, 5)
}

/** Gom tình trạng và làm lệnh từ xa trên booth. */
export class RemoteRunner {
  private printers: { at: number; list: { name: string; isDefault: boolean }[] } = { at: 0, list: [] }
  private pages = new Map<number, (image: string) => void>()
  private nextPage = 1
  private updating = false

  constructor(private readonly c: Ctx) {
    ipcMain.handle(IPC.remoteTestPageReady, (_e, id: number, image: string) => this.pages.get(id)?.(image))
  }

  /** Khách đang ở màn chụp. */
  private busy(): boolean {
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
        return { paper, name: p.name ?? '', size: p.cupsPageSize ?? '', driverSaved: !!p.devmode, adjust: cleanAdjust(s.printer.adjust?.[paper]) }
      }),
      printerNames: printers.map((p) => p.name),
      defaultPrinter: printers.find((p) => p.isDefault)?.name ?? '',
      update: { state: up.state, latest: up.latest ?? '', progress: up.progress ?? 0, error: up.error ?? '' },
      errors: [...errors]
    }
  }

  private savePrinter(printer: Settings['printer']): void {
    this.c.store.setSettings({ printer })
    this.changed()
  }

  private changed(): void {
    this.c.window()?.webContents.send(IPC.settingsChanged)
  }

  /** Nhờ giao diện vẽ tờ in thử. Không trả lời nghĩa là màn hình app bị treo. */
  private drawPage(inches: [number, number], strip: boolean): Promise<string> {
    const win = this.c.window()
    if (!win) throw new Error('Cửa sổ RonBooth đang đóng.')
    const id = this.nextPage++
    return new Promise((resolve, reject) => {
      const t = setTimeout(() => {
        this.pages.delete(id)
        reject(new Error('Màn hình RonBooth không phản hồi, cần mở lại app.'))
      }, 10000)
      this.pages.set(id, (image) => {
        clearTimeout(t)
        this.pages.delete(id)
        resolve(image)
      })
      win.webContents.send(IPC.remoteTestPage, { id, inches, strip })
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

  async run(cmd: RemoteCommand): Promise<string> {
    const { store, camera } = this.c
    const p = store.getSettings().printer
    switch (cmd.type) {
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
        const lost = [cur.cupsPageSize && !keep && 'khổ giấy', cur.devmode && 'cài đặt driver đã lưu'].filter(Boolean).join(' và ')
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
        const r = await this.c.testPrint(v.name, v.cupsPageSize, strip, inches, await this.drawPage(inches, strip), v.devmode)
        if (!r.ok) throw new Error(`In thử lỗi: ${r.error}`)
        return `Đã gửi lệnh in thử khổ ${cmd.paper}${r.note ? `: ${r.note}` : '.'}`
      }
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
