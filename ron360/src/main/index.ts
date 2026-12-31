import { app, BrowserWindow, dialog, ipcMain, net, powerSaveBlocker, protocol, session, shell } from 'electron'
import fs from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import type { AppState, CameraId, Clip, EventConfig, MotionId, RenderJob, Template } from '@shared/types'
import { newEvent } from '@shared/types'
import { cleanTemplate, customTimeline, isMotion, makeTimeline, segmentsOf, slowWarning, sourceNeeded, templateSec } from '@shared/timeline'
import { Ffmpeg } from './ffmpeg'
import { GoPro, goproAddresses } from './gopro'
import { PhoneCamera } from './phone'
import { LanServer, lanIps } from './server'
import { newId, safeName, Store } from './store'

const WIDTH = 1080
const HEIGHT = 1920
const OUT_FPS = 30
const PREVIEW_W = 360
const PREVIEW_H = 640
/** Đủ cho đoạn chậm 1/4 mà không phải tách quá nhiều ảnh. */
const MAX_SOURCE_FPS = 120

protocol.registerSchemesAsPrivileged([{ scheme: 'clip', privileges: { stream: true, supportFetchAPI: true, bypassCSP: true } }])
// Máy có card đồ hoạ cũ bị Chromium chặn vẫn dựng được, dù chậm hơn.
app.commandLine.appendSwitch('ignore-gpu-blocklist')
app.commandLine.appendSwitch('enable-unsafe-swiftshader')
if (process.env.RON360_DATA) app.setPath('userData', process.env.RON360_DATA)
if (!app.requestSingleInstanceLock()) app.quit()

let store: Store
let ff: Ffmpeg
let server: LanServer
let win: BrowserWindow | null = null
let renderWin: BrowserWindow | null = null
let quitting = false
let gopro: GoPro | null = null
const live: Pick<AppState, 'gopro' | 'rec'> = { gopro: { connected: false }, rec: { phase: 'idle', left: 0, progress: 0 } }

const phone = new PhoneCamera(() => push())
/** Sự kiện đang chạy lúc bấm quay, để clip sang muộn vẫn vào đúng sự kiện. */
const recordedFor = new Map<string, EventConfig>()

/** Máy được chọn nếu đang nối, không thì máy nào đang nối. */
function activeCamera(): CameraId | null {
  const on = { gopro: !!gopro, phone: phone.connected }
  const want = store.data.camera
  if (want && on[want]) return want
  return on.phone ? 'phone' : on.gopro ? 'gopro' : null
}

const message = (e: unknown): string => (e instanceof Error ? e.message : String(e))
const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

function state(): AppState {
  const ips = lanIps()
  const base = server?.port && ips[0] ? `http://${ips[0]}:${server.port}` : undefined
  return {
    events: store.data.events, templates: store.data.templates, activeEventId: store.event.id, clips: store.data.clips, ...live, camera: activeCamera(),
    phone: { connected: phone.connected, ready: phone.connected && !!phone.info?.ready, name: phone.info?.name, battery: phone.info?.battery, fps: phone.info?.fps },
    share: { base, phoneUrl: base && `${base}/gui/${store.data.token}`, ip: ips[0], ips }, outputDir: store.data.outputDir
  }
}
let pushTimer: NodeJS.Timeout | null = null
function push(): void {
  pushTimer ??= setTimeout(() => {
    pushTimer = null
    if (win && !win.isDestroyed()) win.webContents.send('state', state())
  }, 60)
}

function load(w: BrowserWindow, hash: string): void {
  const dev = process.env.ELECTRON_RENDERER_URL
  if (dev) void w.loadURL(`${dev}#${hash}`)
  else void w.loadFile(path.join(__dirname, '../renderer/index.html'), { hash })
}
const prefs = { preload: path.join(__dirname, '../preload/index.js'), contextIsolation: true, sandbox: true, backgroundThrottling: false }

