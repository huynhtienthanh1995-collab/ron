import type { RemoteSession } from './remote'

/** Một khung hình JPEG và thời điểm nhận. */
interface Frame {
  jpeg: Buffer
  at: number
}

interface Deps {
  session(): RemoteSession | null
  /** Booth còn cho xem hình trực tiếp không (đọc lại mỗi khung, nên tắt là dừng ngay). */
  allowed(): boolean
  /** Khách đang chụp: gửi thưa hơn để nhường máy và mạng. */
  busy(): boolean
  /** Máy ảnh gửi hình qua main process (Canon, Sony, gphoto2); false là webcam, hình nằm trong giao diện. */
  native(): boolean
  /** Góc xoay hình đang cài trên booth. */
  rotate(): number
  watch(onFrame: (jpeg: Buffer) => void): Promise<void>
  unwatch(): Promise<void>
  /** Lấy một khung hình webcam đã thu nhỏ. */
  webcam(): Promise<Buffer>
  webcamStop(): void
  /** Thu nhỏ khung hình trước khi gửi. */
  shrink(jpeg: Buffer): Buffer
  /** Báo lên màn hình booth là đang có người xem. */
  onWatching(on: boolean): void
  /** Đổi thời gian chờ khi kiểm thử. */
  wait?(ms: number): number
}

const GAP = 200
const GAP_BUSY = 350
const STALE = 5000
const FAIL_MAX = 6

/**
 * Gửi hình trực tiếp về máy chủ khi có người đang xem. Mỗi lúc chỉ gửi một khung và luôn là khung mới nhất:
 * mạng chậm thì hình thưa đi chứ không dồn lại. Máy chủ báo không còn ai xem thì dừng.
 */
export class LiveStream {
  private running = false
  private latest: Frame | null = null

  constructor(private readonly d: Deps) {}

  watching(): boolean {
    return this.running
  }

  /** Bắt đầu gửi. Lỗi máy ảnh thì ném ra để người xem biết. */
  async start(): Promise<void> {
    if (this.running) return
    if (!this.d.allowed()) throw new Error('Booth chưa cho xem hình trực tiếp.')
    this.running = true
    this.latest = null
    try {
      if (this.d.native()) await this.d.watch(this.take)
      else this.take(await this.d.webcam())
    } catch (e) {
      await this.finish()
      throw e
    }
    this.d.onWatching(true)
    void this.loop().finally(() => this.finish())
  }

  private take = (jpeg: Buffer): void => {
    this.latest = { jpeg, at: Date.now() }
  }

  private async finish(): Promise<void> {
    this.latest = null
    this.d.webcamStop()
    await this.d.unwatch().catch(() => undefined)
    this.running = false
    this.d.onWatching(false)
  }

  private sleep(ms: number): Promise<void> {
    return new Promise((r) => setTimeout(r, Math.max(0, this.d.wait?.(ms) ?? ms)))
  }

  private async loop(): Promise<void> {
    let native = this.d.native()
    let sentAt = 0
    let postedAt = 0
    let watchedAt = Date.now()
    let fails = 0
    while (this.d.allowed()) {
      const t = Date.now()
      if (this.d.native() !== native) {
        // Vừa đổi nguồn ảnh: lấy hình từ nguồn mới.
        native = !native
        this.latest = null
        watchedAt = 0
        if (native) this.d.webcamStop()
        else await this.d.unwatch().catch(() => undefined)
      }
      if (!native) await this.d.webcam().then(this.take, () => undefined)
      else if (t - Math.max(watchedAt, this.latest?.at ?? 0) > STALE) {
        // Máy ảnh vừa được kết nối lại thì phải mở live view lần nữa.
        watchedAt = t
        await this.d.watch(this.take).catch(() => undefined)
      }
      const f = this.latest as Frame | null
      const fresh = f && f.at > sentAt ? f : null
      // Chưa có hình mới vẫn hỏi máy chủ mỗi 2 giây xem còn ai xem không.
      if (fresh || t - postedAt > 2000) {
        postedAt = t
        if (fresh) sentAt = fresh.at
        const more = await this.post(fresh ? this.d.shrink(fresh.jpeg) : null).catch(() => null)
        if (more === false) return
        fails = more === null ? fails + 1 : 0
        if (fails >= FAIL_MAX) return
        if (fails) await this.sleep(1000)
      }
      await this.sleep((this.d.busy() ? GAP_BUSY : GAP) - (Date.now() - t))
      // Luôn nhường một nhịp, để booth không bao giờ bị vòng này chiếm.
      await new Promise((r) => setTimeout(r, 5))
    }
  }

  /** Trả về false khi không còn ai xem. */
  private async post(jpeg: Buffer | null): Promise<boolean> {
    const s = this.d.session()
    if (!s) return false
    const r = await fetch(`${s.server}/api/remote/live`, {
      method: 'POST',
      headers: {
        'x-booth': Buffer.from(JSON.stringify({ email: s.email, token: s.token, machineCode: s.machineCode })).toString('base64url'),
        'x-rotate': String(this.d.rotate()),
        'content-type': 'image/jpeg'
      },
      body: new Uint8Array(jpeg ?? Buffer.alloc(0)),
      signal: AbortSignal.timeout(8000)
    })
    if (r.status >= 400 && r.status < 500) return false
    if (!r.ok) throw new Error(String(r.status))
    return ((await r.json()) as { watch?: boolean }).watch === true
  }
}
