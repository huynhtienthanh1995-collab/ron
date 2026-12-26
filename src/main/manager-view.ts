import { type BrowserWindow, type Rectangle, session, shell, type WebContents, WebContentsView } from 'electron'
import type { RemoteSession } from './remote'

const PARTITION = 'ronbooth-manager'

/**
 * Trang quản lý trên máy chủ, hiện ngay trong mục Quản lý của Admin.
 * Trang chạy tách khỏi app (không preload, bộ nhớ riêng). App tự gắn phiên đăng nhập của máy này vào từng yêu cầu
 * gửi tới máy chủ, trang không đọc được phiên. Máy chủ quyết định máy này có quyền hay không.
 */
export class ManagerView {
  private view: WebContentsView | null = null
  private ready = false

  constructor(
    private readonly window: () => BrowserWindow | null,
    private readonly account: () => RemoteSession | null,
    private readonly onOpen: (wc: WebContents) => void
  ) {}

  private setup(): void {
    if (this.ready) return
    this.ready = true
    const ses = session.fromPartition(PARTITION)
    ses.setPermissionRequestHandler((_wc, _p, cb) => cb(false))
    ses.webRequest.onBeforeSendHeaders((d, cb) => {
      const a = this.account()
      const u = new URL(d.url)
      const own = a && u.origin === new URL(a.server).origin && u.pathname.startsWith('/api/')
      const requestHeaders = own
        ? { ...d.requestHeaders, 'x-booth': Buffer.from(JSON.stringify({ email: a.email, token: a.token, machineCode: a.machineCode })).toString('base64url') }
        : d.requestHeaders
      cb({ requestHeaders })
    })
  }

  private place(r: Rectangle): void {
    // Giao diện đo bằng px CSS, cửa sổ tính theo điểm: nhân với mức phóng của giao diện.
    const k = this.window()?.webContents.getZoomFactor() ?? 1
    const n = (v: number): number => Math.max(0, Math.round((Number(v) || 0) * k))
    this.view?.setBounds({ x: n(r.x), y: n(r.y), width: n(r.width), height: n(r.height) })
  }

  /** Mở trang trong vùng cho trước. Trả về câu báo lỗi hoặc null. */
  async show(r: Rectangle): Promise<string | null> {
    this.hide()
    const win = this.window()
    const a = this.account()
    if (!win || !a) return 'Máy này chưa đăng nhập bằng email. Vào mục Bản quyền để đăng nhập.'
    this.setup()
    const view = new WebContentsView({ webPreferences: { partition: PARTITION, sandbox: true, contextIsolation: true, nodeIntegration: false } })
    this.view = view
    const origin = new URL(a.server).origin
    const wc = view.webContents
    this.onOpen(wc)
    // Link ngoài (album Google Drive...) mở bằng trình duyệt; khung này chỉ ở trong trang quản lý.
    wc.setWindowOpenHandler(({ url }) => {
      if (/^https:\/\//.test(url)) void shell.openExternal(url)
      return { action: 'deny' }
    })
    const stay = (e: { preventDefault(): void; url: string }): void => {
      if (new URL(e.url).origin !== origin) e.preventDefault()
    }
    wc.on('will-navigate', stay)
    wc.on('will-redirect', stay)
    view.setBackgroundColor('#111114')
    win.contentView.addChildView(view)
    this.place(r)
    try {
      await wc.loadURL(`${origin}/admin#booths`)
      return null
    } catch {
      // Người dùng đã rời mục này trong lúc đang tải thì không phải lỗi.
      if (this.view !== view) return null
      this.hide()
      return 'Không kết nối được máy chủ RonBooth. Kiểm tra mạng rồi thử lại.'
    }
  }

  move(r: Rectangle): void {
    this.place(r)
  }

  hide(): void {
    const v = this.view
    this.view = null
    if (!v) return
    const win = this.window()
    if (win && !win.isDestroyed()) win.contentView.removeChildView(v)
    if (!v.webContents.isDestroyed()) v.webContents.close()
  }
}
