import type { AiResult, AiStatus, AiWish } from '@shared/types'
import { newId, Refused, type WebAlbum } from './web-album'

const OFFLINE = 'Booth đang mất mạng nên chưa hoá trang AI được. Bạn vẫn in ảnh bình thường nhé.'
/** Vẽ một ảnh thường dưới một phút; quá chừng này thì thôi. */
const GIVE_UP = 3 * 60000

/** Hoá trang AI qua máy chủ RonBooth. Booth không giữ khoá AI và không gọi thẳng dịch vụ AI. */
export class AiBooth {
  /** Tăng mỗi khi khách huỷ, để vòng chờ cũ tự dừng. */
  private turn = 0
  private askId: string | null = null

  constructor(
    private readonly web: WebAlbum,
    /** Ảnh mở được thật không. */
    private readonly readable: (image: Buffer) => boolean,
    private readonly times = { retry: 2000, giveUp: GIVE_UP }
  ) {}

  async status(): Promise<AiStatus> {
    try {
      const r = await this.web.post('/api/ai/status', { own: true }, 15000)
      return { ready: r.ready === true, characters: Array.isArray(r.characters) ? (r.characters as AiStatus['characters']) : [], error: typeof r.error === 'string' ? r.error : undefined }
    } catch (e) {
      const error = e instanceof Refused ? (e.status === 404 ? 'Máy chủ RonBooth chưa cập nhật để chụp AI.' : e.message) : OFFLINE
      return { ready: false, characters: [], error }
    }
  }

  /** Gửi một ảnh đi hoá trang và chờ kết quả. Chỉ gọi sau khi khách đã bấm đồng ý. */
  async draw(jpeg: Buffer, wish: AiWish): Promise<AiResult> {
    const turn = ++this.turn
    const q = new URLSearchParams({ 'dong-y': '1', ...('character' in wish ? { 'nhan-vat': wish.character } : { 'mo-ta': wish.text }) })
    try {
      const { id } = await this.web.postFile(`/api/ai/image?${q}`, jpeg, 60000)
      const end = Date.now() + this.times.giveUp
      while (Date.now() < end) {
        if (turn !== this.turn) return { error: null }
        let r: Response
        let image: Buffer
        try {
          r = await this.web.get(`/api/ai/image?id=${id}`, AbortSignal.timeout(45000))
          image = Buffer.from(await r.arrayBuffer())
        } catch {
          // Mạng chập chờn: máy chủ vẫn giữ ảnh, hỏi lại.
          await this.pause()
          continue
        }
        if (r.status === 204) continue
        if (r.status === 200 && this.readable(image)) {
          return turn === this.turn ? { image: `data:${r.headers.get('content-type') === 'image/png' ? 'image/png' : 'image/jpeg'};base64,${image.toString('base64')}` } : { error: null }
        }
        if (r.status >= 500) {
          await this.pause()
          continue
        }
        return { error: errorOf(image) ?? 'Chưa tạo được ảnh AI, bạn thử lại nhé.' }
      }
      return { error: 'Ảnh AI lâu quá chưa xong, bạn thử lại nhé.' }
    } catch (e) {
      return { error: e instanceof Refused ? e.message : OFFLINE }
    }
  }

  /** Khách huỷ hoặc rời màn hình. */
  cancel(): void {
    this.turn++
    this.askId = null
  }

  /** Mở trang nhập mô tả bằng điện thoại; `on` được gọi khi khách gửi. Trả về link làm mã QR, null nếu không mở được. */
  async ask(look: { title: string; accent?: string }, on: (text: string) => void): Promise<string | null> {
    const id = newId()
    this.askId = id
    try {
      this.web.noteBase(await this.web.post('/api/ai/ask', { id, ...look }, 8000))
    } catch {
      return null
    }
    if (this.askId !== id) return null
    void this.listen(id, on)
    return this.web.guestUrl(`/m/${id}`)
  }

  private async listen(id: string, on: (text: string) => void): Promise<void> {
    while (this.askId === id) {
      try {
        const { text } = await this.web.post('/api/ai/answer', { id }, 45000)
        if (this.askId !== id) return
        if (typeof text !== 'string') continue
        this.askId = null
        on(text)
      } catch (e) {
        if (e instanceof Refused && e.status < 500) return
        await this.pause()
      }
    }
  }

  private pause(): Promise<void> {
    return new Promise((ok) => setTimeout(ok, this.times.retry))
  }
}

function errorOf(body: Buffer): string | null {
  try {
    const { error } = JSON.parse(body.toString('utf8'))
    return typeof error === 'string' ? error : null
  } catch {
    return null
  }
}