// ---------- Hàng đợi dựng video ----------
let current: { clip: Clip; job: RenderJob; dir: string; enc?: ReturnType<Ffmpeg['encode']>; finish: (e?: Error) => void } | null = null
let pumping = false

function addClip(source: string, event: EventConfig = store.event): void {
  store.data.clips.unshift({
    id: newId(), eventId: event.id, createdAt: Date.now(), source, status: 'waiting', progress: 0, motion: event.motion, look: event.look
  })
  store.save()
  push()
  void pump()
}

async function pump(): Promise<void> {
  if (pumping) return
  pumping = true
  try {
    for (;;) {
      // Ai quay trước dựng trước.
      const clip = [...store.data.clips].reverse().find((c) => c.status === 'waiting')
      if (!clip) return
      Object.assign(clip, { status: 'working', progress: 0, error: undefined, note: undefined })
      push()
      try {
        await build(clip)
        Object.assign(clip, { status: 'done', progress: 1 })
      } catch (e) {
        Object.assign(clip, { status: 'error', error: message(e) })
      }
      store.save()
      push()
    }
  } finally {
    pumping = false
  }
}

async function build(clip: Clip): Promise<void> {
  const ev = store.data.events.find((e) => e.id === clip.eventId) ?? store.event
  const template = store.data.templates.find((t) => t.id === clip.motion)
  if (!template && !isMotion(clip.motion)) throw new Error('Mẫu nhịp của clip này đã bị xoá. Chọn kiểu nhịp khác rồi bấm Dựng lại.')
  const outputSec = template ? templateSec(template) : ev.outputSec
  const event: EventConfig = { ...ev, motion: clip.motion, look: clip.look, outputSec }
  if (!fs.existsSync(clip.source)) throw new Error('Không còn clip gốc để dựng.')
  if (event.music && !fs.existsSync(event.music)) throw new Error('Không thấy file nhạc của sự kiện. Hãy chọn lại nhạc.')
  const dir = path.join(app.getPath('temp'), `ron360-${clip.id}`)
  const out = path.join(store.data.outputDir, safeName(event.title), `${new Date(clip.createdAt).toISOString().slice(0, 10)}-${clip.id}.mp4`)
  const tmp = `${out}.dang-dung.mp4`
  try {
    const info = await ff.probe(clip.source)
    const fps = Math.min(MAX_SOURCE_FPS, Math.round(info.fps))
    const maxSec = Math.max(4, event.recordSec + 5, template ? sourceNeeded(template) + 1 : 0)
    const frameCount = await ff.extract(clip.source, dir, info, { width: WIDTH, height: HEIGHT, fps, maxSec, rotate: event.rotate }, (p) => {
      clip.progress = p * 0.4
      push()
    })
    const source = frameCount / fps
    const custom = template && customTimeline(template, source)
    clip.note = custom && custom.squeeze < 0.97
      ? `Mẫu cần ${viNum(sourceNeeded(template!) - template!.trim)} giây clip gốc nhưng clip chỉ có ${viNum(source)} giây, nên mọi đoạn được làm chậm lại cho vừa.`
      : slowWarning(custom ?? makeTimeline(event.motion as MotionId, source, outputSec), fps, OUT_FPS)
    const job: RenderJob = {
      id: clip.id, event, template, frameCount, fps, width: WIDTH, height: HEIGHT, outFps: OUT_FPS, outFrames: Math.round(outputSec * OUT_FPS),
      framePng: read(event.framePng), logo: read(event.logo)
    }
    fs.mkdirSync(path.dirname(out), { recursive: true })
    const enc = ff.encode(tmp, { width: WIDTH, height: HEIGHT, fps: OUT_FPS, seconds: Math.round(outputSec * OUT_FPS) / OUT_FPS, music: event.music, musicStart: event.musicStart })
    const w = await renderWindow()
    try {
      await new Promise<void>((ok, bad) => {
        current = { clip, job, dir, enc, finish: (e) => (e ? bad(e) : ok()) }
        enc.done.catch(bad)
        w.webContents.send('render', job)
      })
      enc.proc.stdin!.end()
      await enc.done
    } catch (e) {
      enc.proc.kill('SIGKILL')
      await enc.done.catch(() => undefined)
      throw e
    } finally {
      current = null
    }
    fs.renameSync(tmp, out)
    clip.output = out
  } finally {
    fs.rmSync(tmp, { force: true })
    fs.rmSync(dir, { recursive: true, force: true })
  }
}

