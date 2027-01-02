import { execFile } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { app, BrowserWindow, dialog, ipcMain, nativeImage, type Rectangle, safeStorage, session, shell, ShareMenu, type WebContents } from 'electron'
import { IPC } from '@shared/ipc'
import type { AiWish, AlbumStatus, BoothEvent, Settings, Template, UploadLink } from '@shared/types'
import { paperInches, paperOf, validateSlots } from '@shared/layout'
import { AiBooth } from './ai'
import { albumFiles, driveFileUrl, driveFolderUrl, ensureEventFolders, folderName, isGoogleDrivePath, readDriveId, syncEvent, syncSession } from './album'
import { CameraManager, helperPath } from './camera/manager'
import { listUsbCameras, pickDriver } from './camera/detect'
import { installSonyDriver } from './camera/sony-driver'
import type { CameraPropKey } from '@shared/camera-props'
import { PhoneAlbum, SignedOut } from './phone-album'
import { ManagerView } from './manager-view'
import { isKioskKey } from './kiosk-key'
import { LiveStream } from './live-stream'
import { dropMain, remoteState, setAtBooth } from '@shared/remote-allow'
import { addPrinted } from '@shared/event-stats'
import { EventCounter } from './event-counter'
import { removeSessions, type Removed } from './remove-sessions'
import { RemoteClient } from './remote'
import { a4Printers, noteError, printerTarget, RemoteRunner } from './remote-run'
import { DEFAULT_SERVER, issueKey, License, ownerKeyFile } from './license'
import { Updater } from './updater'
import { listPageSizes, listPrinters, listUsbPrinters, macPreset, printerQueues, printImage } from './print'
import { poolNote, PrintPool } from './print-pool'
import { winDriverSetup, winPreset } from './print-win'
import { DEFAULT_SETUP, type PrintSetup } from '@shared/print-preset'
import { adjustedFile } from './print-adjust'
import { PRINTER_DRIVERS } from '@shared/printer-drivers'
import { ShareServer } from './share'
import { dataUrlToBuffer, Store } from './store'
import { liveTurn } from '@shared/turn'
import { previewTurn } from './camera/turn'
import { hasExifRotation, keepQrChoice, WebAlbum } from './web-album'
import { WebInbox } from './web-inbox'

let mainWindow: BrowserWindow | null = null
const store = new Store(path.join(app.getPath('userData'), 'data'))
const counter = new EventCounter(store)
let updater: Updater
const pool = new PrintPool(printerQueues)
const license = new License(path.join(app.getPath('userData'), 'license.json'))
const NOT_LICENSED = 'Hết thời gian dùng thử. Vào Admin > Bản quyền để nhập key.'
function requireLicense(): void {
  if (!license.usable()) throw new Error(NOT_LICENSED)
}
const helperRoot = app.isPackaged
  ? path.join(process.resourcesPath, 'camera-helper')
  : path.join(app.getAppPath(), 'resources', process.platform === 'win32' ? 'camera-helper-win' : 'camera-helper')
const camera = new CameraManager(helperRoot)
const share = new ShareServer(
  (id) => store.findSession(id),
  (rec) => store.getEvent(rec.eventId)?.name ?? 'RonBooth'
)

// ---- Album (Google Drive / NAS qua thư mục đồng bộ) ----
const albumState: Omit<AlbumStatus, 'folders'> = { lastRun: null, copied: 0, errors: [] }
let albumBusy: Promise<unknown> = Promise.resolve()

function albumStatus(): AlbumStatus {
  return { folders: store.getSettings().album.folders, ...albumState }
}

const driveLinks = new Map<string, string>()

/**
 * Link Google Drive của ảnh chính (hoặc GIF ghép từ khung) của một lượt chụp: chờ app chép ảnh vào thư mục Google Drive,
 * rồi chờ Google Drive cho máy tính tải lên và gắn mã file. Ảnh xem được nếu thư mục cha đã chia sẻ
 * "Bất kỳ ai có đường liên kết".
 */
async function driveLink(sessionId: string, what?: 'gif'): Promise<string | null> {
  const key = `${sessionId}/${what ?? ''}`
  const hit = driveLinks.get(key)
  if (hit) return hit
  const rec = store.findSession(sessionId)
  const ev = rec && store.getEvent(rec.eventId)
  if (!rec || !ev || (what === 'gif' && !rec.gifFile)) return null
  const { folders, originals } = store.getSettings().album
  const roots = folders.filter((f) => f && isGoogleDrivePath(f))
  if (!roots.length) return null
  await albumBusy
  const name = albumFiles(rec, originals).find((f) => f.src === (what === 'gif' ? rec.gifFile : rec.compositeFile))!.name
  const files = roots.map((r) => path.join(r, folderName(ev), name))
  if (!files.some((f) => fs.existsSync(f))) await albumJob((fs2, orig) => syncSession(rec, ev, fs2, orig))
  for (const f of files) {
    if (!fs.existsSync(f)) continue
    const id = await readDriveId(f, 60000)
    if (id) {
      const url = driveFileUrl(id)
      driveLinks.set(key, url)
      return url
    }
  }
  return null
}

let lastCamKey = ''
let autoBusy = false
/** Kết nối hỏng (vd. app khác đang giữ máy ảnh): thử lại sau 15 giây, không thử dồn dập. */
let autoRetryAt = 0

/**
 * Tự dò máy ảnh: mỗi 3 giây xem danh sách USB. Khi có máy ảnh mới cắm vào (hoặc lúc mở app),
 * chọn cách kết nối hợp với hãng, lưu lại và kết nối luôn. Rút máy ra thì ngắt kết nối để lần cắm sau kết nối lại từ đầu.
 */
