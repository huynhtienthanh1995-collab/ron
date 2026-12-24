import { parseCommand, type RemoteCommand, type RemoteInfo, type RemoteReply, type RemoteResult, type RemoteStatus } from '@shared/remote'

export interface RemoteSession {
  server: string
  email: string
  token: string
  machineCode: string
}

interface Deps {
  /** Tài khoản đã đăng nhập trên booth, null nếu chưa. */
  session(): RemoteSession | null
  enabled(): boolean
  status(): Promise<RemoteStatus>
  photos?(): boolean
  live?(): boolean
  /** Làm một lệnh, trả về câu báo kết quả (kèm nội dung nếu có); lỗi thì ném ra. */
  run(cmd: RemoteCommand, file: (id: string) => Promise<Buffer>): Promise<RemoteReply>
  /** Đổi thời gian chờ khi kiểm thử. */
  wait?(ms: number): number
}

const RETRY = 15000
/** Máy chủ từ chối (chưa cập nhật, sai phiên): thử lại thưa hơn. */
const RETRY_REFUSED = 5 * 60 * 1000

/**
 * Hỗ trợ từ xa. Booth luôn là bên gọi ra máy chủ, nên chạy được ở mọi mạng có internet mà không phải mở cổng.
 * Mỗi lệnh chỉ nhận một lần (máy chủ không gửi lại), để mất mạng giữa chừng không in hai lần.
 */
export class RemoteClient {
  private timer: NodeJS.Timeout | null = null
  private results: RemoteResult[] = []
  private seen = new Set<string>()
  private work: Promise<unknown> = Promise.resolve()
  private polling = false
  private again = false
  private stopped = false
  private info_: Pick<RemoteInfo, 'lastContact' | 'error' | 'lastAction'> = {}

  constructor(private readonly deps: Deps) {}

  info(): RemoteInfo {
    return { enabled: this.deps.enabled(), photos: this.deps.photos?.() === true, live: this.deps.live?.() === true, signedIn: !!this.deps.session(), ...this.info_ }
  }

  /** Bắt đầu, hoặc gọi ngay sau khi bật/tắt. */
  async poke(): Promise<void> {
    if (this.stopped) return
    if (this.polling) {
      this.again = true
      return
    }
    this.clearTimer()
    this.polling = true
    let next = RETRY
    try {
      next = await this.poll()
    } finally {
      this.polling = false
      const wait = this.again ? 0 : next
      this.again = false
      if (this.deps.enabled() && !this.stopped) {
        this.timer = setTimeout(() => void this.poke(), this.deps.wait?.(wait) ?? wait)
        this.timer.unref?.()
      }
    }
  }

  /** Dừng hẳn, kể cả khi đang gọi dở máy chủ. */
  stop(): void {
    this.stopped = true
    this.clearTimer()
  }

  private clearTimer(): void {
    if (this.timer) clearTimeout(this.timer)
    this.timer = null
  }

  /** Tắt hỗ trợ từ xa: báo máy chủ bỏ các lệnh đang chờ. Mất mạng cũng không sao vì booth đã thôi hỏi lệnh. */
  async signOff(): Promise<void> {
    this.clearTimer()
    this.results = []
    this.info_ = {}
    await this.send({ enabled: false }).catch(() => undefined)
  }

  private async send(body: object): Promise<{ status: number; json: Record<string, unknown> }> {
    const s = this.deps.session()
    if (!s) return { status: 401, json: {} }
    const r = await fetch(`${s.server}/api/remote/poll`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: s.email, token: s.token, machineCode: s.machineCode, ...body }),
      signal: AbortSignal.timeout(15000)
    })
    return { status: r.status, json: (await r.json().catch(() => ({}))) as Record<string, unknown> }
  }

  private headers(): Record<string, string> {
    const s = this.deps.session()
    if (!s) throw new Error('Booth chưa đăng nhập bằng email.')
    return { 'x-booth': Buffer.from(JSON.stringify({ email: s.email, token: s.token, machineCode: s.machineCode })).toString('base64url') }
  }

  /** Lấy file mà trang quản lý vừa tải lên cho booth này. */
  private async file(id: string): Promise<Buffer> {
    const r = await fetch(`${this.deps.session()?.server}/api/remote/file?id=${encodeURIComponent(id)}`, { headers: this.headers(), signal: AbortSignal.timeout(60000) })
    if (!r.ok) throw new Error('Không tải được file từ máy chủ, thử tải lên lại.')
    return Buffer.from(await r.arrayBuffer())
  }

  private async sendData(id: string, data: unknown): Promise<void> {
    const r = await fetch(`${this.deps.session()?.server}/api/remote/data?id=${encodeURIComponent(id)}`, {
      method: 'POST',
      headers: { ...this.headers(), 'content-type': 'application/json' },
      body: JSON.stringify(data),
      signal: AbortSignal.timeout(60000)
    })
    if (!r.ok) throw new Error('Không gửi được nội dung lên máy chủ.')
  }

  private async poll(): Promise<number> {
    if (!this.deps.enabled() || !this.deps.session()) return RETRY
    const sending = [...this.results]
    let res: Awaited<ReturnType<RemoteClient['send']>>
    try {
      const status = await this.deps.status()
      // Vừa tắt trong lúc gom tình trạng thì thôi, không gửi nữa.
      if (!this.deps.enabled()) return RETRY
      res = await this.send({ enabled: true, status, results: sending })
    } catch {
      this.info_.error = 'Không kết nối được máy chủ RonBooth.'
      return RETRY
    }
    if (res.status !== 200) {
      this.info_.error = res.status === 404 ? 'Máy chủ RonBooth chưa cập nhật để hỗ trợ từ xa.' : String(res.json.error ?? `Lỗi máy chủ (${res.status})`)
      return res.status >= 500 ? RETRY : RETRY_REFUSED
    }
    this.results = this.results.filter((r) => !sending.includes(r))
    this.info_.error = undefined
    this.info_.lastContact = Date.now()
    if (!this.deps.enabled()) return RETRY
    for (const c of Array.isArray(res.json.commands) ? res.json.commands : []) this.accept(c as { id?: unknown })
    return Math.min(60000, Math.max(1000, Number(res.json.next) || RETRY))
  }

  private accept(raw: { id?: unknown }): void {
    const id = String(raw?.id ?? '')
    if (!id || this.seen.has(id)) return
    this.seen.add(id)
    // Làm lần lượt từng lệnh, ở nền để booth vẫn báo về đều.
    this.work = this.work.then(async () => {
      let result: RemoteResult
      try {
        if (!this.deps.enabled()) throw new Error('Hỗ trợ từ xa đã tắt trên booth.')
        const cmd = parseCommand(raw)
        if (!cmd) throw new Error('Booth không hiểu lệnh này, cần cập nhật app.')
        const reply = await this.deps.run(cmd, (f) => this.file(f))
        if (typeof reply !== 'string') await this.sendData(id, reply.data)
        result = { id, ok: true, message: typeof reply === 'string' ? reply : reply.message }
      } catch (e) {
        result = { id, ok: false, message: (e as Error).message }
      }
      this.results.push(result)
      if (result.message) this.info_.lastAction = { at: Date.now(), text: result.message, ok: result.ok }
      if (this.deps.enabled()) void this.poke()
    })
  }
}