const read = (f?: string): Uint8Array | undefined => (f && fs.existsSync(f) ? new Uint8Array(fs.readFileSync(f)) : undefined)
const viNum = (n: number): string => n.toFixed(1).replace('.', ',')

// ---------- Xem trước khi chỉnh ----------
let preview: { key: string; dir: string } | null = null
let previewTurn = 0
function closePreview(): void {
  if (preview) fs.rmSync(preview.dir, { recursive: true, force: true })
  preview = null
}
async function openPreview(clip: Clip): Promise<{ key: string; count: number; fps: number }> {
  if (!fs.existsSync(clip.source)) throw new Error('Không còn clip gốc để xem trước.')
  const turn = ++previewTurn
  const ev = store.data.events.find((e) => e.id === clip.eventId) ?? store.event
  const key = newId()
  const dir = path.join(app.getPath('temp'), `ron360-xem-${key}`)
  try {
    const info = await ff.probe(clip.source)
    const fps = Math.min(60, Math.round(info.fps))
    const count = await ff.extract(clip.source, dir, info, { width: PREVIEW_W, height: PREVIEW_H, fps, maxSec: Math.max(20, ev.recordSec + 5), rotate: ev.rotate }, () => undefined)
    if (turn !== previewTurn) throw new Error('Đã chuyển sang clip khác.')
    closePreview()
    preview = { key, dir }
    return { key, count, fps }
  } catch (e) {
    fs.rmSync(dir, { recursive: true, force: true })
    throw e
  }
}

async function renderWindow(): Promise<BrowserWindow> {
  if (renderWin && !renderWin.isDestroyed() && !renderWin.webContents.isCrashed()) return renderWin
  renderWin?.destroy()
  const w = new BrowserWindow({ show: false, width: 400, height: 300, webPreferences: prefs })
  renderWin = w
  w.webContents.on('render-process-gone', () => current?.finish(new Error('Phần dựng hình bị dừng đột ngột. Bấm Dựng lại.')))
  const ready = new Promise<void>((r) => ipcMain.once('render-ready', () => r()))
  load(w, 'render')
  await ready
  return w
}

// ---------- Quay bằng GoPro ----------
async function findGopro(): Promise<void> {
  const tries = process.env.RON360_GOPRO ? [process.env.RON360_GOPRO] : goproAddresses()
  for (const a of tries) {
    const g = new GoPro(a)
    try {
      const s = await g.status()
      await g.prepare()
      gopro = g
      live.gopro = { connected: true, address: a, battery: s.battery }
      return
    } catch (e) {
      const why = message(e)
      live.gopro = { connected: false, error: why.startsWith('GoPro') ? why : 'Thấy mạng của GoPro nhưng máy quay chưa trả lời.' }
    }
  }
  if (!tries.length) live.gopro = { connected: false }
}

async function watchGopro(): Promise<void> {
  while (!quitting) {
    if (live.rec.phase === 'idle') {
      if (gopro) {
        try {
          await gopro.keepAlive()
          live.gopro.battery = (await gopro.status()).battery
        } catch {
          gopro = null
          live.gopro = { connected: false, error: 'Mất kết nối với GoPro.' }
        }
      } else await findGopro()
      push()
    }
    await wait(3000)
  }
}