async function autoDetectCamera(): Promise<void> {
  if (autoBusy || Date.now() < autoRetryAt || store.getSettings().camera.autoDetect === false) return
  autoBusy = true
  try {
    const cams = await listUsbCameras()
    const cam = cams[0]
    const key = cam ? `${cam.vendorId}:${cam.name}` : ''
    if (key === lastCamKey) return
    lastCamKey = key
    const notify = (message: string): void => mainWindow?.webContents.send(IPC.cameraAuto, { status: camera.status(), message })
    if (!cam) {
      const kind = store.getSettings().camera.driver
      if (kind !== 'webcam') {
        await camera.disconnect()
        notify('Đã rút máy ảnh.')
      }
      return
    }
    const s = store.getSettings()
    const driver = pickDriver(cam, {
      canon: fs.existsSync(helperPath(helperRoot, 'canon')),
      sony: fs.existsSync(helperPath(helperRoot, 'sony')),
      lumix: fs.existsSync(helperPath(helperRoot, 'lumix'))
    })
    if (!driver) {
      // Windows không có gphoto2: giữ nguồn ảnh đang chọn, chỉ báo cho biết.
      notify(`Thấy ${cam.name}, nhưng bản cài này chưa kèm chương trình điều khiển ${cam.brand === 'canon' ? 'Canon' : cam.brand === 'sony' ? 'Sony' : cam.brand === 'panasonic' ? 'Lumix' : 'hãng này'} qua USB.`)
      return
    }
    if (s.camera.driver !== driver) {
      store.setSettings({ camera: { ...s.camera, driver } })
      camera.setKind(driver)
    }
    if (!camera.status().connected) await camera.connect()
    const st = camera.status()
    if (!st.connected) {
      lastCamKey = ''
      autoRetryAt = Date.now() + 15000
    }
    notify(st.connected ? `Đã tự kết nối ${st.model ?? cam.name}.` : `Thấy ${cam.name} nhưng chưa kết nối được: ${st.message ?? ''}`)
  } catch (e) {
    console.warn('[camera] tự dò lỗi:', (e as Error).message)
  } finally {
    autoBusy = false
  }
}

/** Ghi lại lần in khung dải gần nhất để tra khi máy không cắt. */
function logCut(printer: string | undefined, r: { cut?: string; cutDetail?: string; paper?: string }): void {
  if (process.platform !== 'win32') return
  const text = [new Date().toISOString(), `RonBooth ${app.getVersion()}`, printer ?? '(mặc định)', r.paper ?? '', r.cut ?? '', r.cutDetail ?? ''].join('\n')
  fs.writeFile(path.join(store.dataDir, 'cat-doi.txt'), text, () => {})
}

/** Nhật ký chia tờ cho hai máy A4: biết mỗi lần bấm in đã gửi mấy tờ ra máy nào. */
function logA4(text: string): void {
  const file = path.join(store.dataDir, 'in-a4-nhat-ky.txt')
  try {
    if (fs.existsSync(file) && fs.statSync(file).size > 200000) fs.renameSync(file, `${file}.cu`)
    fs.appendFileSync(file, `${new Date().toISOString()} ${app.getVersion()} ${text}\n`)
  } catch {
    // Không ghi được nhật ký thì vẫn in.
  }
}

/** In tờ thử do giao diện vẽ sẵn. */
async function testPrint(
  printerName?: string,
  cupsPageSize?: string,
  strip?: boolean,
  inches?: [number, number],
  image?: string,
  devmode?: string,
  cupsOptions?: string[]
): Promise<{ ok: boolean; error?: string; note?: string }> {
  const s = store.getSettings()
  const sample = path.join(app.getPath('temp'), 'ronbooth-test.jpg')
  try {
    // Ảnh thử do giao diện vẽ sẵn bằng canvas (cửa sổ ẩn chụp màn hình hay lỗi UnknownVizError trên Mac).
    if (!image?.startsWith('data:image/')) throw new Error('Thiếu ảnh in thử')
    fs.writeFileSync(sample, Buffer.from(image.slice(image.indexOf(',') + 1), 'base64'))
    const size = inches ?? [4, 6]
    const paper = paperOf(size, strip)
    const imageFile = adjustedFile(sample, !!strip, size[0], s.printer.adjust?.[paper])
    const r = await printImage({ imageFile, orientation: 'portrait', copies: 1, printerName: printerName || s.printer.name, cupsPageSize, inches: size, strip: !!strip, devmode, cupsOptions })
    if (strip) logCut(printerName || s.printer.name, r)
    const note =
      strip && r.cut === 'on'
        ? 'đã yêu cầu driver cắt đôi. Nếu tờ in vẫn chưa cắt, bấm "Cài đặt driver" ở trên, bật "2inch cut" rồi bấm OK'
        : strip && (r.cut === 'none' || r.cut === 'error')
          ? 'app không tự bật được cắt đôi với driver này. Bấm "Cài đặt driver" ở trên, bật "2inch cut" rồi bấm OK'
          : undefined
    return { ok: true, note }
  } catch (e) {
    return { ok: false, error: (e as Error).message }
  }
}

/** Lưu cài đặt rồi áp dụng ngay những phần đang chạy. */
async function applySettings(patch: Partial<Settings>): Promise<void> {
  const next = store.setSettings(keepQrChoice(store.getSettings(), patch))
  if (patch.camera?.driver) camera.setKind(next.camera.driver)
  if (patch.share) await startShare()
  if (patch.album) for (const ev of store.listEvents()) void linkEventAlbum(ev.id)
  if (patch.kiosk !== undefined) mainWindow?.setKiosk(patch.kiosk)
}

/** Máy ảnh gắn dọc: nhớ góc xoay của ảnh chụp để hình xem trước đứng đúng theo, kể cả sau khi mở lại app. */
function learnTurn(photo: Buffer): void {
  const live = camera.lastFrame
  const turn = previewTurn(photo, live && { jpeg: live, ...nativeImage.createFromBuffer(live).getSize() })
  const cur = store.getSettings().camera
  if (turn === (cur.previewTurn ?? 0)) return
  store.setSettings({ camera: { ...cur, previewTurn: turn } })
  mainWindow?.webContents.send(IPC.settingsChanged)
}

