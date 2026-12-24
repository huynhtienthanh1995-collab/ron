import { newId, Refused, type WebAlbum } from './web-album'

interface Info {
  title: string
  accent?: string
  /** Số ảnh khung cần. */
  need: number
}
interface Events {
  photo(jpeg: Buffer): void
  /** Khách vừa mở trang hoặc đang gửi ảnh: chưa quay về màn chào. */
  active(): void
  /** Mất liên lạc với máy chủ (true) hoặc đã nối lại (false). */
  lost(on: boolean): void
}
interface Box extends Info {
  id: string
  last: number
  bad: boolean
  got: number
  on: Events
  abort: AbortController
}

/** Mất liên lạc lâu hơn chừng này thì báo để màn hình đổi sang mã trong Wi‑Fi. */
const LOST_AFTER = 12000

/** Nhận ảnh khách gửi bằng 4G: máy chủ giữ ảnh trong bộ nhớ, booth hỏi liên tục và lấy về trong lúc màn hình đang mở. */
export class WebInbox {
  private box: Box | null = null
  private opening = 0

  constructor(
    private readonly web: WebAlbum,
    /** Ảnh mở được thật không, để ảnh hỏng không làm kẹt lượt in. */
    private readonly readable: (jpeg: Buffer) => boolean,
    private readonly times = { lost: LOST_AFTER, retry: 2000 }
  ) {}

  /** Trả về link để làm mã QR; null nếu chưa dùng được trang web (mất mạng, tài khoản không được phép, máy chủ cũ). */
  async open(info: Info, on: Events): Promise<string | null> {
    this.close()
    const turn = this.opening
    const box: Box = { ...info, id: newId(), last: 0, bad: false, got: 0, on, abort: new AbortController() }
    try {
      await this.register(box, 4000)
    } catch {
      return null
    }
    // Màn hình đã đóng hoặc mở lại trong lúc chờ máy chủ.
    if (turn !== this.opening) {
      this.release(box)
      return null
    }
    this.box = box
    void this.listen(box)
    return this.web.guestUrl(`/u/${box.id}`)
  }

  close(): void {
    this.opening++
    const { box } = this
    this.box = null
    if (!box) return
    box.abort.abort()
    this.release(box)
  }

  private release(box: Box): void {
    void this.web.post('/api/web/inbox/close', { id: box.id }, 8000).catch(() => undefined)
  }

  private async register(box: Box, timeout: number): Promise<void> {
    this.web.noteBase(await this.web.post('/api/web/inbox', { id: box.id, title: box.title, accent: box.accent, need: box.need - box.got, from: box.last + 1 }, timeout))
  }

  private async listen(box: Box): Promise<void> {
    let failedAt = 0
    let lost = false
    while (this.box === box && box.got < box.need) {
      try {
        const r = await this.web.get(`/api/web/inbox?id=${box.id}&ack=${box.last}${box.bad ? '&bad=1' : ''}`, AbortSignal.any([box.abort.signal, AbortSignal.timeout(60000)]))
        const jpeg = r.status === 200 ? Buffer.from(await r.arrayBuffer()) : null
        if (this.box !== box) return
        // Máy chủ vừa khởi động lại hoặc mạng rớt lâu: mở lại đúng mã cũ, mã QR trên màn hình vẫn dùng được.
        if (r.status === 410) await this.register(box, 8000)
        else if (!jpeg && r.status !== 204) throw new Error(`HTTP ${r.status}`)
        if (this.box !== box) return
        failedAt = 0
        if (lost) {
          lost = false
          box.on.lost(false)
        }
        if (r.headers.get('x-active')) box.on.active()
        const n = Number(r.headers.get('x-n'))
        if (jpeg && n > box.last) {
          box.last = n
          box.bad = !this.readable(jpeg)
          if (!box.bad) {
            box.got++
            box.on.photo(jpeg)
          }
        }
      } catch (e) {
        if (this.box !== box) return
        failedAt ||= Date.now()
        const refused = e instanceof Refused && e.status < 500
        if (!lost && (refused || Date.now() - failedAt >= this.times.lost)) {
          lost = true
          box.on.lost(true)
        }
        await new Promise((done) => setTimeout(done, this.times.retry))
      }
    }
  }
}