let cancelCountdown = false
async function record(): Promise<void> {
  if (live.rec.phase !== 'idle') return
  const which = activeCamera()
  const cam = gopro
  if (!which) throw new Error('Chưa nối máy quay nào.')
  const event = { ...store.event }
  cancelCountdown = false
  try {
    for (let i = event.countdown; i > 0; i--) {
      live.rec = { phase: 'countdown', left: i, progress: 0 }
      push()
      await wait(1000)
      if (cancelCountdown) {
        live.rec = { phase: 'idle', left: 0, progress: 0 }
        return
      }
    }
    live.rec = { phase: 'recording', left: event.recordSec, progress: 0 }
    push()
    const dest = which === 'phone' ? await recordPhone(event) : await recordGopro(cam!, event)
    live.rec = { phase: 'idle', left: 0, progress: 0 }
    addClip(dest, event)
  } catch (e) {
    live.rec = { phase: 'idle', left: 0, progress: 0, error: message(e) }
  } finally {
    push()
  }
}
/** Đếm giây trên màn hình từ lúc máy quay thật sự chạy. */
function countRecording(seconds: number): NodeJS.Timeout {
  const start = Date.now()
  return setInterval(() => {
    const s = (Date.now() - start) / 1000
    if (live.rec.phase === 'recording') {
      if (s >= seconds) live.rec = { phase: 'transfer', left: 0, progress: 0 }
      else Object.assign(live.rec, { left: Math.ceil(seconds - s), progress: s / seconds })
      push()
    }
  }, 100)
}

async function recordGopro(cam: GoPro, event: EventConfig): Promise<string> {
  let tick: NodeJS.Timeout | undefined
  let file: { key: string; size: number }
  try {
    file = await cam.record(event.recordSec, () => (tick = countRecording(event.recordSec)))
  } finally {
    clearInterval(tick)
  }
  live.rec = { phase: 'transfer', left: 0, progress: 0 }
  push()
  fs.mkdirSync(sourceDir(), { recursive: true })
  const dest = path.join(sourceDir(), `gopro-${Date.now()}-${path.basename(file.key)}`)
  await cam.download(file, dest, (p) => {
    live.rec.progress = p
    push()
  })
  return dest
}

async function recordPhone(event: EventConfig): Promise<string> {
  const id = newId()
  recordedFor.set(id, event)
  let tick: NodeJS.Timeout | undefined
  try {
    return await phone.record(event.recordSec, id, () => (tick = countRecording(event.recordSec)), (p) => {
      live.rec = { phase: 'transfer', left: 0, progress: p }
      push()
    })
  } finally {
    clearInterval(tick)
  }
}
const sourceDir = (): string => path.join(store.data.outputDir, 'Clip goc')