async function setKiosk(on: boolean): Promise<void> {
  await applySettings({ kiosk: on })
  mainWindow?.webContents.send(IPC.settingsChanged)
}

/**
 * Phím tắt kiosk. Bật thì bật ngay, tắt thì giao diện hỏi PIN.
 * Phải chặn phím ở đây: menu mặc định của Electron cũng dùng F11 để thoát toàn màn hình mà không hỏi gì.
 */
function watchKioskKey(wc: WebContents): void {
  wc.on('before-input-event', (e, input) => {
    if (!isKioskKey(input, process.platform)) return
    e.preventDefault()
    if (input.type !== 'keyDown' || input.isAutoRepeat) return
    if (store.getSettings().kiosk) mainWindow?.webContents.send(IPC.appKioskOff)
    else void setKiosk(true)
  })
}

function saveEvent(ev: BoothEvent): BoothEvent {
  const saved = store.saveEvent(ev)
  void linkEventAlbum(saved.id)
  return saved
}

const allow = (): ReturnType<typeof remoteState> => remoteState(store.getSettings().remote, license.session()?.email)
const removeShots = (eventId: string, ids: string[]): Promise<Removed> =>
  removeSessions({ store, counter, trash: (dir) => shell.trashItem(dir), webRemoved: (rec) => web.removed(rec) }, eventId, ids)
const runner: RemoteRunner = new RemoteRunner({ removeSessions: removeShots, allow, account: () => license.session()?.email, store, counter, camera, updater: () => updater, window: () => mainWindow, testPrint, applySettings, saveEvent, startLive: () => live.start(), webAlbum: (id) => web.eventUrl(id) })
const live: LiveStream = new LiveStream({
  session: () => license.session(),
  allowed: () => allow().live,
  busy: () => runner.busy(),
  native: () => camera.status().driver !== 'webcam',
  rotate: () => liveTurn(store.getSettings().camera),
  watch: (cb) => camera.watch(cb),
  unwatch: () => camera.unwatch(),
  webcam: async () => dataUrlToBuffer(await runner.draw<string>({ kind: 'live' })),
  webcamStop: () => void (mainWindow && runner.draw({ kind: 'live-stop' }).catch(() => undefined)),
  shrink: (jpeg) => {
    if (jpeg.length < 50000) return jpeg
    const img = nativeImage.createFromBuffer(jpeg)
    return img.isEmpty() ? jpeg : (img.getSize().width > 640 ? img.resize({ width: 640, quality: 'good' }) : img).toJPEG(60)
  },
  onWatching: (on) => mainWindow?.webContents.send(IPC.remoteWatching, on)
})
const remote = new RemoteClient({
  session: () => license.session(),
  enabled: () => allow().enabled,
  status: () => runner.status(),
  allow,
  revoke: () => {
    store.setSettings({ remote: dropMain(allow()) })
    mainWindow?.webContents.send(IPC.settingsChanged)
  },
  about: () => ({ name: os.hostname(), version: app.getVersion() }),
  run: (cmd, file) => runner.run(cmd, file)
})

const web: WebAlbum = new WebAlbum({
  store,
  session: () => license.session(),
  shrink: (jpeg) => {
    if (jpeg.length < 1_200_000 || hasExifRotation(jpeg)) return jpeg
    const img = nativeImage.createFromBuffer(jpeg)
    if (img.isEmpty()) return jpeg
    const { width, height } = img.getSize()
    const k = 2400 / Math.max(width, height)
    return (k < 1 ? img.resize({ width: Math.round(width * k), quality: 'good' }) : img).toJPEG(88)
  },
  thumb: (jpeg) => {
    const img = nativeImage.createFromBuffer(jpeg)
    if (img.isEmpty()) return jpeg
    return (img.getSize().width > 480 ? img.resize({ width: 480, quality: 'good' }) : img).toJPEG(78)
  }
})

const inbox = new WebInbox(web, (jpeg) => !nativeImage.createFromBuffer(jpeg).isEmpty())
const phoneAlbum = new PhoneAlbum({
  dataDir: store.dataDir,
  server: () => license.status().server ?? DEFAULT_SERVER,
  lock: (text) => safeStorage.encryptString(text).toString('base64'),
  unlock: (text) => safeStorage.decryptString(Buffer.from(text, 'base64'))
})
/** Hết phiên đăng nhập là chuyện thường, giao diện nhận null để hiện lại ô đăng nhập. */
const orSignedOut = <T>(p: Promise<T>): Promise<T | null> =>
  p.catch((e) => {
    if (e instanceof SignedOut) return null
    throw e
  })
const ai = new AiBooth(web, (image) => !nativeImage.createFromBuffer(image).isEmpty())

async function adoptWeb(): Promise<void> {
  if (await web.adoptDefault(() => runner.busy())) mainWindow?.webContents.send(IPC.settingsChanged)
}
const manager = new ManagerView(() => mainWindow, () => license.session(), watchKioskKey)

/** Xếp hàng các lần chép để không chạy chồng lên nhau. */
function albumJob(run: (folders: string[], originals: boolean) => Promise<{ copied: number; errors: string[] }>): Promise<AlbumStatus> {
  const job = albumBusy.then(async () => {
    const { folders: all, originals } = store.getSettings().album
    const folders = all.filter(Boolean)
    if (folders.length === 0) return albumStatus()
    const r = await run(folders, originals)
    albumState.lastRun = Date.now()
    albumState.copied += r.copied
    albumState.errors = r.errors
    if (r.errors.length) console.warn('[album]', r.errors.join('; '))
    return albumStatus()
  })
  albumBusy = job.catch(() => undefined)
  return job
}

/**
 * Tạo sẵn thư mục album của sự kiện. Nếu có thư mục nằm trong Google Drive và sự kiện chưa có link
 * album do người dùng tự dán, lấy mã thư mục Drive để điền link album cho khách quét.
 * (Chia sẻ "Bất kỳ ai có đường liên kết" cho thư mục cha một lần là mọi thư mục sự kiện bên trong đều mở được.)
 */