// ---------- Lệnh từ giao diện ----------
function handlers(): void {
  const on = <A extends unknown[]>(name: string, fn: (...a: A) => unknown): void =>
    ipcMain.handle(name, async (e, ...a) => {
      if (e.sender !== win?.webContents && e.sender !== renderWin?.webContents) throw new Error('từ chối')
      return fn(...(a as A))
    })
  const pick = async (name: string, extensions: string[]): Promise<string | null> => {
    const r = await dialog.showOpenDialog(win!, { properties: ['openFile'], filters: [{ name, extensions }] })
    return r.filePaths[0] ?? null
  }
  const clipOf = (id: string): Clip => {
    const c = store.data.clips.find((x) => x.id === id)
    if (!c) throw new Error('Không còn clip này.')
    return c
  }

  on('state', () => state())
  on('record', () => record())
  on('camera', (c: CameraId) => {
    store.data.camera = c
    store.save()
    push()
  })
  on('cancel', () => void (cancelCountdown = true))
  on('event:save', (ev: EventConfig) => {
    store.data.events = store.data.events.map((e) => (e.id === ev.id ? ev : e))
    store.save()
    push()
  })
  on('event:new', () => {
    const e = { ...newEvent(newId()), ...store.event, id: newId(), title: 'Sự kiện mới', subtitle: '' }
    store.data.events.push(e)
    store.data.activeEventId = e.id
    store.save()
    push()
  })
  on('event:use', (id: string) => {
    store.data.activeEventId = id
    store.save()
    push()
  })
  on('pick', (kind: 'image' | 'music') =>
    kind === 'image' ? pick('Ảnh PNG', ['png']) : pick('Nhạc', ['mp3', 'm4a', 'wav', 'aac', 'flac', 'ogg'])
  )
  on('clip:import', async () => {
    const f = await pick('Video', ['mp4', 'mov', 'm4v', 'mkv', 'webm'])
    if (f) addClip(f)
  })
  on('clip:redo', (id: string, motion: Clip['motion'], look: Clip['look']) => {
    const c = clipOf(id)
    if (c.status === 'working' || c.status === 'waiting') return
    // Bản đã xong giữ nguyên cho khách đang tải; kiểu mới ra một clip mới.
    if (c.status === 'done') {
      store.data.clips.unshift({ ...c, id: newId(), createdAt: Date.now(), output: undefined, status: 'waiting', progress: 0, motion, look })
    } else Object.assign(c, { status: 'waiting', progress: 0, motion, look })
    store.save()
    push()
    void pump()
  })
  const addTemplate = (name: string, trim: number, segments: Template['segments']): string => {
    const t = cleanTemplate({ id: newId(), name, trim, segments })
    store.data.templates.push(t)
    store.save()
    push()
    return t.id
  }
  on('template:new', (from: MotionId) => {
    const n = store.data.templates.length + 1
    return addTemplate(`Mẫu ${n}`, 0, segmentsOf(from, store.event.recordSec, store.event.outputSec, store.event.effects))
  })
  on('template:copy', (id: string) => {
    const t = store.data.templates.find((x) => x.id === id)
    if (!t) throw new Error('Không còn mẫu này.')
    return addTemplate(`${t.name.slice(0, 30)} (bản sao)`, t.trim, t.segments)
  })
  on('template:save', (t: Template) => {
    store.data.templates = store.data.templates.map((x) => (x.id === t.id ? cleanTemplate(t) : x))
    store.save()
    push()
  })
  on('template:delete', (id: string) => {
    store.data.templates = store.data.templates.filter((t) => t.id !== id)
    // Sự kiện đang dùng mẫu này quay về kiểu mặc định để lần quay sau vẫn dựng được.
    for (const e of store.data.events) if (e.motion === id) e.motion = 'ramp'
    store.save()
    push()
  })
  on('preview:open', (id: string) => openPreview(clipOf(id)))
  on('preview:frame', (key: string, i: number) => {
    if (preview?.key !== key) throw new Error('Bản xem trước này đã đóng.')
    return fs.promises.readFile(path.join(preview.dir, `${String(Number(i) + 1).padStart(6, '0')}.jpg`))
  })
  on('preview:overlay', (id: string) => {
    const e = store.data.events.find((x) => x.id === id)
    return { framePng: read(e?.framePng), logo: read(e?.logo) }
  })
  on('clip:show', (id: string) => {
    const c = clipOf(id)
    if (c.output) shell.showItemInFolder(c.output)
  })
  on('folder:pick', async () => {
    const r = await dialog.showOpenDialog(win!, { properties: ['openDirectory', 'createDirectory'], defaultPath: store.data.outputDir })
    if (r.filePaths[0]) store.data.outputDir = r.filePaths[0]
    store.save()
    push()
  })
  on('fullscreen', () => win?.setFullScreen(!win.isFullScreen()))

  on('render:frame', (id: string, i: number) => {
    if (current?.job.id !== id) throw new Error('Việc này đã dừng.')
    return fs.promises.readFile(path.join(current.dir, `${String(Number(i) + 1).padStart(6, '0')}.jpg`))
  })
  on('render:write', async (id: string, n: number, data: Uint8Array) => {
    const c = current
    if (c?.job.id !== id || !c.enc) throw new Error('Việc này đã dừng.')
    if (data.byteLength !== WIDTH * HEIGHT * 4) throw new Error('Khung hình sai cỡ.')
    if (!c.enc.proc.stdin!.write(Buffer.from(data.buffer, data.byteOffset, data.byteLength))) {
      await Promise.race([new Promise((r) => c.enc!.proc.stdin!.once('drain', r)), c.enc.done])
    }
    c.clip.progress = 0.4 + (0.6 * (n + 1)) / c.job.outFrames
    push()
  })
  on('render:end', (id: string, error?: string) => {
    if (current?.job.id === id) current.finish(error ? new Error(error) : undefined)
  })
}

/** Web Bluetooth: giao diện của Electron không có bảng chọn máy, nên tự chọn GoPro đầu tiên thấy được. */
function bluetooth(w: BrowserWindow): void {
  let answer: ((id: string) => void) | null = null
  let timer: NodeJS.Timeout | undefined
  w.webContents.on('select-bluetooth-device', (e, devices, cb) => {
    e.preventDefault()
    if (!answer) timer = setTimeout(() => { answer?.(''); answer = null }, 20000)
    answer = cb
    const d = devices.find((x) => /gopro/i.test(x.deviceName))
    if (d) {
      clearTimeout(timer)
      answer = null
      cb(d.deviceId)
    }
  })
  session.defaultSession.setBluetoothPairingHandler((d, cb) => cb({ confirmed: d.pairingKind !== 'providePin' }))
}

app.on('second-instance', () => {
  win?.show()
  win?.focus()
})
void app.whenReady().then(async () => {
  store = new Store(app.getPath('userData'), process.env.RON360_OUT ?? path.join(app.getPath('videos'), 'Ron360'))
  const exe = process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg'
  ff = new Ffmpeg(app.isPackaged ? path.join(process.resourcesPath, 'ffmpeg', exe) : (createRequire(__filename)('ffmpeg-static') as string))
  server = new LanServer(
    {
      get uploadDir() { return sourceDir() },
      onClip: (f) => addClip(f),
      phone,
      onPreview: (jpeg) => win?.webContents.send('preview', jpeg),
      onLateClip: (id, f) => {
        live.rec.error = undefined
        addClip(f, recordedFor.get(id))
      },
      find: (id) => {
        const c = store.data.clips.find((x) => x.id === id)
        return c?.output ? { file: c.output, title: store.data.events.find((e) => e.id === c.eventId)?.title ?? 'Ron360' } : null
      }
    },
    store.data.token
  )
  protocol.handle('clip', (req) => {
    const c = store.data.clips.find((x) => x.id === new URL(req.url).pathname.slice(1))
    if (!c?.output) return new Response(null, { status: 404 })
    return net.fetch(pathToFileURL(c.output).href, { headers: req.headers })
  })
  handlers()
  await server.start(3600).catch((e) => (live.rec.error = `Không mở được trang tải video: ${message(e)}`))
  win = new BrowserWindow({
    width: 1280, height: 820, minWidth: 980, minHeight: 640, backgroundColor: '#17110e', autoHideMenuBar: true, title: 'Ron360', webPreferences: prefs
  })
  // Máy ngủ giữa chừng thì mất clip đang quay và màn hình khách, nên giữ thức suốt lúc mở app.
  powerSaveBlocker.start('prevent-display-sleep')
  bluetooth(win)
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  win.on('closed', () => {
    win = null
    app.quit()
  })
  load(win, '')
  void watchGopro()
})
app.on('before-quit', () => {
  quitting = true
  closePreview()
  renderWin?.destroy()
  ff?.killAll()
  server?.stop()
})
app.on('window-all-closed', () => app.quit())