const linking = new Set<string>()
async function linkEventAlbum(eventId: string): Promise<void> {
  if (linking.has(eventId)) return
  linking.add(eventId)
  try {
    const ev = store.getEvent(eventId)
    if (!ev) return
    const dirs = await ensureEventFolders(ev, store.getSettings().album.folders)
    const drive = dirs.find(isGoogleDrivePath)
    if (!drive || (ev.albumUrl && !ev.albumAuto)) return
    const id = await readDriveId(drive, 60000)
    if (!id) return
    // Đọc lại: người dùng có thể đã sửa sự kiện trong lúc chờ Drive cấp mã.
    const cur = store.getEvent(eventId)
    if (!cur || (cur.albumUrl && !cur.albumAuto)) return
    const url = driveFolderUrl(id)
    if (cur.albumUrl !== url) store.saveEvent({ ...cur, albumUrl: url, albumAuto: true })
  } catch (e) {
    console.warn('[album] không lấy được link Drive:', (e as Error).message)
  } finally {
    linking.delete(eventId)
  }
}

/** Chép mọi lượt còn thiếu của sự kiện đang chạy (khi mở app, mỗi 5 phút, hoặc bấm nút). */
function albumSyncCurrent(): Promise<AlbumStatus> {
  const ev = store.getEvent(store.getSettings().currentEventId)
  if (!ev) return Promise.resolve(albumStatus())
  void linkEventAlbum(ev.id)
  return albumJob((folders, originals) => syncEvent(store.listSessions(ev.id), ev, folders, originals))
}

function createWindow(): void {
  const s = store.getSettings()
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 800,
    backgroundColor: '#000000',
    kiosk: s.kiosk,
    autoHideMenuBar: true,
    title: 'RonBooth',
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      sandbox: false
    }
  })
  if (process.env.ELECTRON_RENDERER_URL) void mainWindow.loadURL(process.env.ELECTRON_RENDERER_URL)
  else void mainWindow.loadFile(path.join(__dirname, '../renderer/index.html'))
  watchKioskKey(mainWindow.webContents)
  mainWindow.on('closed', () => (mainWindow = null))
  // Giao diện tải lại thì trang quản lý đang mở phải biến mất theo.
  mainWindow.webContents.on('did-start-navigation', (d) => {
    if (d.isMainFrame && !d.isSameDocument) manager.hide()
  })
}

async function startShare(): Promise<void> {
  const s = store.getSettings()
  if (!s.share.enabled) return share.stop()
  try {
    await share.start(s.share.port)
  } catch (e) {
    console.error('Không mở được máy chủ chia sẻ ảnh:', e)
  }
}

function registerIpc(): void {
  // Cài đặt
  ipcMain.handle(IPC.settingsGet, () => {
    const { adminPin: _pin, ...rest } = store.getSettings()
    return { ...rest, adminPin: '' }
  })
  ipcMain.handle(IPC.settingsSet, async (_e, patch: Partial<Settings>) => {
    const clean = { ...patch }
    if (!clean.adminPin) delete clean.adminPin
    // Hỗ trợ từ xa chỉ bật/tắt được qua remoteSetEnabled (có hỏi PIN).
    delete clean.remote
    await applySettings(clean)
    return { ...store.getSettings(), adminPin: '' }
  })
  ipcMain.handle(IPC.settingsCheckPin, (_e, pin: string) => String(pin) === store.getSettings().adminPin)

  // Sự kiện
  ipcMain.handle(IPC.eventsList, () => store.listEvents())
  ipcMain.handle(IPC.eventsSave, (_e, ev: BoothEvent) => saveEvent(ev))
  ipcMain.handle(IPC.eventsRemove, (_e, id: string) => store.removeEvent(id))
  ipcMain.handle(IPC.eventsCurrent, () => store.getEvent(store.getSettings().currentEventId))
  ipcMain.handle(IPC.eventsSetCurrent, (_e, id: string) => void store.setSettings({ currentEventId: id }))
  ipcMain.handle(IPC.eventsResetPrint, (_e, id: string) => {
    const ev = store.getEvent(id)
    if (ev) store.saveEvent({ ...ev, printCount: 0 })
  })

  // Khung
  ipcMain.handle(IPC.templatesList, () => store.listTemplates())
  ipcMain.handle(IPC.templatesSave, (_e, t: Template) => {
    const err = validateSlots(t.slots)
    if (err) throw new Error(err)
    return store.saveTemplate(t)
  })
  ipcMain.handle(IPC.templatesRemove, (_e, id: string) => store.removeTemplate(id))
  ipcMain.handle(IPC.templatesPickOverlay, async () => {
    const r = await dialog.showOpenDialog(mainWindow!, {
      title: 'Chọn ảnh khung (PNG trong suốt)',
      filters: [{ name: 'PNG', extensions: ['png'] }],
      properties: ['openFile']
    })
    if (r.canceled || !r.filePaths[0]) return null
    // Chép vào thư mục dữ liệu để khung không mất khi file gốc bị xoá.
    const dir = path.join(store.dataDir, 'overlays')
    fs.mkdirSync(dir, { recursive: true })
    const dst = path.join(dir, `${Date.now()}-${path.basename(r.filePaths[0])}`)
    fs.copyFileSync(r.filePaths[0], dst)
    return dst
  })
  ipcMain.handle(IPC.templatesReadOverlay, (_e, p: string) => {
    const dir = path.join(store.dataDir, 'overlays')
    const full = path.resolve(p)
    if (!full.startsWith(dir + path.sep) || !fs.existsSync(full)) return null
    const mime = /\.jpe?g$/i.test(full) ? 'image/jpeg' : 'image/png'
    return `data:${mime};base64,${fs.readFileSync(full).toString('base64')}`
  })
  ipcMain.handle(IPC.templatesPickBackgrounds, async () => {
    const r = await dialog.showOpenDialog(mainWindow!, {
      title: 'Chọn ảnh nền cho phông xanh',
      filters: [{ name: 'Ảnh', extensions: ['jpg', 'jpeg', 'png'] }],
      properties: ['openFile', 'multiSelections']
    })
    if (r.canceled) return []
    const dir = path.join(store.dataDir, 'overlays')
    fs.mkdirSync(dir, { recursive: true })
    return r.filePaths.map((f, i) => {
      const dst = path.join(dir, `${Date.now()}-${i}-${path.basename(f)}`)
      fs.copyFileSync(f, dst)
      return dst
    })
  })

  ipcMain.handle(IPC.templatesPickWelcome, async () => {
    const r = await dialog.showOpenDialog(mainWindow!, {
      title: 'Chọn hình nền màn hình chờ',
      filters: [{ name: 'Ảnh', extensions: ['jpg', 'jpeg', 'png'] }],
      properties: ['openFile']
    })
    if (r.canceled || !r.filePaths[0]) return null
    if (nativeImage.createFromPath(r.filePaths[0]).isEmpty()) throw new Error('Không đọc được ảnh này.')
    const dir = path.join(store.dataDir, 'overlays')
    fs.mkdirSync(dir, { recursive: true })
    const dst = path.join(dir, `${Date.now()}-${path.basename(r.filePaths[0])}`)
    fs.copyFileSync(r.filePaths[0], dst)
    return dst
  })

  // Máy ảnh
  ipcMain.handle(IPC.cameraStatus, () => camera.status())
  ipcMain.handle(IPC.cameraConnect, () => camera.connect())
  ipcMain.handle(IPC.cameraDisconnect, () => camera.disconnect())
  ipcMain.handle(IPC.cameraStartLive, (e) =>
    camera.startLiveView((jpeg) => {
      if (!e.sender.isDestroyed()) e.sender.send(IPC.cameraFrame, `data:image/jpeg;base64,${jpeg.toString('base64')}`)
    })
  )
  ipcMain.handle(IPC.cameraStopLive, () => camera.stopLiveView())
  ipcMain.handle(IPC.cameraProps, () => camera.props())
  ipcMain.handle(IPC.cameraSetProp, (_e, key: CameraPropKey, value: string) => camera.setProp(key, String(value)))
  ipcMain.handle(IPC.cameraSonyDriver, () => installSonyDriver(helperRoot))
  ipcMain.handle(IPC.cameraCapture, async () => {
    requireLicense()
    try {
      const jpeg = await camera.capture()
      learnTurn(jpeg)
      return `data:image/jpeg;base64,${jpeg.toString('base64')}`
    } catch (e) {
      noteError(`Chụp lỗi: ${(e as Error).message}`)
      throw e
    }
  })

  // Lượt chụp
  ipcMain.handle(IPC.sessionSave, (_e, input) => {
    const rec = store.saveSession(input)
    // Mã QR đã nằm trên tờ in: đưa ảnh lên ngay, không chờ màn cảm ơn hỏi link.
    web.changed(rec)
    const ev = store.getEvent(rec.eventId)
    // Chép vào album ở nền, không bắt khách chờ.
    if (ev) void albumJob((folders, originals) => syncSession(rec, ev, folders, originals))
    return rec
  })
  ipcMain.handle(IPC.sessionAddGif, (_e, eventId: string, sessionId: string, gif: string) => {
    const rec = store.addGif(eventId, sessionId, gif)
    if (rec) web.changed(rec)
    const ev = rec && store.getEvent(rec.eventId)
    if (ev) void albumJob((folders, originals) => syncSession(rec, ev, folders, originals))
    return rec
  })
  ipcMain.handle(IPC.sessionGif, (_e, eventId: string, sessionId: string) => {
    const f = store.getSession(eventId, sessionId)?.gifFile
    return f && fs.existsSync(f) ? `data:image/gif;base64,${fs.readFileSync(f).toString('base64')}` : null
  })
  ipcMain.handle(IPC.sessionList, (_e, eventId: string) => store.listSessions(eventId))
  ipcMain.handle(IPC.sessionRemove, async (_e, eventId: string, ids: string[]) => {
    const r = await removeShots(eventId, ids)
    if (r.failed) throw new Error(r.error)
    return r.done.length
  })
  ipcMain.handle(IPC.sessionExportCsv, async (_e, fileName: string, csv: string) => {
    const r = await dialog.showSaveDialog(mainWindow!, {
      defaultPath: path.join(app.getPath('documents'), fileName.replace(/[\\/:*?"<>|]/g, '-')),
      filters: [{ name: 'CSV (mở bằng Excel, Numbers)', extensions: ['csv'] }]
    })
    if (r.canceled || !r.filePath) return null
    // BOM để Excel đọc đúng tiếng Việt.
    fs.writeFileSync(r.filePath, '\ufeff' + csv)
    shell.showItemInFolder(r.filePath)
    return r.filePath
  })
  ipcMain.handle(IPC.sessionImage, (_e, eventId: string, sessionId: string, width: number) => {
    const rec = store.getSession(eventId, sessionId)
    if (!rec || !fs.existsSync(rec.compositeFile)) return null
    // Ảnh động: trả nguyên file GIF để màn xem ảnh vẫn thấy chuyển động.
    if (rec.compositeFile.endsWith('.gif')) return `data:image/gif;base64,${fs.readFileSync(rec.compositeFile).toString('base64')}`
    const img = nativeImage.createFromPath(rec.compositeFile)
    if (img.isEmpty()) return null
    const w = Math.max(100, Math.min(1600, Math.round(width) || 400))
    const out = img.getSize().width > w ? img.resize({ width: w, quality: 'good' }) : img
    return `data:image/jpeg;base64,${out.toJPEG(85).toString('base64')}`
  })
  ipcMain.handle(IPC.sessionOpenFolder, (_e, eventId: string) => {
    const dir = store.eventDir(eventId)
    fs.mkdirSync(dir, { recursive: true })
    void shell.openPath(dir)
  })

  // Máy in
  ipcMain.handle(IPC.printerPreset, async (_e, name: string | undefined, setup: Partial<PrintSetup>, devmode?: string) => {
    const printer = name || store.getSettings().printer.name
    try {
      if (process.platform === 'darwin') return await macPreset(printer, { ...DEFAULT_SETUP, ...setup })
      if (process.platform !== 'win32') return { error: 'Chỉ dùng được trên Windows và Mac' }
      const r = await winPreset(printer, setup, devmode)
      // Ghi lại để biết driver của máy này khai báo những gì khi có mục không đặt được.
      const text = [new Date().toISOString(), `RonBooth ${app.getVersion()}`, r.printer, r.driver, JSON.stringify({ setup, applied: r.applied, now: r.now, alts: r.alts }), r.info].join('\n')
      fs.writeFile(path.join(store.dataDir, 'in-a4.txt'), text, () => {})
      if (setup.borderless && r.applied.borderless !== 'ok') noteError(`Máy in A4 không tràn viền được: ${r.driver}, ${JSON.stringify(r.applied)}, ${r.info}`.slice(0, 600))
      return r
    } catch (e) {
      return { error: (e as Error).message }
    }
  })
  ipcMain.handle(IPC.printerDriverSetup, async (_e, name?: string, devmode?: string) => {
    if (process.platform !== 'win32') return {}
    try {
      // Gắn bảng cài đặt vào cửa sổ app để không bị che khi app toàn màn hình.
      const h = mainWindow?.getNativeWindowHandle()
      const owner = h ? (h.length >= 8 ? h.readBigInt64LE() : BigInt(h.readInt32LE())).toString() : undefined
      return await winDriverSetup({ printer: name || store.getSettings().printer.name, devmode, owner })
    } catch (e) {
      return { error: (e as Error).message }
    }
  })
  ipcMain.handle(IPC.printerList, () => listPrinters(mainWindow!))
  ipcMain.handle(IPC.printerPrint, async (_e, input: { sessionId: string; eventId: string; copies: number; printerName?: string }) => {
    if (!license.usable()) return { ok: false, error: NOT_LICENSED }
    const s = store.getSettings()
    if (!s.printer.enabled) return { ok: false, error: 'Chức năng in đang tắt' }
    const ev = store.getEvent(input.eventId)
    const rec = store.getSession(input.eventId, input.sessionId)
    if (!ev || !rec) return { ok: false, error: 'Không tìm thấy lượt chụp' }
    if (rec.compositeFile.endsWith('.gif')) return { ok: false, error: 'Ảnh động không in được' }
    const copies = Math.max(1, Math.min(10, input.copies))
    if (ev.printLimit > 0 && ev.printCount + copies > ev.printLimit) {
      return { ok: false, limitReached: true, printCount: ev.printCount, error: 'Đã hết lượt in của sự kiện' }
    }
    const tpl = store.getTemplate(rec.templateId)
    // Khung dải 2x6 ra máy in thứ 2 (cắt đôi) nếu đã cài; khung riêng của từng khung vẫn được ưu tiên.
    const paper = tpl?.paper ?? '4x6'
    const dest = printerTarget(s.printer, paper)
    const ownPrinter = input.printerName || tpl?.printerName
    const count = (n: number): number | undefined => {
      const updated = store.addPrints(ev.id, n)
      store.patchSession(ev.id, rec.id, (r) => addPrinted(r, n, Date.now()))
      return updated?.printCount
    }
    try {
      const job = {
        imageFile: adjustedFile(rec.compositeFile, paper === '2x6', paperInches(paper)[0], s.printer.adjust?.[paper]),
        orientation: tpl?.orientation ?? rec.plain ?? ('portrait' as const),
        inches: paperInches(paper),
        strip: paper === '2x6'
      }
      // Khung A4 không gán máy riêng: chia tờ cho hai máy in A4, mỗi máy dùng cài đặt driver của nó.
      const pair = paper === 'A4' && !ownPrinter ? a4Printers(s.printer) : []
      if (pair.length > 1) {
        const r = await pool.print(pair.map((x) => x.name!), copies, async (name) => {
          const c = pair.find((x) => x.name === name)!
          const done = await printImage({ ...job, copies: 1, printerName: name, cupsPageSize: (name === dest.name && tpl?.cupsPageSize) || c.cupsPageSize, devmode: c.devmode, cupsOptions: c.cupsOptions })
          logA4(`${name}: 1/${copies} tờ, số bản trong driver: ${done.copies ?? '-'}`)
        })
        logA4(`Đặt in ${copies} tờ, đã gửi ${JSON.stringify(r.sent)}, bỏ qua ${JSON.stringify(r.skipped)}${r.error ? `, lỗi: ${r.error}` : ''}`)
        const sent = Object.values(r.sent).reduce((x, y) => x + y, 0)
        const note = poolNote(r)
        if (note.staff) noteError(note.staff)
        const printCount = sent ? count(sent) : ev.printCount
        if (r.error) return { ok: false, printCount, sent, error: sent ? `Chỉ gửi được ${sent}/${copies} tờ. ${r.error}` : r.error }
        return { ok: true, printCount, note: note.guest }
      }
      const r = await printImage({
        ...job,
        copies,
        printerName: ownPrinter || dest.name,
        cupsPageSize: tpl?.cupsPageSize || (tpl?.printerName ? undefined : dest.cupsPageSize),
        // Cài đặt driver chỉ đúng cho máy in đã lưu.
        devmode: ownPrinter && ownPrinter !== dest.name ? undefined : dest.devmode,
        cupsOptions: ownPrinter && ownPrinter !== dest.name ? undefined : dest.cupsOptions
      })
      if (paper === '2x6') logCut(ownPrinter || dest.name, r)
      return { ok: true, printCount: count(copies) }
    } catch (e) {
      noteError(`In lỗi: ${(e as Error).message}`)
      return { ok: false, error: (e as Error).message }
    }
  })
  ipcMain.handle(IPC.printerUsb, () => listUsbPrinters())
  // AirDrop (chỉ Mac): mở menu chia sẻ của macOS với ảnh của lượt chụp, khách chọn AirDrop rồi chọn iPhone của mình.
  ipcMain.handle(IPC.shareAirdrop, (_e, input: { sessionId: string; eventId: string }) => {
    if (process.platform !== 'darwin' || !mainWindow) return false
    const rec = store.getSession(input.eventId, input.sessionId)
    if (!rec || !fs.existsSync(rec.compositeFile)) return false
    const files = [rec.compositeFile, rec.gifFile].filter((f): f is string => !!f && fs.existsSync(f))
    new ShareMenu({ filePaths: files }).popup({ window: mainWindow })
    return true
  })
  ipcMain.handle(IPC.printerDriverPage, (_e, id: string) => {
    const d = PRINTER_DRIVERS.find((x) => x.id === id)
    if (d) void shell.openExternal(d.url)
  })
  ipcMain.handle(IPC.printerSystemSettings, () =>
    shell.openExternal(
      process.platform === 'darwin' ? 'x-apple.systempreferences:com.apple.Print-Scanner-Settings.extension' : 'ms-settings:printers'
    )
  )
  ipcMain.handle(IPC.printerTest, (_e, ...a: Parameters<typeof testPrint>) => testPrint(...a))

  ipcMain.handle(IPC.printerModel, (_e, name?: string) => {
    const n = name || store.getSettings().printer.name
    if (process.platform !== 'darwin' || !n) return null
    return new Promise<string | null>((resolve) =>
      execFile('lpoptions', ['-p', n], { timeout: 5000 }, (err, out) => {
        if (err) return resolve(null)
        const m = /printer-make-and-model='([^']*)'|printer-make-and-model=(\S+)/.exec(out)
        resolve(m ? (m[1] ?? m[2] ?? '').replace(/\\ /g, ' ') : null)
      })
    )
  })
  ipcMain.handle(IPC.printerPageSizes, (_e, name?: string) => listPageSizes(name || store.getSettings().printer.name))

  // Chia sẻ
  ipcMain.handle(IPC.shareInfo, () => {
    const s = store.getSettings()
    return share.info(s.share.wifiName, s.share.wifiPassword)
  })
  ipcMain.handle(IPC.shareRestart, async () => {
    await startShare()
    const s = store.getSettings()
    return share.info(s.share.wifiName, s.share.wifiPassword)
  })
  ipcMain.handle(IPC.shareUrlFor, (_e, id: string) => share.urlFor(id))
  ipcMain.handle(IPC.shareDriveLink, (_e, id: string, what?: 'gif') => driveLink(id, what))
  ipcMain.handle(IPC.shareWebLink, (_e, id: string) => web.link(id))
  ipcMain.handle(IPC.shareReserveWeb, () => web.reserve())
  ipcMain.handle(IPC.shareWebStatus, () => web.status())
  ipcMain.handle(IPC.shareAlbumLink, async (_e, id: string) => {
    const ev = store.getEvent(id)
    if (!ev) return { url: null, note: null, web: false }
    if (store.getSettings().share.qrSource === 'web') {
      const w = await web.eventLink(id)
      if (w.url) return { ...w, web: true }
      return { url: ev.albumUrl ?? null, note: w.note, web: false }
    }
    return { url: ev.albumUrl ?? null, note: null, web: false }
  })
  ipcMain.handle(IPC.shareAlbumPassword, (_e, id: string, password: string) => web.eventPassword(id, password))
  ipcMain.handle(IPC.shareAlbumRenew, (_e, id: string) => web.renewEvent(id))

  // Khách gửi ảnh từ điện thoại
  ipcMain.handle(IPC.uploadStart, async (e, need: number): Promise<UploadLink | null> => {
    const s = store.getSettings()
    const ev = store.getEvent(s.currentEventId)
    const title = ev?.name ?? 'RonBooth'
    const tell = (channel: string, value: unknown): void => {
      if (!e.sender.isDestroyed()) e.sender.send(channel, value)
    }
    const photo = (jpeg: Buffer): void => tell(IPC.uploadPhoto, `data:image/jpeg;base64,${jpeg.toString('base64')}`)
    // Trang trong Wi‑Fi luôn mở sẵn để dùng khi booth mất mạng.
    const local = share.openInbox(title, photo)
    if (s.share.enabled && s.share.qrSource === 'web') {
      const url = await inbox.open(
        { title, accent: ev?.accentColor, need },
        {
          photo,
          active: () => tell(IPC.uploadChange, null),
          lost: (on) => local && tell(IPC.uploadChange, on ? { url: local, web: false } : { url, web: true })
        }
      )
      if (url) return { url, web: true }
    }
    return local ? { url: local, web: false } : null
  })
  ipcMain.handle(IPC.uploadStop, () => {
    share.closeInbox()
    inbox.close()
  })

  // In ảnh từ app điện thoại
  ipcMain.handle(IPC.phoneStatus, () => phoneAlbum.status())
  ipcMain.handle(IPC.phoneLogin, (_e, name: string, password: string) => phoneAlbum.login(String(name), String(password)))
  ipcMain.handle(IPC.phoneLogout, () => phoneAlbum.logout())
  ipcMain.handle(IPC.phoneEvents, () => orSignedOut(phoneAlbum.events()))
  ipcMain.handle(IPC.phoneChoose, (_e, event: string) => phoneAlbum.choose(String(event)))
  ipcMain.handle(IPC.phoneShots, (_e, event: string, want: number) => orSignedOut(phoneAlbum.shots(String(event), Math.max(1, Math.min(5000, Number(want) || 1)))))
  ipcMain.handle(IPC.phoneImage, async (_e, id: string, size: 'thumb' | 'view' | 'full') => {
    let image = await phoneAlbum.image(String(id), size)
    // Lượt chụp lưu ảnh lẻ dạng JPEG.
    if (image[0] === 0x89) image = nativeImage.createFromBuffer(image).toJPEG(95)
    if (image[0] !== 0xff || image[1] !== 0xd8) throw new Error('Không đọc được ảnh này.')
    return `data:image/jpeg;base64,${image.toString('base64')}`
  })

  // Hoá trang AI
  ipcMain.handle(IPC.aiStatus, () => ai.status())
  ipcMain.handle(IPC.aiDraw, (_e, photo: string, wish: AiWish) => ai.draw(Buffer.from(photo.slice(photo.indexOf(',') + 1), 'base64'), wish))
  ipcMain.handle(IPC.aiAsk, (e) => {
    const ev = store.getEvent(store.getSettings().currentEventId)
    return ai.ask({ title: ev?.name ?? '', accent: ev?.accentColor }, (text) => !e.sender.isDestroyed() && e.sender.send(IPC.aiWish, text))
  })
  ipcMain.handle(IPC.aiCancel, () => ai.cancel())

  // App
  // Album
  ipcMain.handle(IPC.albumStatus, () => albumStatus())
  ipcMain.handle(IPC.albumSyncNow, () => albumSyncCurrent())
  ipcMain.handle(IPC.albumPickFolder, async () => {
    const r = await dialog.showOpenDialog(mainWindow!, {
      title: 'Chọn thư mục album (Google Drive, NAS...)',
      properties: ['openDirectory', 'createDirectory']
    })
    return r.canceled || !r.filePaths[0] ? null : r.filePaths[0]
  })

  ipcMain.handle(IPC.licenseStatus, () => license.status())
  ipcMain.handle(IPC.licenseStartTrial, (_e, name: string, phone: string) => license.startTrial(name, phone))
  ipcMain.handle(IPC.licenseActivate, (_e, key: string) => license.activate(key))
  ipcMain.handle(IPC.licenseCanIssue, () => fs.existsSync(ownerKeyFile()))
  ipcMain.handle(IPC.licenseIssue, (_e, input: { name: string; machineCode: string; days: number }) => issueKey(input))
  ipcMain.handle(IPC.licenseRequestCode, async (_e, email: string) => {
    try {
      await license.requestCode(email)
      return { ok: true }
    } catch (e) {
      return { ok: false, error: (e as Error).message }
    }
  })
  ipcMain.handle(IPC.licenseVerifyCode, async (_e, input: { email: string; code: string; name?: string; phone?: string }) => {
    try {
      const status = await license.verifyCode(input)
      void adoptWeb()
      return { ok: true, status }
    } catch (e) {
      return { ok: false, error: (e as Error).message }
    }
  })
  ipcMain.handle(IPC.licenseRefresh, () => license.refresh())
  ipcMain.handle(IPC.licenseLogout, () => license.logout())

  ipcMain.handle(IPC.updateStatus, () => updater.status())
  ipcMain.handle(IPC.updateCheck, () => updater.check())
  ipcMain.handle(IPC.updateInstall, () => updater.install())

  ipcMain.handle(IPC.remoteInfo, () => remote.info())
  ipcMain.handle(IPC.remoteSetEnabled, async (_e, on: boolean, pin: string) => {
    if (String(pin) !== store.getSettings().adminPin) return 'Sai mã PIN'
    store.setSettings({ remote: setAtBooth(allow(), 'enabled', on === true) })
    if (on === true) void remote.poke()
    else void remote.signOff()
    return null
  })

  ipcMain.handle(IPC.remoteSetAllow, (_e, what: 'photos' | 'live', on: boolean, pin: string) => {
    if (String(pin) !== store.getSettings().adminPin) return 'Sai mã PIN'
    if (what !== 'photos' && what !== 'live') return 'Không có mục này'
    if (!allow().enabled) return 'Bật hỗ trợ từ xa trước'
    store.setSettings({ remote: setAtBooth(allow(), what, on === true) })
    void remote.poke()
    return null
  })

  ipcMain.handle(IPC.managerShow, (_e, r: Rectangle) => manager.show(r))
  ipcMain.handle(IPC.managerMove, (_e, r: Rectangle) => manager.move(r))
  ipcMain.handle(IPC.managerHide, () => manager.hide())

  ipcMain.handle(IPC.appVersion, () => app.getVersion())
  ipcMain.handle(IPC.appPlatform, () => process.platform)
  ipcMain.handle(IPC.appSetKiosk, (_e, on: boolean) => setKiosk(on === true))
  ipcMain.handle(IPC.appQuit, () => app.quit())
}

app.whenReady().then(async () => {
  updater = new Updater()
  updater.cleanOldDownloads()
  // Cho phép giao diện dùng camera (webcam / HDMI capture).
  session.defaultSession.setPermissionRequestHandler((_wc, permission, cb) => cb(permission === 'media' || permission === 'clipboard-sanitized-write'))
  camera.setKind(store.getSettings().camera.driver)
  registerIpc()
  await startShare()
  createWindow()
  void autoDetectCamera()
  setInterval(() => void autoDetectCamera(), 3000)
  // Chép bù ảnh còn thiếu (vd. lúc trước NAS chưa kết nối), rồi kiểm tra lại mỗi 5 phút.
  void albumSyncCurrent()
  setInterval(() => void albumSyncCurrent(), 5 * 60 * 1000)
  // Lấy key mới từ máy chủ tài khoản (gia hạn, khoá) lúc mở app và mỗi 6 giờ.
  void license.refresh()
  setInterval(() => void license.refresh(), 6 * 60 * 60 * 1000)
  // Kiểm tra bản mới lúc mở app và mỗi 6 giờ (chỉ báo, không tự cài giữa sự kiện).
  void updater.check()
  setInterval(() => void updater.check(), 6 * 60 * 60 * 1000)
  void remote.poke()
  // Gửi tiếp ảnh còn chờ từ lần mở app trước.
  void web.run()
  // Máy của công ty tự dùng trang web tải ảnh; tài khoản được đánh dấu sau thì vài phút sau tự đổi.
  void adoptWeb()
  setInterval(() => void adoptWeb(), 5 * 60 * 1000)
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  void camera.disconnect()
  if (process.platform !== 'darwin') app.quit()
})
